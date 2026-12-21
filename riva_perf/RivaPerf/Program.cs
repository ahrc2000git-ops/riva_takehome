// File: Program.cs
// Entry point: starts an isolated PostgreSQL + the real API, loads ~100k bookings, then measures query plans and
// HTTP load twice (without and with candidate indexes) and writes a Markdown report under riva_perf/results.
using Dapper;
using RivaPerf;

var options = PerfOptions.Parse(args);
var repoRoot = RepoPaths.FindRoot();

Console.WriteLine("Starting throwaway PostgreSQL 16 container...");
await using var database = await PerfDatabase.StartAsync();

Console.WriteLine("Building and starting the API (Release)...");
await using var api = await ApiHost.StartAsync(repoRoot, database.ConnectionString, options.ApiPort);

Console.WriteLine($"Seeding {options.Rooms * options.BookingsPerRoom:N0} bookings...");
var dataset = await database.SeedAsync(options);
await using var versionConnection = await database.DataSource.OpenConnectionAsync();
var postgresVersion = await versionConnection.QuerySingleAsync<string>("SELECT split_part(version(), ',', 1)");
var bookingIds = await database.SampleBookingIdsAsync(2000);

using var client = new HttpClient(new SocketsHttpHandler { MaxConnectionsPerServer = int.MaxValue })
{
    BaseAddress = api.BaseAddress,
    Timeout = TimeSpan.FromSeconds(60)
};
var scenarios = Scenarios.Create(options, bookingIds);

// Every phase reads identical data: bookings created by the write scenario are removed before the next phase.
Console.WriteLine("Dropping the FK indexes to reproduce the original schema...");
await database.DropShippedForeignKeyIndexesAsync();
var original = await RunPhaseAsync("Original schema (no FK indexes)");

// Recreate the FK indexes before the reset: without the booking_slots.booking_id index every deleted booking scans
// the whole slot table for its foreign-key check, which times out after tens of thousands of writes.
await database.CreateShippedForeignKeyIndexesAsync();
Console.WriteLine($"Removed {await database.ResetWriteRoomsAsync():N0} bookings created by the write scenario.");
var current = await RunPhaseAsync("Current schema (FK indexes)");

Console.WriteLine($"Removed {await database.ResetWriteRoomsAsync():N0} bookings created by the write scenario.");
await database.CreateCandidateIndexesAsync();
var candidates = await RunPhaseAsync("Current + candidate slot indexes");

var report = ReportWriter.Render(options, dataset, postgresVersion, [original, current, candidates]);
var resultsDirectory = Path.Combine(repoRoot, "riva_perf", "results");
Directory.CreateDirectory(resultsDirectory);
var reportPath = Path.Combine(resultsDirectory, $"perf-report-{DateTime.UtcNow:yyyyMMdd-HHmmss}.md");
await File.WriteAllTextAsync(reportPath, report);
Console.WriteLine($"Report written to {reportPath}");
return;

// Runs the query-plan benchmark and every load scenario once, printing a line per measurement.
async Task<PhaseResult> RunPhaseAsync(string name)
{
    Console.WriteLine($"== {name} ==");
    var queries = await QueryBenchmark.RunAsync(database.DataSource, bookingIds[0]);
    foreach (var query in queries)
    {
        Console.WriteLine($"  SQL  {query.Name,-55} {query.MedianMilliseconds,9:N2} ms  rows={query.Rows:N0}");
    }

    var load = new List<LoadResult>();
    foreach (var scenario in scenarios)
    {
        var result = await LoadRunner.RunAsync(client, scenario, options);
        load.Add(result);
        Console.WriteLine($"  HTTP {result.Name,-55} {result.RequestsPerSecond,7:N0} req/s  p50={result.P50Milliseconds:N1}  " +
            $"p95={result.P95Milliseconds:N1}  p99={result.P99Milliseconds:N1} ms  unexpected={result.Unexpected}");
    }

    return new PhaseResult(name, queries, load);
}
