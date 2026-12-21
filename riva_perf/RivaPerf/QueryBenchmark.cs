// File: QueryBenchmark.cs
// Runs EXPLAIN (ANALYZE, BUFFERS) on the API's read-query shapes and records median execution time plus scan strategy.
using System.Globalization;
using System.Text.RegularExpressions;
using Dapper;
using Npgsql;

namespace RivaPerf;

public static partial class QueryBenchmark
{
    private const int MeasuredRuns = 5;

    // Mirrors BookingRepository.SelectBookingListSql (shared joined projection used by all four list endpoints).
    private const string ListSelect = """
        SELECT b.booking_id, b.room_id, r.room_name, b.booked_by_user_id, u.name,
               b.booking_start_utc, b.booking_end_utc, b.created_at_utc, b.cancelled_at_utc,
               s.booking_slot_id, s.slot_date_utc, s.slot_start_utc, s.slot_end_utc, s.cancelled_at_utc
        FROM bookings AS b
        INNER JOIN rooms AS r ON r.room_id = b.room_id
        INNER JOIN users AS u ON u.user_id = b.booked_by_user_id
        INNER JOIN booking_slots AS s ON s.booking_id = b.booking_id
        WHERE b.cancelled_at_utc IS NULL
          AND s.cancelled_at_utc IS NULL
        """;

    private const string ActiveOrder =
        "ORDER BY b.booking_start_utc ASC, b.booking_id ASC, s.slot_start_utc ASC, s.slot_end_utc ASC, s.booking_slot_id ASC";

    private const string PastOrder =
        "ORDER BY b.booking_start_utc DESC, b.booking_id DESC, s.slot_start_utc DESC, s.slot_end_utc DESC, s.booking_slot_id DESC";

    /// <summary>
    /// The read queries the API issues, with the same predicates and ordering as BookingRepository.
    /// </summary>
    /// <param name="sampleBookingId">An existing booking for the by-ID slot lookup.</param>
    /// <returns>Named SQL statements with their parameters.</returns>
    public static IReadOnlyList<(string Name, string Sql, object Parameters)> Queries(Guid sampleBookingId)
    {
        var now = DateTimeOffset.UtcNow;
        // Passed as text and cast in SQL: Dapper has no built-in DateOnly parameter support.
        var inSevenDays = now.UtcDateTime.Date.AddDays(7).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        return
        [
            ("All active bookings (client timeline load)",
                $"{ListSelect} AND s.slot_end_utc > @Now {ActiveOrder}", new { Now = now }),
            ("Active schedule for one date (?date=)",
                $"{ListSelect} AND s.slot_end_utc > @Now AND s.slot_date_utc = @Date::date {ActiveOrder}", new { Now = now, Date = inSevenDays }),
            ("Room schedule (/rooms/{id}/bookings)",
                $"{ListSelect} AND s.slot_end_utc > @Now AND b.room_id = @RoomId {ActiveOrder}", new { Now = now, RoomId = PerfDatabase.HistoryRoomId(42) }),
            ("User active bookings (/users/{id}/bookings)",
                $"{ListSelect} AND s.slot_end_utc > @Now AND b.booked_by_user_id = @UserId {ActiveOrder}", new { Now = now, UserId = PerfDatabase.UserId(42) }),
            ("User past bookings (/bookings/past?userId=)",
                $"{ListSelect} AND s.slot_end_utc <= @Now AND b.booked_by_user_id = @UserId {PastOrder}", new { Now = now, UserId = PerfDatabase.UserId(42) }),
            ("Slots of one booking (GET by ID, post-create reload)",
                "SELECT * FROM booking_slots WHERE booking_id = @BookingId ORDER BY slot_start_utc, slot_end_utc", new { BookingId = sampleBookingId }),
            ("Conflict lookup after 409 (room + range)",
                """
                SELECT * FROM booking_slots
                WHERE room_id = @RoomId AND cancelled_at_utc IS NULL AND slot_start_utc < @End AND slot_end_utc > @Start
                ORDER BY slot_start_utc, slot_end_utc
                """,
                new { RoomId = PerfDatabase.ConflictRoomId, Start = PerfDatabase.ConflictWindowStartUtc, End = PerfDatabase.ConflictWindowStartUtc.AddHours(1) })
        ];
    }

    /// <summary>
    /// Runs each query once to warm the cache, then five times under EXPLAIN ANALYZE, keeping the median time.
    /// </summary>
    /// <param name="dataSource">Harness-owned database.</param>
    /// <param name="sampleBookingId">An existing booking ID for the by-ID query.</param>
    /// <returns>One result per query.</returns>
    public static async Task<IReadOnlyList<QueryResult>> RunAsync(NpgsqlDataSource dataSource, Guid sampleBookingId)
    {
        var results = new List<QueryResult>();
        await using var connection = await dataSource.OpenConnectionAsync();
        foreach (var (name, sql, parameters) in Queries(sampleBookingId))
        {
            var explain = $"EXPLAIN (ANALYZE, BUFFERS) {sql}";
            await connection.QueryAsync<string>(explain, parameters);

            var timings = new List<double>();
            IReadOnlyList<string> plan = [];
            for (var run = 0; run < MeasuredRuns; run++)
            {
                plan = (await connection.QueryAsync<string>(explain, parameters)).ToArray();
                timings.Add(ParseExecutionTime(plan));
            }

            timings.Sort();
            var rows = ParseTopRows(plan);
            var scans = plan
                .Select(line => ScanNode().Match(line))
                .Where(match => match.Success)
                .Select(match => match.Value.Trim())
                .Distinct()
                .ToArray();
            results.Add(new QueryResult(name, timings[timings.Count / 2], rows, scans, plan));
        }

        return results;
    }

    /// <summary>
    /// Reads "Execution Time: N ms" from a text plan.
    /// </summary>
    /// <param name="plan">EXPLAIN ANALYZE output lines.</param>
    /// <returns>Execution time in milliseconds.</returns>
    private static double ParseExecutionTime(IReadOnlyList<string> plan)
    {
        var line = plan.Last(text => text.StartsWith("Execution Time:", StringComparison.Ordinal));
        return double.Parse(ExecutionTime().Match(line).Groups[1].Value, CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// Reads the actual row count of the top plan node.
    /// </summary>
    /// <param name="plan">EXPLAIN ANALYZE output lines.</param>
    /// <returns>Rows returned by the query.</returns>
    private static long ParseTopRows(IReadOnlyList<string> plan)
    {
        var match = ActualRows().Match(plan[0]);
        return match.Success ? long.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture) : -1;
    }

    [GeneratedRegex(@"Execution Time: ([0-9.]+) ms")]
    private static partial Regex ExecutionTime();

    [GeneratedRegex(@"actual time=[0-9.]+\.\.[0-9.]+ rows=([0-9]+)")]
    private static partial Regex ActualRows();

    // e.g. "Seq Scan on booking_slots s", "Index Scan using ix_... on bookings b", "Bitmap Heap Scan on booking_slots s".
    [GeneratedRegex(@"(Parallel )?(Seq|Index Only|Index|Bitmap Heap|Bitmap Index) Scan (using \S+ )?on \S+")]
    private static partial Regex ScanNode();
}
