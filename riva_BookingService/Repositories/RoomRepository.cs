// File: RoomRepository.cs
// Executes explicit parameterized PostgreSQL queries for room pages and room-existence checks.

using Dapper;
using Npgsql;
using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

public sealed class RoomRepository : IRoomRepository
{
    private readonly NpgsqlDataSource _dataSource;

    /// <summary>
    /// Creates a room repository using the application's shared PostgreSQL data source.
    /// </summary>
    /// <param name="dataSource">Singleton data source used to open scoped-query connections.</param>
    public RoomRepository(NpgsqlDataSource dataSource)
    {
        _dataSource = dataSource ?? throw new ArgumentNullException(nameof(dataSource));
    }

    /// <summary>
    /// Counts all rooms and retrieves only the requested name-ordered slice using SQL LIMIT and OFFSET.
    /// </summary>
    /// <param name="limit">Maximum number of room rows to retrieve.</param>
    /// <param name="offset">Zero-based number of ordered room rows to skip.</param>
    /// <param name="cancellationToken">Token used to cancel both database operations.</param>
    /// <returns>A domain room page and the real COUNT(*) result.</returns>
    public async Task<RoomPage> GetRoomsPageAsync(
        int limit,
        long offset,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);

        const string countSql = "SELECT COUNT(*) FROM rooms;";
        var totalCount = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            countSql,
            cancellationToken: cancellationToken));

        const string pageSql = """
            SELECT
                room_id AS "RoomId",
                room_name AS "RoomName"
            FROM rooms
            ORDER BY room_name ASC
            LIMIT @Limit
            OFFSET @Offset;
            """;

        var rooms = await connection.QueryAsync<Room>(new CommandDefinition(
            pageSql,
            new { Limit = limit, Offset = offset },
            cancellationToken: cancellationToken));

        return new RoomPage
        {
            Items = rooms.ToArray(),
            TotalCount = totalCount
        };
    }

    /// <summary>
    /// Runs a parameterized existence query for one room identifier.
    /// </summary>
    /// <param name="roomId">Room identifier to locate.</param>
    /// <param name="cancellationToken">Token used to cancel the database operation.</param>
    /// <returns>True when the room exists, false when it does not; database failures propagate.</returns>
    public async Task<bool> RoomExistsAsync(
        Guid roomId,
        CancellationToken cancellationToken = default)
    {
        const string sql = """
            SELECT EXISTS (
                SELECT 1
                FROM rooms
                WHERE room_id = @RoomId
            );
            """;

        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<bool>(new CommandDefinition(
            sql,
            new { RoomId = roomId },
            cancellationToken: cancellationToken));
    }
}
