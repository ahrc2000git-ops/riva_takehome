// File: DatabaseStartupRetryTests.cs
// Unit tests verifying startup retries only transient PostgreSQL failures and fails clearly otherwise.

using System.Net.Sockets;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using RivaBookingService.Infrastructure;
using Xunit;

namespace BookingServiceTest;

public sealed class DatabaseStartupRetryTests
{
    /// <summary>
    /// Creates an exception Npgsql classifies as transient (socket-level connection failure).
    /// </summary>
    /// <returns>A transient NpgsqlException.</returns>
    private static NpgsqlException TransientFailure() =>
        new("Connection refused", new SocketException((int)SocketError.ConnectionRefused));

    /// <summary>
    /// Verifies transient failures are retried until the action succeeds.
    /// </summary>
    /// <returns>A task representing the asynchronous test execution.</returns>
    [Fact]
    public async Task RunAsync_retries_transient_failures_until_success()
    {
        var calls = 0;

        await DatabaseStartupRetry.RunAsync(
            _ =>
            {
                calls++;
                return calls < 3 ? Task.FromException(TransientFailure()) : Task.CompletedTask;
            },
            NullLogger.Instance,
            maxAttempts: 5,
            delay: TimeSpan.Zero);

        Assert.Equal(3, calls);
    }

    /// <summary>
    /// Verifies a non-transient PostgreSQL failure is rethrown on the first attempt without retrying.
    /// </summary>
    /// <returns>A task representing the asynchronous test execution.</returns>
    [Fact]
    public async Task RunAsync_does_not_retry_non_transient_failures()
    {
        var calls = 0;
        var failure = new NpgsqlException("password authentication failed");

        var thrown = await Assert.ThrowsAsync<NpgsqlException>(() => DatabaseStartupRetry.RunAsync(
            _ =>
            {
                calls++;
                return Task.FromException(failure);
            },
            NullLogger.Instance,
            maxAttempts: 5,
            delay: TimeSpan.Zero));

        Assert.Same(failure, thrown);
        Assert.Equal(1, calls);
    }

    /// <summary>
    /// Verifies the last transient failure is rethrown once all attempts are used.
    /// </summary>
    /// <returns>A task representing the asynchronous test execution.</returns>
    [Fact]
    public async Task RunAsync_rethrows_after_max_attempts_are_exhausted()
    {
        var calls = 0;

        var thrown = await Assert.ThrowsAsync<NpgsqlException>(() => DatabaseStartupRetry.RunAsync(
            _ =>
            {
                calls++;
                return Task.FromException(TransientFailure());
            },
            NullLogger.Instance,
            maxAttempts: 4,
            delay: TimeSpan.Zero));

        Assert.True(thrown.IsTransient);
        Assert.Equal(4, calls);
    }

    /// <summary>
    /// Verifies cancellation during the retry delay stops startup instead of waiting out every attempt.
    /// </summary>
    /// <returns>A task representing the asynchronous test execution.</returns>
    [Fact]
    public async Task RunAsync_stops_retrying_when_cancelled()
    {
        using var cancellation = new CancellationTokenSource();
        var calls = 0;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => DatabaseStartupRetry.RunAsync(
            _ =>
            {
                calls++;
                cancellation.Cancel();
                return Task.FromException(TransientFailure());
            },
            NullLogger.Instance,
            cancellation.Token,
            maxAttempts: 5,
            delay: TimeSpan.FromMinutes(1)));

        Assert.Equal(1, calls);
    }
}
