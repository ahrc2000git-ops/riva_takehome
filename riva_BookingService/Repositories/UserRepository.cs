// File: UserRepository.cs
// Executes explicit parameterized PostgreSQL queries for active-user lists and reusable user lookups.

using Dapper;
using Npgsql;
using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

public sealed class UserRepository : IUserRepository
{
    private const string SelectActiveUserColumns = """
        SELECT
            user_id AS "UserId",
            name AS "Name",
            active AS "Active"
        FROM users
        """;

    private readonly NpgsqlDataSource _dataSource;

    /// <summary>
    /// Creates a user repository using the application's shared PostgreSQL data source.
    /// </summary>
    /// <param name="dataSource">Singleton data source used to open scoped-query connections.</param>
    public UserRepository(NpgsqlDataSource dataSource)
    {
        _dataSource = dataSource ?? throw new ArgumentNullException(nameof(dataSource));
    }

    /// <summary>
    /// Retrieves only active users, explicitly ordered by their database name column.
    /// </summary>
    /// <param name="cancellationToken">Token used to cancel the database operation.</param>
    /// <returns>An ordered read-only collection of active domain users.</returns>
    public async Task<IReadOnlyList<User>> GetActiveUsersAsync(
        CancellationToken cancellationToken = default)
    {
        const string sql = $"""
            {SelectActiveUserColumns}
            WHERE active = TRUE
            ORDER BY name ASC;
            """;

        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        var users = await connection.QueryAsync<User>(new CommandDefinition(
            sql,
            cancellationToken: cancellationToken));

        return users.ToArray();
    }

    /// <summary>
    /// Retrieves one user only when its row exists and is active.
    /// </summary>
    /// <param name="userId">User identifier to locate.</param>
    /// <param name="cancellationToken">Token used to cancel the database operation.</param>
    /// <returns>The active domain user, or null for a missing/inactive row; database failures propagate.</returns>
    public async Task<User?> GetActiveUserAsync(
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        const string sql = $"""
            {SelectActiveUserColumns}
            WHERE user_id = @UserId
              AND active = TRUE;
            """;

        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<User>(new CommandDefinition(
            sql,
            new { UserId = userId },
            cancellationToken: cancellationToken));
    }
}
