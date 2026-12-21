// File: ApiHost.cs
// Runs the real Riva API (Release build, Kestrel) as a child process pointed at the harness's throwaway PostgreSQL.
using System.Collections.Concurrent;
using System.Diagnostics;

namespace RivaPerf;

public sealed class ApiHost : IAsyncDisposable
{
    private readonly Process _process;
    private readonly ConcurrentQueue<string> _recentOutput = new();

    public Uri BaseAddress { get; }

    /// <summary>
    /// Wraps an already-started API process and the address it listens on.
    /// </summary>
    /// <param name="process">Started child process whose output is being drained.</param>
    /// <param name="baseAddress">Loopback address the API was told to listen on.</param>
    private ApiHost(Process process, Uri baseAddress)
    {
        _process = process;
        BaseAddress = baseAddress;
    }

    /// <summary>
    /// Builds and starts the API in Release with production settings, then waits until it answers HTTP requests.
    /// </summary>
    /// <param name="repoRoot">Repository root containing riva_BookingService.</param>
    /// <param name="connectionString">Connection string for the harness-owned PostgreSQL.</param>
    /// <param name="port">Loopback port for Kestrel.</param>
    /// <returns>A ready host; throws with the API's last output lines if it exits or never becomes ready.</returns>
    public static async Task<ApiHost> StartAsync(string repoRoot, string connectionString, int port)
    {
        var project = Path.Combine(repoRoot, "riva_BookingService", "RivaBookingService.csproj");
        var baseAddress = new Uri($"http://127.0.0.1:{port}");
        var startInfo = new ProcessStartInfo("dotnet")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            WorkingDirectory = repoRoot
        };
        foreach (var argument in new[] { "run", "--project", project, "-c", "Release", "--no-launch-profile" })
        {
            startInfo.ArgumentList.Add(argument);
        }

        startInfo.Environment["ASPNETCORE_URLS"] = baseAddress.ToString();
        startInfo.Environment["ASPNETCORE_ENVIRONMENT"] = "Production";
        startInfo.Environment["ConnectionStrings__BookingDatabase"] = connectionString;
        // Console logging is a known throughput bottleneck; keep only errors so the numbers measure the API, not the console.
        startInfo.Environment["Logging__LogLevel__Default"] = "Error";

        var process = Process.Start(startInfo) ?? throw new InvalidOperationException("Could not start 'dotnet run'.");
        var host = new ApiHost(process, baseAddress);
        // Drain both pipes continuously; an unread pipe fills up and blocks the API's writes.
        process.OutputDataReceived += (_, e) => host.Remember(e.Data);
        process.ErrorDataReceived += (_, e) => host.Remember(e.Data);
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();

        await host.WaitUntilReadyAsync(TimeSpan.FromMinutes(3));
        return host;
    }

    /// <summary>
    /// Polls a cheap endpoint until it returns 200, failing fast if the process exits.
    /// </summary>
    /// <param name="timeout">Maximum time to wait, including the Release build.</param>
    /// <returns>A task that completes when the API is serving requests.</returns>
    private async Task WaitUntilReadyAsync(TimeSpan timeout)
    {
        using var client = new HttpClient { BaseAddress = BaseAddress, Timeout = TimeSpan.FromSeconds(5) };
        var deadline = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < deadline)
        {
            if (_process.HasExited)
            {
                throw new InvalidOperationException($"The API exited with code {_process.ExitCode}.{Environment.NewLine}{RecentOutput()}");
            }

            try
            {
                using var response = await client.GetAsync("/v1/rooms?page=1&pageSize=1");
                if (response.IsSuccessStatusCode)
                {
                    return;
                }
            }
            catch (HttpRequestException)
            {
                // Not listening yet.
            }
            catch (TaskCanceledException)
            {
                // Still starting.
            }

            await Task.Delay(TimeSpan.FromMilliseconds(500));
        }

        throw new TimeoutException($"The API did not become ready within {timeout}.{Environment.NewLine}{RecentOutput()}");
    }

    /// <summary>
    /// Keeps the last 50 output lines for diagnostics.
    /// </summary>
    /// <param name="line">One output line, or null at end of stream.</param>
    private void Remember(string? line)
    {
        if (line is null)
        {
            return;
        }

        _recentOutput.Enqueue(line);
        while (_recentOutput.Count > 50 && _recentOutput.TryDequeue(out _))
        {
        }
    }

    /// <summary>
    /// Formats the retained output lines.
    /// </summary>
    /// <returns>The most recent API output, one line per entry.</returns>
    public string RecentOutput() => string.Join(Environment.NewLine, _recentOutput);

    /// <summary>
    /// Stops the API and every process it spawned (dotnet run starts the app as a child).
    /// </summary>
    /// <returns>A task that completes once the process tree has exited.</returns>
    public async ValueTask DisposeAsync()
    {
        if (!_process.HasExited)
        {
            _process.Kill(entireProcessTree: true);
            await _process.WaitForExitAsync();
        }

        _process.Dispose();
    }
}
