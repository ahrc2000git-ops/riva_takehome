// File: LoadRunner.cs
// Closed-loop load generator: N workers send requests back-to-back for a fixed time after a discarded warm-up.
using System.Diagnostics;

namespace RivaPerf;

public static class LoadRunner
{
    /// <summary>
    /// Warms the scenario up, then measures it for the configured duration with a fixed number of concurrent workers.
    /// </summary>
    /// <param name="client">Shared HTTP client pointed at the API.</param>
    /// <param name="scenario">Workload to run.</param>
    /// <param name="options">Concurrency, warm-up, and measurement duration.</param>
    /// <returns>Measured throughput, latency percentiles, and status counts (warm-up excluded).</returns>
    public static async Task<LoadResult> RunAsync(HttpClient client, LoadScenario scenario, PerfOptions options)
    {
        await RunWorkersAsync(client, scenario, options.Concurrency, TimeSpan.FromSeconds(options.WarmupSeconds));

        var stopwatch = Stopwatch.StartNew();
        var samples = await RunWorkersAsync(client, scenario, options.Concurrency, TimeSpan.FromSeconds(options.DurationSeconds));
        stopwatch.Stop();

        var all = samples.SelectMany(worker => worker).ToArray();
        var latencies = all.Select(sample => sample.Milliseconds).Order().ToArray();
        var statuses = all
            .GroupBy(sample => sample.Status)
            .OrderBy(group => group.Key, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Count());
        var expected = ((int)scenario.ExpectedStatus).ToString();

        return new LoadResult(
            scenario.Name,
            options.Concurrency,
            stopwatch.Elapsed.TotalSeconds,
            all.Length,
            all.Count(sample => sample.Status != expected),
            all.Length / stopwatch.Elapsed.TotalSeconds,
            Percentile(latencies, 0.50),
            Percentile(latencies, 0.95),
            Percentile(latencies, 0.99),
            latencies.Length == 0 ? 0 : latencies[^1],
            all.Length == 0 ? 0 : all.Average(sample => sample.Bytes) / 1024.0,
            statuses);
    }

    /// <summary>
    /// Runs concurrent workers until the deadline; each worker records its own samples to avoid contention.
    /// </summary>
    /// <param name="client">Shared HTTP client.</param>
    /// <param name="scenario">Workload to run.</param>
    /// <param name="concurrency">Number of workers.</param>
    /// <param name="duration">How long workers keep starting new requests.</param>
    /// <returns>One sample list per worker.</returns>
    private static async Task<List<Sample>[]> RunWorkersAsync(
        HttpClient client, LoadScenario scenario, int concurrency, TimeSpan duration)
    {
        var deadline = Stopwatch.GetTimestamp() + (long)(duration.TotalSeconds * Stopwatch.Frequency);
        var workers = Enumerable.Range(0, concurrency).Select(async _ =>
        {
            var samples = new List<Sample>();
            while (Stopwatch.GetTimestamp() < deadline)
            {
                samples.Add(await SendOnceAsync(client, scenario));
            }

            return samples;
        });

        return await Task.WhenAll(workers);
    }

    /// <summary>
    /// Sends one request, reads the full body, and times the whole exchange.
    /// </summary>
    /// <param name="client">Shared HTTP client.</param>
    /// <param name="scenario">Workload supplying a fresh request.</param>
    /// <returns>Elapsed milliseconds, status code (or the exception type), and body size.</returns>
    private static async Task<Sample> SendOnceAsync(HttpClient client, LoadScenario scenario)
    {
        using var request = scenario.CreateRequest();
        var start = Stopwatch.GetTimestamp();
        try
        {
            using var response = await client.SendAsync(request);
            var body = await response.Content.ReadAsByteArrayAsync();
            return new Sample(Stopwatch.GetElapsedTime(start).TotalMilliseconds, ((int)response.StatusCode).ToString(), body.Length);
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException)
        {
            return new Sample(Stopwatch.GetElapsedTime(start).TotalMilliseconds, exception.GetType().Name, 0);
        }
    }

    /// <summary>
    /// Nearest-rank percentile of an ascending array.
    /// </summary>
    /// <param name="sorted">Latencies in ascending order.</param>
    /// <param name="percentile">Fraction between 0 and 1.</param>
    /// <returns>The percentile value, or 0 for an empty array.</returns>
    private static double Percentile(double[] sorted, double percentile)
    {
        if (sorted.Length == 0)
        {
            return 0;
        }

        var rank = (int)Math.Ceiling(percentile * sorted.Length) - 1;
        return sorted[Math.Clamp(rank, 0, sorted.Length - 1)];
    }
}
