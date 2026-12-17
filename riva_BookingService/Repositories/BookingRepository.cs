// File: BookingRepository.cs
// Persists bookings atomically and executes shared joined single/list reads with explicit PostgreSQL SQL.

using System.Text;
using Dapper;
using Npgsql;
using RivaBookingService.Infrastructure;
using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

public sealed class BookingRepository : IBookingRepository
{
    private const string BookingSlotColumns = """
            booking_slot_id AS "BookingSlotId",
            booking_id AS "BookingId",
            room_id AS "RoomId",
            slot_date_utc AS "SlotDateUtc",
            slot_start_utc AS "SlotStartUtc",
            slot_end_utc AS "SlotEndUtc",
            cancelled_at_utc AS "CancelledAtUtc"
        """;

    private const string JoinedBookingColumns = """
            b.booking_id AS "BookingId",
            b.room_id AS "RoomId",
            r.room_name AS "RoomName",
            b.booked_by_user_id AS "BookedByUserId",
            u.name AS "BookedByUserName",
            b.booking_start_utc AS "BookingStartUtc",
            b.booking_end_utc AS "BookingEndUtc",
            b.created_at_utc AS "CreatedAtUtc",
            b.cancelled_at_utc AS "CancelledAtUtc"
        """;

    private const string JoinedBookingFromClause = """
        FROM bookings AS b
        INNER JOIN rooms AS r ON r.room_id = b.room_id
        INNER JOIN users AS u ON u.user_id = b.booked_by_user_id
        """;

    private const string SelectBookingSql = $"""
        SELECT
        {JoinedBookingColumns}
        {JoinedBookingFromClause}
        WHERE b.booking_id = @BookingId;
        """;

    private const string SelectBookingListSql = $"""
        SELECT
        {JoinedBookingColumns},
            s.booking_slot_id AS "BookingSlotId",
            s.slot_date_utc AS "SlotDateUtc",
            s.slot_start_utc AS "SlotStartUtc",
            s.slot_end_utc AS "SlotEndUtc",
            s.cancelled_at_utc AS "SlotCancelledAtUtc"
        {JoinedBookingFromClause}
        INNER JOIN booking_slots AS s ON s.booking_id = b.booking_id
        WHERE b.cancelled_at_utc IS NULL
          AND s.cancelled_at_utc IS NULL
        """;

    private const string SelectBookingSlotsSql = $"""
        SELECT
        {BookingSlotColumns}
        FROM booking_slots
        WHERE booking_id = @BookingId
        ORDER BY slot_start_utc ASC, slot_end_utc ASC;
        """;

    private const string SelectConflictingSlotsSql = $"""
        SELECT
        {BookingSlotColumns}
        FROM booking_slots
        WHERE room_id = @RoomId
          AND cancelled_at_utc IS NULL
          AND slot_start_utc < @EndUtc
          AND slot_end_utc > @StartUtc
        ORDER BY slot_start_utc ASC, slot_end_utc ASC;
        """;

    private readonly NpgsqlDataSource _dataSource;

    /// <summary>
    /// Ensures Dapper's PostgreSQL DATE handler is registered before any repository command runs.
    /// </summary>
    static BookingRepository()
    {
        DateOnlyTypeHandler.EnsureRegistered();
    }

    /// <summary>
    /// Creates a booking repository using the application's shared PostgreSQL data source.
    /// </summary>
    /// <param name="dataSource">Singleton data source used to open transactional and read connections.</param>
    public BookingRepository(NpgsqlDataSource dataSource)
    {
        _dataSource = dataSource ?? throw new ArgumentNullException(nameof(dataSource));
    }

    /// <summary>
    /// Inserts the parent and every slot in one transaction, then reports all occupied windows after a conflict rollback.
    /// </summary>
    /// <param name="booking">Parent booking row to insert.</param>
    /// <param name="slots">Daily slots to insert explicitly in ascending start/end order.</param>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>A task completing after commit, or throwing domain exceptions for SQLSTATE 23P01 and 23503.</returns>
    public async Task CreateBookingAsync(
        Booking booking,
        IReadOnlyList<BookingSlot> slots,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(booking);
        ArgumentNullException.ThrowIfNull(slots);

        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            const string insertBookingSql = """
                INSERT INTO bookings
                    (booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc,
                     created_at_utc, cancelled_at_utc)
                VALUES
                    (@BookingId, @RoomId, @BookedByUserId, @BookingStartUtc, @BookingEndUtc,
                     @CreatedAtUtc, @CancelledAtUtc);
                """;

            await connection.ExecuteAsync(new CommandDefinition(
                insertBookingSql,
                booking,
                transaction: transaction,
                cancellationToken: cancellationToken));

            const string insertSlotSql = """
                INSERT INTO booking_slots
                    (booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc,
                     slot_end_utc, cancelled_at_utc)
                VALUES
                    (@BookingSlotId, @BookingId, @RoomId, @SlotDateUtc, @SlotStartUtc,
                     @SlotEndUtc, @CancelledAtUtc);
                """;

            var orderedSlots = slots
                .OrderBy(slot => slot.SlotStartUtc)
                .ThenBy(slot => slot.SlotEndUtc);

            foreach (var slot in orderedSlots)
            {
                await connection.ExecuteAsync(new CommandDefinition(
                    insertSlotSql,
                    slot,
                    transaction: transaction,
                    cancellationToken: cancellationToken));
            }

            await transaction.CommitAsync(cancellationToken);
        }
        catch (PostgresException ex) when (PostgresExceptionTranslator.IsExclusionViolation(ex))
        {
            await transaction.RollbackAsync(CancellationToken.None);
            var conflicts = await GetConflictingSlotsAsync(
                booking.RoomId,
                booking.BookingStartUtc,
                booking.BookingEndUtc,
                cancellationToken);

            throw PostgresExceptionTranslator.CreateConflictException(conflicts);
        }
        catch (PostgresException ex) when (PostgresExceptionTranslator.IsForeignKeyViolation(ex))
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw PostgresExceptionTranslator.CreateForeignKeyNotFoundException();
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw;
        }
    }

    /// <summary>
    /// Loads one parent with joined display names and attaches all child slots using the shared read projections.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier to retrieve.</param>
    /// <param name="cancellationToken">Token used to cancel both queries.</param>
    /// <returns>The complete read model, or null without querying slots when the parent is absent.</returns>
    public async Task<BookingReadModel?> GetBookingAsync(
        Guid bookingId,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        var booking = await connection.QuerySingleOrDefaultAsync<BookingReadModel>(new CommandDefinition(
            SelectBookingSql,
            new { BookingId = bookingId },
            cancellationToken: cancellationToken));

        if (booking is null)
        {
            return null;
        }

        var slots = await connection.QueryAsync<BookingSlot>(new CommandDefinition(
            SelectBookingSlotsSql,
            new { BookingId = bookingId },
            cancellationToken: cancellationToken));

        return new BookingReadModel
        {
            BookingId = booking.BookingId,
            RoomId = booking.RoomId,
            RoomName = booking.RoomName,
            BookedByUserId = booking.BookedByUserId,
            BookedByUserName = booking.BookedByUserName,
            BookingStartUtc = booking.BookingStartUtc,
            BookingEndUtc = booking.BookingEndUtc,
            CreatedAtUtc = booking.CreatedAtUtc,
            CancelledAtUtc = booking.CancelledAtUtc,
            Slots = slots.ToArray()
        };
    }

    /// <summary>
    /// Executes one parameterized joined query, applies all view/filter predicates in SQL, and groups matching rows.
    /// </summary>
    /// <param name="filter">Validated active/past selection and optional room, user, and UTC slot-date predicates.</param>
    /// <param name="nowUtc">Single injected request instant used by the exact slot-end comparison.</param>
    /// <param name="cancellationToken">Token propagated to the joined database query.</param>
    /// <returns>Ordered parent read models with no N+1 child queries and no parents lacking matching slots.</returns>
    public async Task<IReadOnlyList<BookingReadModel>> GetBookingListAsync(
        BookingListFilter filter,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(filter);

        var sql = new StringBuilder();
        sql.AppendLine(SelectBookingListSql);
        sql.AppendLine(filter.View == BookingListView.Active
            ? "  AND s.slot_end_utc > @NowUtc"
            : "  AND s.slot_end_utc <= @NowUtc");

        var parameters = new DynamicParameters();
        parameters.Add("NowUtc", nowUtc);

        if (filter.RoomId.HasValue)
        {
            sql.AppendLine("  AND b.room_id = @RoomId");
            parameters.Add("RoomId", filter.RoomId.Value);
        }

        if (filter.UserId.HasValue)
        {
            sql.AppendLine("  AND b.booked_by_user_id = @UserId");
            parameters.Add("UserId", filter.UserId.Value);
        }

        if (filter.DateUtc.HasValue)
        {
            sql.AppendLine("  AND s.slot_date_utc = @DateUtc");
            parameters.Add("DateUtc", filter.DateUtc.Value, System.Data.DbType.Date);
        }

        var direction = filter.View == BookingListView.Active ? "ASC" : "DESC";
        sql.AppendLine($"ORDER BY b.booking_start_utc {direction}, b.booking_id {direction},");
        sql.AppendLine($"         s.slot_start_utc {direction}, s.slot_end_utc {direction}, s.booking_slot_id {direction};");

        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        var rows = await connection.QueryAsync<BookingListRow>(new CommandDefinition(
            sql.ToString(),
            parameters,
            cancellationToken: cancellationToken));

        return BookingReadModelGrouper.Group(rows);
    }

    /// <summary>
    /// Queries every active persisted slot overlapping the requested half-open range without reading user identity.
    /// </summary>
    /// <param name="roomId">Room whose occupied windows should be returned.</param>
    /// <param name="startUtc">Inclusive requested start instant.</param>
    /// <param name="endUtc">Exclusive requested end instant.</param>
    /// <param name="cancellationToken">Token used to cancel the fresh post-rollback query.</param>
    /// <returns>Actual occupied slots ordered by ascending start and then end timestamps.</returns>
    private async Task<IReadOnlyList<BookingSlot>> GetConflictingSlotsAsync(
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        var slots = await connection.QueryAsync<BookingSlot>(new CommandDefinition(
            SelectConflictingSlotsSql,
            new { RoomId = roomId, StartUtc = startUtc, EndUtc = endUtc },
            cancellationToken: cancellationToken));

        return slots.ToArray();
    }
}
