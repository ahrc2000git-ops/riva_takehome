// File: LoadResult.cs
// Throughput, latency percentiles, and status breakdown for one load scenario.
namespace RivaPerf;

public sealed record LoadResult(
    string Name,
    int Concurrency,
    double DurationSeconds,
    int Requests,
    int Unexpected,
    double RequestsPerSecond,
    double P50Milliseconds,
    double P95Milliseconds,
    double P99Milliseconds,
    double MaxMilliseconds,
    double AverageResponseKilobytes,
    IReadOnlyDictionary<string, int> Statuses);
