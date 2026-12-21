// File: PerfDatabase.cs
// Owns the throwaway PostgreSQL container, the bulk history dataset, and the candidate indexes being evaluated.
using Dapper;
using Npgsql;
using Testcontainers.PostgreSql;

namespace RivaPerf;

public sealed class PerfDatabase : IAsyncDisposable
{
    // Deterministic ID prefixes keep generated rows recognisable and away from the API's seeded 1000…/2000… IDs.
    private const string HistoryRoomPrefix = "30000000-0000-0000-0000-";
    private const string WriteRoomPrefix = "31000000-0000-0000-0000-";
    private const string UserPrefix = "40000000-0000-0000-0000-";
    public static readonly Guid ConflictRoomId = Guid.Parse("32000000-0000-0000-0000-000000000001");
    public const int WriteRoomCount = 50;

    /// <summary>
    /// Candidate indexes under evaluation, on top of the production schema (which already indexes every foreign key:
    /// booking_slots.booking_id, bookings(room_id, start), bookings(booked_by_user_id, start), and booking_slots.room_id
    /// via the GiST constraint). The report compares query plans and API latency with and without these.
    /// </summary>
    public static readonly string[] CandidateIndexes =
    [
        // Active/past partition predicate (slot_end_utc > or <= now) on non-cancelled slots.
        "CREATE INDEX IF NOT EXISTS ix_booking_slots_active_end ON booking_slots (slot_end_utc) WHERE cancelled_at_utc IS NULL",
        // ?date= filter on the occupied UTC slot date.
        "CREATE INDEX IF NOT EXISTS ix_booking_slots_active_date ON booking_slots (slot_date_utc) WHERE cancelled_at_utc IS NULL"
    ];

    /// <summary>
    /// The foreign-key indexes the API's DatabaseInitializer creates. Kept in step with it: the harness verifies
    /// they exist before dropping them to measure the original (unindexed) schema, then recreates them.
    /// </summary>
    public static readonly (string Name, string Create)[] ShippedForeignKeyIndexes =
    [
        ("ix_booking_slots_booking_id", "CREATE INDEX ix_booking_slots_booking_id ON booking_slots (booking_id)"),
        ("ix_bookings_room_id_start", "CREATE INDEX ix_bookings_room_id_start ON bookings (room_id, booking_start_utc)"),
        ("ix_bookings_booked_by_user_id_start", "CREATE INDEX ix_bookings_booked_by_user_id_start ON bookings (booked_by_user_id, booking_start_utc)")
    ];

    private readonly PostgreSqlContainer _container;

    public NpgsqlDataSource DataSource { get; }

    public string ConnectionString => _container.GetConnectionString();

    /// <summary>
    /// Wraps a started container and a data source for the harness's own direct SQL.
    /// </summary>
    /// <param name="container">Started PostgreSQL 16 container.</param>
    private PerfDatabase(PostgreSqlContainer container)
    {
        _container = container;
        DataSource = NpgsqlDataSource.Create(container.GetConnectionString());
    }

    /// <summary>
    /// Starts a fresh PostgreSQL 16 container that only this run uses; the Compose database is never touched.
    /// </summary>
    /// <returns>The started database.</returns>
    public static async Task<PerfDatabase> StartAsync()
    {
        var container = new PostgreSqlBuilder("postgres:16")
            .WithDatabase("riva_perf")
            .Build();
        await container.StartAsync();
        return new PerfDatabase(container);
    }

    /// <summary>
    /// Bulk-inserts rooms, users, and roughly two years of single-day bookings (about 9% upcoming, 5% cancelled)
    /// into the schema the API has already created, plus empty rooms for write tests and one conflict sentinel.
    /// </summary>
    /// <param name="options">Dataset sizes.</param>
    /// <returns>Row counts actually present after seeding.</returns>
    public async Task<DatasetSummary> SeedAsync(PerfOptions options)
    {
        // Spread each room's bookings over ~770 days ending ~70 days ahead; a step of at least 2h keeps 1h bookings apart.
        var stepHours = Math.Max(2, 770 * 24 / options.BookingsPerRoom);
        const string sql = """
            INSERT INTO rooms (room_id, room_name)
            SELECT (@HistoryRoomPrefix || lpad(i::text, 12, '0'))::uuid, 'Perf Room ' || lpad(i::text, 4, '0')
            FROM generate_series(1, @Rooms) AS i;

            INSERT INTO rooms (room_id, room_name)
            SELECT (@WriteRoomPrefix || lpad(i::text, 12, '0'))::uuid, 'Perf Write Room ' || lpad(i::text, 4, '0')
            FROM generate_series(1, @WriteRooms) AS i;

            INSERT INTO rooms (room_id, room_name) VALUES (@ConflictRoomId, 'Perf Conflict Room');

            INSERT INTO users (user_id, name, active)
            SELECT (@UserPrefix || lpad(i::text, 12, '0'))::uuid, 'Perf User ' || lpad(i::text, 5, '0'), TRUE
            FROM generate_series(1, @Users) AS i;

            INSERT INTO bookings (booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc, cancelled_at_utc)
            SELECT gen_random_uuid(),
                   (@HistoryRoomPrefix || lpad(r::text, 12, '0'))::uuid,
                   (@UserPrefix || lpad((((r * 7919 + k) % @Users) + 1)::text, 12, '0'))::uuid,
                   g.start_utc,
                   g.start_utc + interval '1 hour',
                   g.start_utc - interval '7 days',
                   CASE WHEN (r + k) % 20 = 0 THEN LEAST(now(), g.start_utc - interval '1 day') END
            FROM generate_series(1, @Rooms) AS r
            CROSS JOIN generate_series(0, @BookingsPerRoom - 1) AS k
            CROSS JOIN LATERAL (
                SELECT date_trunc('hour', now()) - interval '700 days'
                       + make_interval(hours => k * @StepHours + (r % 24)) AS start_utc
            ) AS g;

            -- Hour-aligned one-hour bookings never cross midnight, so each has exactly one daily slot.
            INSERT INTO booking_slots (booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc, cancelled_at_utc)
            SELECT gen_random_uuid(), booking_id, room_id, (booking_start_utc AT TIME ZONE 'UTC')::date,
                   booking_start_utc, booking_end_utc, cancelled_at_utc
            FROM bookings;

            -- One upcoming booking that every "POST conflict" request collides with.
            WITH sentinel AS (
                INSERT INTO bookings (booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc)
                VALUES (gen_random_uuid(), @ConflictRoomId, (@UserPrefix || lpad('1', 12, '0'))::uuid,
                        @ConflictStartUtc, @ConflictStartUtc + interval '1 hour', now())
                RETURNING booking_id, room_id, booking_start_utc, booking_end_utc
            )
            INSERT INTO booking_slots (booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc)
            SELECT gen_random_uuid(), booking_id, room_id, (booking_start_utc AT TIME ZONE 'UTC')::date, booking_start_utc, booking_end_utc
            FROM sentinel;

            ANALYZE;
            """;

        await using var connection = await DataSource.OpenConnectionAsync();
        await connection.ExecuteAsync(new CommandDefinition(sql, new
        {
            HistoryRoomPrefix,
            WriteRoomPrefix,
            UserPrefix,
            ConflictRoomId,
            ConflictStartUtc = ConflictWindowStartUtc,
            options.Rooms,
            WriteRooms = WriteRoomCount,
            options.Users,
            options.BookingsPerRoom,
            StepHours = stepHours
        }, commandTimeout: 600));

        return await connection.QuerySingleAsync<DatasetSummary>("""
            SELECT (SELECT count(*) FROM rooms) AS Rooms,
                   (SELECT count(*) FROM users) AS Users,
                   (SELECT count(*) FROM bookings) AS Bookings,
                   (SELECT count(*) FROM booking_slots) AS Slots,
                   (SELECT count(*) FROM booking_slots WHERE cancelled_at_utc IS NULL AND slot_end_utc > now()) AS ActiveSlots,
                   (SELECT count(*) FROM bookings WHERE cancelled_at_utc IS NOT NULL) AS CancelledBookings,
                   (SELECT pg_size_pretty(pg_database_size(current_database()))) AS DatabaseSize
            """);
    }

    /// <summary>
    /// Start of the occupied window used by the conflict scenario: tomorrow 12:00 UTC.
    /// </summary>
    public static DateTimeOffset ConflictWindowStartUtc { get; } =
        new DateTimeOffset(DateTime.UtcNow.Date.AddDays(1).AddHours(12), TimeSpan.Zero);

    /// <summary>
    /// Drops the shipped foreign-key indexes to reproduce the original schema, after checking the API created all of them.
    /// </summary>
    /// <returns>A task that completes when the indexes are gone and statistics are refreshed.</returns>
    public async Task DropShippedForeignKeyIndexesAsync()
    {
        await using var connection = await DataSource.OpenConnectionAsync();
        var names = ShippedForeignKeyIndexes.Select(index => index.Name).ToArray();
        var present = await connection.ExecuteScalarAsync<long>(
            "SELECT count(*) FROM pg_indexes WHERE indexname = ANY(@Names)", new { Names = names });
        if (present != names.Length)
        {
            throw new InvalidOperationException(
                $"Expected the API to create {names.Length} FK indexes but found {present}; update ShippedForeignKeyIndexes to match DatabaseInitializer.");
        }

        foreach (var name in names)
        {
            await connection.ExecuteAsync($"DROP INDEX {name}");
        }

        await connection.ExecuteAsync("ANALYZE;");
    }

    /// <summary>
    /// Recreates the shipped foreign-key indexes, returning the database to the current production schema.
    /// </summary>
    /// <returns>A task that completes when the indexes are usable.</returns>
    public async Task CreateShippedForeignKeyIndexesAsync()
    {
        await using var connection = await DataSource.OpenConnectionAsync();
        foreach (var (_, create) in ShippedForeignKeyIndexes)
        {
            await connection.ExecuteAsync(new CommandDefinition(create, commandTimeout: 600));
        }

        await connection.ExecuteAsync("ANALYZE;");
    }

    /// <summary>
    /// Creates every candidate index and refreshes planner statistics.
    /// </summary>
    /// <returns>A task that completes when the indexes are usable.</returns>
    public async Task CreateCandidateIndexesAsync()
    {
        await using var connection = await DataSource.OpenConnectionAsync();
        foreach (var statement in CandidateIndexes)
        {
            await connection.ExecuteAsync(new CommandDefinition(statement, commandTimeout: 600));
        }

        await connection.ExecuteAsync("ANALYZE;");
    }

    /// <summary>
    /// Deletes every booking created by the write scenario so both phases read exactly the same dataset.
    /// Only the empty write rooms are touched; the history data and the conflict sentinel stay.
    /// </summary>
    /// <returns>The number of bookings removed.</returns>
    public async Task<int> ResetWriteRoomsAsync()
    {
        await using var connection = await DataSource.OpenConnectionAsync();
        await connection.ExecuteAsync("DELETE FROM booking_slots WHERE room_id::text LIKE '31000000-%'");
        var removed = await connection.ExecuteAsync("DELETE FROM bookings WHERE room_id::text LIKE '31000000-%'");
        await connection.ExecuteAsync("ANALYZE bookings; ANALYZE booking_slots;");
        return removed;
    }

    /// <summary>
    /// Picks random existing booking IDs for GET-by-ID requests.
    /// </summary>
    /// <param name="count">Number of IDs wanted.</param>
    /// <returns>Up to count booking IDs.</returns>
    public async Task<Guid[]> SampleBookingIdsAsync(int count)
    {
        await using var connection = await DataSource.OpenConnectionAsync();
        return (await connection.QueryAsync<Guid>(
            "SELECT booking_id FROM bookings ORDER BY random() LIMIT @Count", new { Count = count })).ToArray();
    }

    /// <summary>
    /// Builds the deterministic ID of the n-th generated history room (1-based).
    /// </summary>
    public static Guid HistoryRoomId(int number) => Guid.Parse(HistoryRoomPrefix + number.ToString("D12"));

    /// <summary>
    /// Builds the deterministic ID of the n-th empty write room (1-based).
    /// </summary>
    public static Guid WriteRoomId(int number) => Guid.Parse(WriteRoomPrefix + number.ToString("D12"));

    /// <summary>
    /// Builds the deterministic ID of the n-th generated user (1-based).
    /// </summary>
    public static Guid UserId(int number) => Guid.Parse(UserPrefix + number.ToString("D12"));

    /// <summary>
    /// Releases the data source and removes the container and its data.
    /// </summary>
    /// <returns>A task that completes once the container is gone.</returns>
    public async ValueTask DisposeAsync()
    {
        await DataSource.DisposeAsync();
        await _container.DisposeAsync();
    }
}
