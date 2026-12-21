// File: PhaseResult.cs
// Query-plan and HTTP load results for one phase of the run (without or with the candidate indexes).
namespace RivaPerf;

public sealed record PhaseResult(
    string Name,
    IReadOnlyList<QueryResult> Queries,
    IReadOnlyList<LoadResult> Load);
