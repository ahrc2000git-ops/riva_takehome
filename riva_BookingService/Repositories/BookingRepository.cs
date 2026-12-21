// File: BookingRepository.cs
// Persists booking creation and two-tier soft cancellation atomically, with shared explicit PostgreSQL read/write SQL.

using System.Text;
using Dapper;
using Npgsql;
using RivaBookingService.Exceptions;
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

    // One statement, one round trip, atomic on its own (no BEGIN/COMMIT needed). Steps, in the order PostgreSQL runs them:
    //  1. locked_room: lock only the target room row. Every creation in that room queues here, giving concurrent
    //     multi-row GiST inserts one lock order (RIVA-7 deadlock fix); unrelated rooms stay independent.
    //  2. active_user: the booker, only if active.
    //  3. new_booking: insert the parent only when both exist (inactive user or unknown room inserts nothing).
    //  4. new_slots: insert every daily slot in ascending order from the parallel arrays.
    //  5. Report which references were found and how many slots were written, so the caller can tell a
    //     missing room from an inactive user. The GiST exclusion constraint still rejects any overlap (23P01).
    private const string CreateBookingSql = """
        WITH locked_room AS (
            SELECT room_id, room_name
            FROM rooms
            WHERE room_id = @RoomId
            FOR UPDATE
        ),
        active_user AS (
            SELECT user_id, name
            FROM users
            WHERE user_id = @BookedByUserId
              AND active
        ),
        new_booking AS (
            INSERT INTO bookings
                (booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc,
                 created_at_utc, cancelled_at_utc)
            SELECT @BookingId, r.room_id, u.user_id, @BookingStartUtc, @BookingEndUtc, @CreatedAtUtc, NULL
            FROM locked_room AS r
            CROSS JOIN active_user AS u
            RETURNING booking_id, room_id
        ),
        new_slots AS (
            INSERT INTO booking_slots
                (booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc, cancelled_at_utc)
            SELECT s.booking_slot_id, b.booking_id, b.room_id, s.slot_date_utc, s.slot_start_utc, s.slot_end_utc, NULL
            FROM new_booking AS b
            CROSS JOIN unnest(@SlotIds, @SlotDates, @SlotStarts, @SlotEnds)
                WITH ORDINALITY AS s(booking_slot_id, slot_date_utc, slot_start_utc, slot_end_utc, position)
            ORDER BY s.position
            RETURNING booking_slot_id
        )
        SELECT EXISTS (SELECT 1 FROM locked_room) AS "RoomFound",
               (SELECT room_name FROM locked_room) AS "RoomName",
               (SELECT name FROM active_user) AS "UserName",
               (SELECT count(*) FROM new_slots) AS "InsertedSlots";
        """;

    private const string LockBookingSql = """
        SELECT booking_id AS "BookingId",
               booking_start_utc AS "BookingStartUtc",
               cancelled_at_utc AS "CancelledAtUtc"
        FROM bookings
        WHERE booking_id = @BookingId
        FOR UPDATE;
        """;

    private const string SelectBookingSlotForCancellationSql = $"""
        SELECT
        {BookingSlotColumns}
        FROM booking_slots
        WHERE booking_slot_id = @SlotId
          AND booking_id = @BookingId;
        """;

    private const string CancelActiveBookingSql = """
        UPDATE bookings
        SET cancelled_at_utc = @NowUtc
        WHERE booking_id = @BookingId
          AND cancelled_at_utc IS NULL;
        """;

    private const string CancelActiveBookingSlotsSql = """
        UPDATE booking_slots
        SET cancelled_at_utc = @NowUtc
        WHERE booking_id = @BookingId
          AND cancelled_at_utc IS NULL;
        """;

    private const string CancelActiveBookingSlotSql = """
        UPDATE booking_slots
        SET cancelled_at_utc = @NowUtc
        WHERE booking_slot_id = @SlotId
          AND booking_id = @BookingId
          AND cancelled_at_utc IS NULL;
        """;

    private const string CountActiveBookingSlotsSql = """
        SELECT COUNT(*)
        FROM booking_slots
        WHERE booking_id = @BookingId
          AND cancelled_at_utc IS NULL;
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
    /// Locks the room, checks both references, and inserts the parent with every slot in one SQL statement and one
    /// round trip. Only an overlap needs a second query, to report the occupied windows.
    /// </summary>
    /// <param name="booking">Parent booking row to insert.</param>
    /// <param name="slots">Daily slots to insert, written in ascending start/end order.</param>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>
    /// The persisted booking with display names, built from the values just written. Throws EntityNotFoundException
    /// for an unknown room (checked first) or unknown/inactive user, and BookingConflictException on SQLSTATE 23P01.
    /// </returns>
    public async Task<BookingReadModel> CreateBookingAsync(
        Booking booking,
        IReadOnlyList<BookingSlot> slots,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(booking);
        ArgumentNullException.ThrowIfNull(slots);

        var orderedSlots = slots
            .OrderBy(slot => slot.SlotStartUtc)
            .ThenBy(slot => slot.SlotEndUtc)
            .ToArray();

        // Slots travel as parallel arrays that the statement unnests. Npgsql sends them as native PostgreSQL arrays.
        var parameters = new
        {
            booking.BookingId,
            booking.RoomId,
            booking.BookedByUserId,
            booking.BookingStartUtc,
            booking.BookingEndUtc,
            booking.CreatedAtUtc,
            SlotIds = orderedSlots.Select(slot => slot.BookingSlotId).ToArray(),
            SlotDates = orderedSlots.Select(slot => slot.SlotDateUtc).ToArray(),
            SlotStarts = orderedSlots.Select(slot => slot.SlotStartUtc).ToArray(),
            SlotEnds = orderedSlots.Select(slot => slot.SlotEndUtc).ToArray()
        };

        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        CreateBookingResult result;
        try
        {
            result = await connection.QuerySingleAsync<CreateBookingResult>(new CommandDefinition(
                CreateBookingSql,
                parameters,
                cancellationToken: cancellationToken));
        }
        catch (PostgresException ex) when (PostgresExceptionTranslator.IsExclusionViolation(ex))
        {
            // The failed statement has already rolled back. Read the occupied windows on the same connection;
            // this cannot be folded into the statement above because its snapshot predates any booking that
            // committed while it waited for the room lock.
            var conflicts = await GetConflictingSlotsAsync(
                connection,
                booking.RoomId,
                booking.BookingStartUtc,
                booking.BookingEndUtc,
                cancellationToken);

            throw PostgresExceptionTranslator.CreateConflictException(conflicts);
        }
        catch (PostgresException ex) when (PostgresExceptionTranslator.IsForeignKeyViolation(ex))
        {
            // Defensive: the statement checks both references first, so this needs a concurrent reference delete.
            throw PostgresExceptionTranslator.CreateForeignKeyNotFoundException();
        }

        if (!result.RoomFound)
        {
            throw new EntityNotFoundException($"Room '{booking.RoomId}' was not found.");
        }

        if (result.UserName is null)
        {
            throw new EntityNotFoundException($"Active user '{booking.BookedByUserId}' was not found.");
        }

        if (result.InsertedSlots != orderedSlots.Length)
        {
            throw new InvalidOperationException(
                $"Booking '{booking.BookingId}' wrote {result.InsertedSlots} of {orderedSlots.Length} slots.");
        }

        return new BookingReadModel
        {
            BookingId = booking.BookingId,
            RoomId = booking.RoomId,
            RoomName = result.RoomName!,
            BookedByUserId = booking.BookedByUserId,
            BookedByUserName = result.UserName,
            BookingStartUtc = booking.BookingStartUtc,
            BookingEndUtc = booking.BookingEndUtc,
            CreatedAtUtc = booking.CreatedAtUtc,
            CancelledAtUtc = null,
            Slots = orderedSlots
        };
    }

    /// <summary>
    /// Locks one parent, applies cancellation-before-cutoff precedence, and commits guarded parent/active-child updates atomically.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier to cancel.</param>
    /// <param name="nowUtc">Single service-captured instant used for the strict start check and every timestamp write.</param>
    /// <param name="cancellationToken">Token propagated to all commands and the transaction commit.</param>
    /// <returns>A task completing after commit; every failure rolls back before its domain or unexpected exception propagates.</returns>
    public async Task CancelBookingAsync(
        Guid bookingId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default)
    {
        // Any exception below leaves the transaction uncommitted; disposing it rolls back.
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var booking = await LockRequiredBookingAsync(connection, transaction, bookingId, cancellationToken);

        if (booking.CancelledAtUtc is not null)
        {
            throw new BookingConflictException($"Booking '{bookingId}' has already been cancelled.");
        }

        if (booking.BookingStartUtc <= nowUtc)
        {
            throw new BookingValidationException(
                $"Booking '{bookingId}' cannot be cancelled because it has already started.");
        }

        var parameters = new { BookingId = bookingId, NowUtc = nowUtc };
        var affectedRows = await connection.ExecuteAsync(new CommandDefinition(
            CancelActiveBookingSql,
            parameters,
            transaction: transaction,
            cancellationToken: cancellationToken));

        EnsureGuardedUpdateSucceeded(
            affectedRows,
            $"Booking '{bookingId}' has already been cancelled.");

        await connection.ExecuteAsync(new CommandDefinition(
            CancelActiveBookingSlotsSql,
            parameters,
            transaction: transaction,
            cancellationToken: cancellationToken));

        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>
    /// Serializes on the parent row, cancels a matching unstarted slot, and rolls up the parent when no active child remains.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier used for both locking and slot ownership.</param>
    /// <param name="slotId">Target child identifier.</param>
    /// <param name="nowUtc">Single service-captured instant used for the strict slot start check and timestamp writes.</param>
    /// <param name="cancellationToken">Token propagated to all commands and the transaction commit.</param>
    /// <returns>A task completing after commit; rejected lookups, states, and cutoffs leave every timestamp unchanged.</returns>
    public async Task CancelBookingSlotAsync(
        Guid bookingId,
        Guid slotId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default)
    {
        // Any exception below leaves the transaction uncommitted; disposing it rolls back.
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var booking = await LockRequiredBookingAsync(connection, transaction, bookingId, cancellationToken);

        var slotParameters = new { BookingId = bookingId, SlotId = slotId };
        var slot = await connection.QuerySingleOrDefaultAsync<BookingSlot>(new CommandDefinition(
            SelectBookingSlotForCancellationSql,
            slotParameters,
            transaction: transaction,
            cancellationToken: cancellationToken));

        if (slot is null)
        {
            throw new EntityNotFoundException(
                $"Booking slot '{slotId}' was not found for booking '{bookingId}'.");
        }

        if (slot.CancelledAtUtc is not null)
        {
            throw new BookingConflictException($"Booking slot '{slotId}' has already been cancelled.");
        }

        if (slot.SlotStartUtc <= nowUtc)
        {
            throw new BookingValidationException(
                $"Booking slot '{slotId}' cannot be cancelled because it has already started.");
        }

        if (booking.CancelledAtUtc is not null)
        {
            throw new BookingConflictException($"Booking '{bookingId}' has already been cancelled.");
        }

        var writeParameters = new { BookingId = bookingId, SlotId = slotId, NowUtc = nowUtc };
        var affectedRows = await connection.ExecuteAsync(new CommandDefinition(
            CancelActiveBookingSlotSql,
            writeParameters,
            transaction: transaction,
            cancellationToken: cancellationToken));

        EnsureGuardedUpdateSucceeded(
            affectedRows,
            $"Booking slot '{slotId}' has already been cancelled.");

        var activeSlotCount = await connection.ExecuteScalarAsync<long>(new CommandDefinition(
            CountActiveBookingSlotsSql,
            new { BookingId = bookingId },
            transaction: transaction,
            cancellationToken: cancellationToken));

        if (activeSlotCount == 0)
        {
            await connection.ExecuteAsync(new CommandDefinition(
                CancelActiveBookingSql,
                new { BookingId = bookingId, NowUtc = nowUtc },
                transaction: transaction,
                cancellationToken: cancellationToken));
        }

        await transaction.CommitAsync(cancellationToken);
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
    /// Acquires the shared parent-row lock before either cancellation flow validates persisted state, or throws 404 if absent.
    /// </summary>
    /// <param name="connection">Open PostgreSQL connection owning the cancellation transaction.</param>
    /// <param name="transaction">Active transaction whose lifetime retains the row lock.</param>
    /// <param name="bookingId">Parent booking identifier to lock.</param>
    /// <param name="cancellationToken">Token propagated to the locking query.</param>
    /// <returns>The locked parent's cancellation-relevant fields.</returns>
    private static async Task<Booking> LockRequiredBookingAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        Guid bookingId,
        CancellationToken cancellationToken)
    {
        var booking = await connection.QuerySingleOrDefaultAsync<Booking>(new CommandDefinition(
            LockBookingSql,
            new { BookingId = bookingId },
            transaction: transaction,
            cancellationToken: cancellationToken));

        return booking ?? throw new EntityNotFoundException($"Booking '{bookingId}' was not found.");
    }

    /// <summary>
    /// Converts a zero-row guarded cancellation update into the required privacy-safe duplicate-cancellation conflict.
    /// </summary>
    /// <param name="affectedRows">Number of rows changed by the guarded UPDATE.</param>
    /// <param name="conflictMessage">Caller-facing message containing only the target booking or slot identifier.</param>
    /// <returns>Nothing when exactly one row was updated; otherwise throws BookingConflictException.</returns>
    private static void EnsureGuardedUpdateSucceeded(int affectedRows, string conflictMessage)
    {
        if (affectedRows != 1)
        {
            throw new BookingConflictException(conflictMessage);
        }
    }

    /// <summary>
    /// Queries every active persisted slot overlapping the requested half-open range without reading user identity.
    /// </summary>
    /// <param name="connection">Already-open, post-rollback PostgreSQL connection reused to avoid nested pool checkout.</param>
    /// <param name="roomId">Room whose occupied windows should be returned.</param>
    /// <param name="startUtc">Inclusive requested start instant.</param>
    /// <param name="endUtc">Exclusive requested end instant.</param>
    /// <param name="cancellationToken">Token used to cancel the fresh post-rollback query.</param>
    /// <returns>Actual occupied slots ordered by ascending start and then end timestamps.</returns>
    private static async Task<IReadOnlyList<BookingSlot>> GetConflictingSlotsAsync(
        NpgsqlConnection connection,
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        CancellationToken cancellationToken)
    {
        var slots = await connection.QueryAsync<BookingSlot>(new CommandDefinition(
            SelectConflictingSlotsSql,
            new { RoomId = roomId, StartUtc = startUtc, EndUtc = endUtc },
            cancellationToken: cancellationToken));

        return slots.ToArray();
    }
}
