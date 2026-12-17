// File: ListReadTestScope.cs
// Owns isolated rooms, users, and direct-SQL booking fixtures with deterministic slot geometry, audit readers, and cleanup.

using Dapper;
using Npgsql;
using RivaBookingService.Models;

namespace BookingServiceTest;

/// <summary>
/// Creates isolated list-read fixtures relative to the shared clock without changing that clock or using POST for historical rows.
/// </summary>
internal sealed class ListReadTestScope : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;
    private readonly List<Guid> _roomIds = [];
    private readonly List<Guid> _userIds = [];

    /// <summary>
    /// Creates a cleanup scope over the collection-owned PostgreSQL data source.
    /// </summary>
    /// <param name="dataSource">Real PostgreSQL data source shared by the API and test assertions.</param>
    internal ListReadTestScope(NpgsqlDataSource dataSource)
    {
        _dataSource = dataSource ?? throw new ArgumentNullException(nameof(dataSource));
    }

    /// <summary>
    /// Inserts a uniquely named test room and registers it for cleanup.
    /// </summary>
    /// <returns>The committed room identifier.</returns>
    internal async Task<Guid> CreateRoomAsync()
    {
        var roomId = Guid.NewGuid();
        await using var connection = await _dataSource.OpenConnectionAsync();
        await connection.ExecuteAsync(
            "INSERT INTO rooms (room_id, room_name) VALUES (@RoomId, @RoomName);",
            new { RoomId = roomId, RoomName = RoomName(roomId) });
        _roomIds.Add(roomId);
        return roomId;
    }

    /// <summary>
    /// Inserts an isolated active or inactive user and registers it for cleanup.
    /// </summary>
    /// <param name="name">Persisted display name expected through the joined projection.</param>
    /// <param name="active">Whether the user is eligible for active-user reference checks.</param>
    /// <returns>The committed user identifier.</returns>
    internal async Task<Guid> CreateUserAsync(string name, bool active = true)
    {
        var userId = Guid.NewGuid();
        await using var connection = await _dataSource.OpenConnectionAsync();
        await connection.ExecuteAsync(
            "INSERT INTO users (user_id, name, active) VALUES (@UserId, @Name, @Active);",
            new { UserId = userId, Name = name, Active = active });
        _userIds.Add(userId);
        return userId;
    }

    /// <summary>
    /// Seeds one parent and its half-open UTC daily slots in a transaction, optionally cancelling the parent or individual children.
    /// </summary>
    /// <param name="roomId">Existing scope-owned or seeded room.</param>
    /// <param name="userId">Existing scope-owned or seeded user.</param>
    /// <param name="startUtc">Original parent inclusive UTC start.</param>
    /// <param name="endUtc">Original parent exclusive UTC end.</param>
    /// <param name="createdAtUtc">Original persisted creation timestamp; defaults to 30 days before the parent start.</param>
    /// <param name="parentCancelledAtUtc">Optional parent cancellation, which also cancels every child to preserve domain validity.</param>
    /// <param name="slotCancellation">Optional per-child cancellation timestamps in ascending slot order.</param>
    /// <param name="bookingId">Optional deterministic parent ID used by ordering tie tests.</param>
    /// <returns>The parent ID and generated child IDs in ascending chronological order.</returns>
    internal async Task<(Guid BookingId, Guid[] SlotIds)> SeedBookingAsync(
        Guid roomId,
        Guid userId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        DateTimeOffset? createdAtUtc = null,
        DateTimeOffset? parentCancelledAtUtc = null,
        IReadOnlyList<DateTimeOffset?>? slotCancellation = null,
        Guid? bookingId = null)
    {
        var slots = SplitDaily(startUtc, endUtc);
        if (slotCancellation is not null && slotCancellation.Count != slots.Count)
        {
            throw new ArgumentException("Slot cancellation count must match the generated slot count.", nameof(slotCancellation));
        }

        var effectiveCancellation = parentCancelledAtUtc is not null
            ? slots.Select(_ => parentCancelledAtUtc).ToArray()
            : slotCancellation ?? new DateTimeOffset?[slots.Count];

        if (parentCancelledAtUtc is null && effectiveCancellation.All(value => value is not null))
        {
            throw new ArgumentException("An active parent must retain at least one non-cancelled slot.", nameof(slotCancellation));
        }

        var parentId = bookingId ?? Guid.NewGuid();
        var slotIds = slots.Select(_ => Guid.NewGuid()).ToArray();
        await using var connection = await _dataSource.OpenConnectionAsync();
        await using var transaction = await connection.BeginTransactionAsync();

        await connection.ExecuteAsync(
            """
            INSERT INTO bookings
                (booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc,
                 created_at_utc, cancelled_at_utc)
            VALUES
                (@BookingId, @RoomId, @UserId, @StartUtc, @EndUtc, @CreatedAtUtc, @CancelledAtUtc);
            """,
            new
            {
                BookingId = parentId,
                RoomId = roomId,
                UserId = userId,
                StartUtc = startUtc,
                EndUtc = endUtc,
                CreatedAtUtc = createdAtUtc ?? startUtc.AddDays(-30),
                CancelledAtUtc = parentCancelledAtUtc
            },
            transaction);

        for (var index = 0; index < slots.Count; index++)
        {
            await connection.ExecuteAsync(
                """
                INSERT INTO booking_slots
                    (booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc,
                     slot_end_utc, cancelled_at_utc)
                VALUES
                    (@SlotId, @BookingId, @RoomId, @SlotDateUtc, @StartUtc, @EndUtc, @CancelledAtUtc);
                """,
                new
                {
                    SlotId = slotIds[index],
                    BookingId = parentId,
                    RoomId = roomId,
                    SlotDateUtc = DateOnly.FromDateTime(slots[index].Start.UtcDateTime),
                    StartUtc = slots[index].Start,
                    EndUtc = slots[index].End,
                    CancelledAtUtc = effectiveCancellation[index]
                },
                transaction);
        }

        await transaction.CommitAsync();
        return (parentId, slotIds);
    }

    /// <summary>
    /// Reads one parent's persisted child IDs and cancellation timestamps for direct-PostgreSQL assertions.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier.</param>
    /// <returns>Ordered pairs of persisted child slot IDs and optional cancellation timestamps.</returns>
    internal async Task<(Guid SlotId, DateTimeOffset? CancelledAtUtc)[]> GetPersistedSlotsAsync(Guid bookingId) =>
        (await GetPersistedSlotDetailsAsync(bookingId))
            .Select(slot => (slot.BookingSlotId, slot.CancelledAtUtc))
            .ToArray();

    /// <summary>
    /// Reads one parent's complete persisted row for cancellation-audit and failed-write atomicity assertions.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier.</param>
    /// <returns>The persisted parent model, or null when no such parent exists.</returns>
    internal async Task<Booking?> GetParentAsync(Guid bookingId)
    {
        await using var connection = await _dataSource.OpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<Booking>(
            """
            SELECT booking_id AS BookingId,
                   room_id AS RoomId,
                   booked_by_user_id AS BookedByUserId,
                   booking_start_utc AS BookingStartUtc,
                   booking_end_utc AS BookingEndUtc,
                   created_at_utc AS CreatedAtUtc,
                   cancelled_at_utc AS CancelledAtUtc
            FROM bookings
            WHERE booking_id = @BookingId;
            """,
            new { BookingId = bookingId });
    }

    /// <summary>
    /// Reads every persisted child field in ascending order so cancellation tests can prove audit rows and geometry survive.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier.</param>
    /// <returns>Complete persisted child models in deterministic ascending slot order.</returns>
    internal async Task<BookingSlot[]> GetPersistedSlotDetailsAsync(Guid bookingId)
    {
        await using var connection = await _dataSource.OpenConnectionAsync();
        var rows = await connection.QueryAsync<BookingSlot>(
            """
            SELECT booking_slot_id AS BookingSlotId,
                   booking_id AS BookingId,
                   room_id AS RoomId,
                   slot_date_utc AS SlotDateUtc,
                   slot_start_utc AS SlotStartUtc,
                   slot_end_utc AS SlotEndUtc,
                   cancelled_at_utc AS CancelledAtUtc
            FROM booking_slots
            WHERE booking_id = @BookingId
            ORDER BY slot_start_utc ASC, slot_end_utc ASC, booking_slot_id ASC;
            """,
            new { BookingId = bookingId });
        return rows.ToArray();
    }

    /// <summary>
    /// Reads a parent's persisted cancellation timestamp independently of API filtering.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier.</param>
    /// <returns>The persisted parent cancellation timestamp, or null for an active parent.</returns>
    internal async Task<DateTimeOffset?> GetParentCancellationAsync(Guid bookingId) =>
        (await GetParentAsync(bookingId))?.CancelledAtUtc;

    /// <summary>
    /// Deletes only this scope's child rows, parents, rooms, and users after every scenario.
    /// </summary>
    /// <returns>A value task representing reliable asynchronous cleanup.</returns>
    public async ValueTask DisposeAsync()
    {
        await using var connection = await _dataSource.OpenConnectionAsync();
        if (_roomIds.Count > 0)
        {
            var roomParameters = new { RoomIds = _roomIds.ToArray() };
            await connection.ExecuteAsync(
                "DELETE FROM booking_slots WHERE room_id = ANY(@RoomIds);", roomParameters);
            await connection.ExecuteAsync(
                "DELETE FROM bookings WHERE room_id = ANY(@RoomIds);", roomParameters);
            await connection.ExecuteAsync(
                "DELETE FROM rooms WHERE room_id = ANY(@RoomIds);", roomParameters);
        }

        if (_userIds.Count > 0)
        {
            await connection.ExecuteAsync(
                "DELETE FROM users WHERE user_id = ANY(@UserIds);",
                new { UserIds = _userIds.ToArray() });
        }
    }

    /// <summary>
    /// Produces the exact persisted room display name expected in joined API responses.
    /// </summary>
    /// <param name="roomId">Scope-owned room identifier.</param>
    /// <returns>The unique test room name.</returns>
    internal static string RoomName(Guid roomId) => $"RIVA-5 Room {roomId:N}";

    /// <summary>
    /// Splits an interval into independent daily test fixtures without invoking production creation code.
    /// </summary>
    /// <param name="startUtc">Inclusive UTC start.</param>
    /// <param name="endUtc">Exclusive UTC end.</param>
    /// <returns>Ascending half-open daily ranges with no empty exclusive-midnight slot.</returns>
    internal static List<(DateTimeOffset Start, DateTimeOffset End)> SplitDaily(
        DateTimeOffset startUtc,
        DateTimeOffset endUtc)
    {
        var result = new List<(DateTimeOffset Start, DateTimeOffset End)>();
        var cursor = startUtc;
        while (cursor < endUtc)
        {
            var nextMidnight = new DateTimeOffset(
                cursor.Year, cursor.Month, cursor.Day, 0, 0, 0, TimeSpan.Zero).AddDays(1);
            var slotEnd = nextMidnight < endUtc ? nextMidnight : endUtc;
            result.Add((cursor, slotEnd));
            cursor = slotEnd;
        }

        return result;
    }
}
