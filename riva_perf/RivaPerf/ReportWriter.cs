// File: ReportWriter.cs
// Renders the dataset, query-plan, and HTTP load results of every phase side by side as Markdown.
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace RivaPerf;

public static class ReportWriter
{
    /// <summary>
    /// Builds the Markdown report; the first phase is the baseline that speed-ups are measured against.
    /// </summary>
    /// <param name="options">Run settings.</param>
    /// <param name="dataset">Generated dataset summary.</param>
    /// <param name="postgresVersion">Server version string.</param>
    /// <param name="phases">Phase results in run order, each covering the same queries and scenarios.</param>
    /// <returns>The full report text.</returns>
    public static string Render(
        PerfOptions options,
        DatasetSummary dataset,
        string postgresVersion,
        IReadOnlyList<PhaseResult> phases)
    {
        var report = new StringBuilder();
        report.AppendLine($"# Riva performance report — {DateTime.UtcNow:yyyy-MM-dd HH:mm} UTC");
        report.AppendLine();
        report.AppendLine("## Environment");
        report.AppendLine();
        report.AppendLine($"- Machine: {Environment.ProcessorCount} logical CPUs, {RuntimeInformation.OSDescription}, {RuntimeInformation.FrameworkDescription}");
        report.AppendLine($"- Database: {postgresVersion} (throwaway Testcontainers instance, default settings)");
        report.AppendLine("- API: Release build, Kestrel on loopback, Production environment, log level Error, default Npgsql pool");
        report.AppendLine($"- Load: {options.Concurrency} concurrent closed-loop clients, {options.WarmupSeconds}s warm-up discarded, {options.DurationSeconds}s measured per scenario");
        report.AppendLine("- Load generator and API share the same machine, so absolute numbers are a lower bound on capacity; compare phases, not machines.");
        report.AppendLine();
        report.AppendLine("## Phases");
        report.AppendLine();
        for (var index = 0; index < phases.Count; index++)
        {
            report.AppendLine($"{index + 1}. {phases[index].Name}");
        }

        report.AppendLine();
        report.AppendLine("Foreign-key indexes (created by `DatabaseInitializer`; dropped for phase 1):");
        report.AppendLine();
        report.AppendLine("```sql");
        foreach (var (_, create) in PerfDatabase.ShippedForeignKeyIndexes)
        {
            report.AppendLine(create + ";");
        }

        report.AppendLine("```");
        report.AppendLine();
        report.AppendLine("Candidate indexes (not in the schema; added for the last phase):");
        report.AppendLine();
        report.AppendLine("```sql");
        foreach (var index in PerfDatabase.CandidateIndexes)
        {
            report.AppendLine(index + ";");
        }

        report.AppendLine("```");
        report.AppendLine();
        report.AppendLine("## Dataset");
        report.AppendLine();
        report.AppendLine("| Rooms | Users | Bookings | Slots | Active (upcoming) slots | Cancelled bookings | DB size |");
        report.AppendLine("|---:|---:|---:|---:|---:|---:|---:|");
        report.AppendLine($"| {dataset.Rooms:N0} | {dataset.Users:N0} | {dataset.Bookings:N0} | {dataset.Slots:N0} | {dataset.ActiveSlots:N0} | {dataset.CancelledBookings:N0} | {dataset.DatabaseSize} |");
        report.AppendLine();

        report.AppendLine("## Query execution time (EXPLAIN ANALYZE, median of 5 warm runs, ms)");
        report.AppendLine();
        report.AppendLine($"| Query | Rows | {PhaseColumns(phases)} |");
        report.AppendLine($"|---|---:|{Separators(phases.Count)}");
        for (var row = 0; row < phases[0].Queries.Count; row++)
        {
            var baseline = phases[0].Queries[row].MedianMilliseconds;
            var cells = phases.Select(phase => Cell(phase.Queries[row].MedianMilliseconds, baseline, higherIsBetter: false));
            report.AppendLine($"| {phases[0].Queries[row].Name} | {phases[0].Queries[row].Rows:N0} | {string.Join(" | ", cells)} |");
        }

        report.AppendLine();
        report.AppendLine("Scan strategy per phase:");
        report.AppendLine();
        report.AppendLine($"| Query | {PhaseColumns(phases)} |");
        report.AppendLine($"|---|{string.Concat(Enumerable.Repeat("---|", phases.Count))}");
        for (var row = 0; row < phases[0].Queries.Count; row++)
        {
            var cells = phases.Select(phase => string.Join("<br>", phase.Queries[row].Scans));
            report.AppendLine($"| {phases[0].Queries[row].Name} | {string.Join(" | ", cells)} |");
        }

        report.AppendLine();
        report.AppendLine("## HTTP throughput (requests/second)");
        report.AppendLine();
        AppendLoadTable(report, phases, result => result.RequestsPerSecond, higherIsBetter: true);
        report.AppendLine("## HTTP p95 latency (ms, includes reading the full body)");
        report.AppendLine();
        AppendLoadTable(report, phases, result => result.P95Milliseconds, higherIsBetter: false);

        report.AppendLine("## Status breakdown");
        report.AppendLine();
        for (var row = 0; row < phases[0].Load.Count; row++)
        {
            var parts = phases.Select((phase, index) => $"phase {index + 1}: {Statuses(phase.Load[row])}");
            report.AppendLine($"- {phases[0].Load[row].Name} (avg body {phases[^1].Load[row].AverageResponseKilobytes:N1} KB): {string.Join("; ", parts)}");
        }

        report.AppendLine();
        report.AppendLine("## Full query plans");
        foreach (var phase in phases)
        {
            report.AppendLine();
            report.AppendLine($"### {phase.Name}");
            foreach (var result in phase.Queries)
            {
                report.AppendLine();
                report.AppendLine($"<details><summary>{result.Name} — {Number(result.MedianMilliseconds)} ms</summary>");
                report.AppendLine();
                report.AppendLine("```");
                foreach (var line in result.Plan)
                {
                    report.AppendLine(line);
                }

                report.AppendLine("```");
                report.AppendLine();
                report.AppendLine("</details>");
            }
        }

        return report.ToString();
    }

    /// <summary>
    /// Appends one table with a column per phase for the selected load metric.
    /// </summary>
    /// <param name="report">Report being built.</param>
    /// <param name="phases">All phases.</param>
    /// <param name="metric">Value to show.</param>
    /// <param name="higherIsBetter">Direction used for the change-versus-baseline factor.</param>
    private static void AppendLoadTable(
        StringBuilder report, IReadOnlyList<PhaseResult> phases, Func<LoadResult, double> metric, bool higherIsBetter)
    {
        report.AppendLine($"| Scenario | {PhaseColumns(phases)} |");
        report.AppendLine($"|---|{Separators(phases.Count)}");
        for (var row = 0; row < phases[0].Load.Count; row++)
        {
            var baseline = metric(phases[0].Load[row]);
            var cells = phases.Select(phase => Cell(metric(phase.Load[row]), baseline, higherIsBetter));
            report.AppendLine($"| {phases[0].Load[row].Name} | {string.Join(" | ", cells)} |");
        }

        report.AppendLine();
    }

    /// <summary>
    /// Header cells "1. name | 2. name | ...".
    /// </summary>
    private static string PhaseColumns(IReadOnlyList<PhaseResult> phases) =>
        string.Join(" | ", phases.Select((phase, index) => $"{index + 1}. {phase.Name}"));

    /// <summary>
    /// One right-aligned Markdown separator cell per phase column.
    /// </summary>
    private static string Separators(int phaseCount) => string.Concat(Enumerable.Repeat("---:|", phaseCount));

    /// <summary>
    /// Formats a value and, after the baseline, how many times better it is than the baseline.
    /// </summary>
    private static string Cell(double value, double baseline, bool higherIsBetter)
    {
        if (value == baseline || baseline <= 0 || value <= 0)
        {
            return Number(value);
        }

        var factor = higherIsBetter ? value / baseline : baseline / value;
        return $"{Number(value)} ({factor.ToString("0.0", CultureInfo.InvariantCulture)}×)";
    }

    /// <summary>
    /// Formats a number with precision suited to its size.
    /// </summary>
    private static string Number(double value) =>
        value.ToString(value < 10 ? "0.00" : "N0", CultureInfo.InvariantCulture);

    /// <summary>
    /// Formats a status breakdown such as "200×1,234".
    /// </summary>
    private static string Statuses(LoadResult result) =>
        string.Join(", ", result.Statuses.Select(pair => $"{pair.Key}×{pair.Value:N0}"));
}
