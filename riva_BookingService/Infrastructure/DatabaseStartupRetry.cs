// File: DatabaseStartupRetry.cs
// Retries a startup database action while PostgreSQL is still starting or not yet accepting connections,
// so the API tolerates being launched before the Compose database reports healthy.

using Npgsql;

namespace RivaBookingService.Infrastructure;

public static class DatabaseStartupRetry
{
    public const int DefaultMaxAttempts = 10;
    public static readonly TimeSpan DefaultDelay = TimeSpan.FromSeconds(2);

    /// <summary>
    /// Runs the action, retrying only transient PostgreSQL failures (connection refused, server starting up)
    /// with a fixed delay. Non-transient failures (bad credentials, SQL errors) and the final failed attempt
    /// are rethrown unchanged so startup still fails clearly.
    /// </summary>
    /// <param name="action">Database action to run, receiving the cancellation token.</param>
    /// <param name="logger">Logger used to report each retried attempt.</param>
    /// <param name="cancellationToken">Token that stops waiting and retrying.</param>
    /// <param name="maxAttempts">Total attempts including the first; must be at least 1.</param>
    /// <param name="delay">Wait between attempts; defaults to <see cref="DefaultDelay"/>.</param>
    /// <returns>A task that completes when the action succeeds.</returns>
    public static async Task RunAsync(
        Func<CancellationToken, Task> action,
        ILogger logger,
        CancellationToken cancellationToken = default,
        int maxAttempts = DefaultMaxAttempts,
        TimeSpan? delay = null)
    {
        ArgumentNullException.ThrowIfNull(action);
        ArgumentNullException.ThrowIfNull(logger);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxAttempts, 1);

        var wait = delay ?? DefaultDelay;

        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await action(cancellationToken);
                return;
            }
            catch (NpgsqlException exception) when (exception.IsTransient && attempt < maxAttempts)
            {
                logger.LogWarning(
                    exception,
                    "PostgreSQL is not ready (attempt {Attempt}/{MaxAttempts}); retrying in {Delay}. " +
                    "Start it with 'docker compose up -d --wait'.",
                    attempt,
                    maxAttempts,
                    wait);

                await Task.Delay(wait, cancellationToken);
            }
        }
    }
}
