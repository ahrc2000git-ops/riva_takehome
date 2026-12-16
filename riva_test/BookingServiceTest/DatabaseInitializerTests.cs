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
