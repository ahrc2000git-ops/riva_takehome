// File: InactiveUserTestScope.cs
// Reusable async-disposable test helper that commits a temporary inactive user row and deletes it on disposal.

using Dapper;
using Npgsql;

namespace BookingServiceTest;

internal sealed class InactiveUserTestScope : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;

    /// <summary>
    /// Creates a cleanup scope bound to an already-inserted temporary inactive user row.
    /// </summary>
    /// <param name="dataSource">PostgreSQL data source used for cleanup deletion.</param>
    /// <param name="userId">Unique identifier of the inserted inactive user row.</param>
    private InactiveUserTestScope(NpgsqlDataSource dataSource, Guid userId)
    {
        _dataSource = dataSource;
        UserId = userId;
    }

    public Guid UserId { get; }

    /// <summary>
    /// Inserts and commits a temporary non-seed inactive user row and returns a scope that deletes it when disposed.
    /// </summary>
    /// <param name="dataSource">PostgreSQL data source targeting the test database.</param>
    /// <param name="name">Display name for the temporary inactive user.</param>
    /// <returns>An async-disposable scope exposing the inserted UserId.</returns>
    public static async Task<InactiveUserTestScope> CreateAsync(NpgsqlDataSource dataSource, string name)
    {
        var userId = Guid.NewGuid();
        await using var connection = await dataSource.OpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO users (user_id, name, active)
            VALUES (@UserId, @Name, FALSE);
            """,
            new { UserId = userId, Name = name });

        return new InactiveUserTestScope(dataSource, userId);
    }

    /// <summary>
    /// Deletes the temporary inactive user row so shared seed assertions remain unaffected.
    /// </summary>
    /// <returns>A value task representing the asynchronous cleanup deletion.</returns>
    public async ValueTask DisposeAsync()
    {
        await using var connection = await _dataSource.OpenConnectionAsync();
        await connection.ExecuteAsync(
            "DELETE FROM users WHERE user_id = @UserId;",
            new { UserId });
    }
}
