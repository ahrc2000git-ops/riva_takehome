// File: QueryResult.cs
// One read query's measured median execution time, returned row count, scan strategy, and full plan.
namespace RivaPerf;

public sealed record QueryResult(
    string Name,
    double MedianMilliseconds,
    long Rows,
    IReadOnlyList<string> Scans,
    IReadOnlyList<string> Plan);
