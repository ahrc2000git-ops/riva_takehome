// File: DatabaseInitializerTests.cs
// Integration tests verifying idempotent startup schema creation and deterministic room/user seeding.

using BookingServiceTest.Snapshots;
using Dapper;
using RivaBookingService.Repositories;
using Xunit;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class DatabaseInitializerTests
{
    private readonly PostgresFixture _fixture;

    /// <summary>
    /// Creates the initializer test class bound to the shared PostgreSQL fixture.
    /// </summary>
    /// <param name="fixture">Composed collection fixture owning the shared PostgreSQL database and API host.</param>
    public DatabaseInitializerTests(BookingApiFixture fixture)
    {
        _fixture = fixture.Postgres;
    }

    /// <summary>
    /// Verifies calling DatabaseInitializer.InitializeAsync twice is non-destructive and preserves exact seed rows.
    /// </summary>
    /// <returns>A task representing the asynchronous test execution.</returns>
    [Fact]
    public async Task InitializeAsync_twice_is_non_destructive_and_preserves_exact_seed_data()
    {
        var initializer = new DatabaseInitializer(_fixture.DataSource);

        await initializer.InitializeAsync();
        var first = await SnapshotSeedDataAsync();

        await initializer.InitializeAsync();
        var second = await SnapshotSeedDataAsync();

        Assert.Equal(5, first.Rooms.Length);
        Assert.Equal(SeedTestData.RoomsById, first.Rooms);
        Assert.Equal(15, first.Users.Length);
        Assert.Equal(SeedTestData.UsersById, first.Users);
        Assert.Equal(15, first.Users.Count(user => user.Active));
        Assert.All(first.Users, user => Assert.True(user.Active));

        Assert.Equal(first.Rooms, second.Rooms);
        Assert.Equal(first.Users, second.Users);
        Assert.Equal(SeedTestData.RoomsById, second.Rooms);
        Assert.Equal(SeedTestData.UsersById, second.Users);
    }

    /// <summary>
    /// Verifies every foreign key has an index whose leading column is the FK column, so FK joins and lookups never
    /// fall back to full table scans. Covers future FKs too: adding one without an index fails this test.
    /// </summary>
    /// <returns>A task representing the asynchronous test execution.</returns>
    [Fact]
    public async Task InitializeAsync_creates_a_supporting_index_for_every_foreign_key()
    {
        await new DatabaseInitializer(_fixture.DataSource).InitializeAsync();
        await using var connection = await _fixture.DataSource.OpenConnectionAsync();

        var foreignKeyCount = await connection.ExecuteScalarAsync<long>(
            """
            SELECT count(*)
            FROM pg_constraint
            WHERE contype = 'f'
              AND connamespace = to_regnamespace(current_schema());
            """);

        var unindexed = (await connection.QueryAsync<string>(
            """
            SELECT c.conrelid::regclass::text || '.' || a.attname
            FROM pg_constraint AS c
            INNER JOIN pg_attribute AS a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
            WHERE c.contype = 'f'
              AND c.connamespace = to_regnamespace(current_schema())
              AND NOT EXISTS (
                  SELECT 1
                  FROM pg_index AS i
                  WHERE i.indrelid = c.conrelid
                    AND i.indkey[0] = c.conkey[1])
            ORDER BY 1;
            """)).ToArray();

        Assert.Equal(4, foreignKeyCount);
        Assert.Empty(unindexed);
    }

    /// <summary>
    /// Queries ordered room and user rows from PostgreSQL to compare before and after repeated initialization.
    /// </summary>
    /// <returns>Snapshot containing all rooms and users currently stored in PostgreSQL.</returns>
    private async Task<SeedSnapshot> SnapshotSeedDataAsync()
    {
        await using var connection = await _fixture.DataSource.OpenConnectionAsync();

        var rooms = (await connection.QueryAsync<RoomSnapshot>(
            """
            SELECT room_id AS "RoomId", room_name AS "RoomName"
            FROM rooms
            ORDER BY room_id;
            """)).ToArray();

        var users = (await connection.QueryAsync<UserSnapshot>(
            """
            SELECT user_id AS "UserId", name AS "Name", active AS "Active"
            FROM users
            ORDER BY user_id;
            """)).ToArray();

        return new SeedSnapshot(rooms, users);
    }
}
