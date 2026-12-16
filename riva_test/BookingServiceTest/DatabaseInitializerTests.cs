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
    private static readonly RoomSnapshot[] ExpectedRooms =
    [
        new(Guid.Parse("10000000-0000-0000-0000-000000000001"), "Iron Man"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000002"), "Batman"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000003"), "Superman"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000004"), "Wonder Woman"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000005"), "Spider-Man")
    ];

    private static readonly UserSnapshot[] ExpectedUsers =
    [
        new(Guid.Parse("20000000-0000-0000-0000-000000000001"), "Alice", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000002"), "Bob", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000003"), "Carol", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000004"), "David", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000005"), "Emma", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000006"), "Frank", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000007"), "Grace", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000008"), "Henry", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000009"), "Ivy", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000010"), "Jack", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000011"), "Karen", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000012"), "Liam", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000013"), "Maya", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000014"), "Noah", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000015"), "Olivia", true)
    ];

    private readonly PostgresFixture _fixture;

    /// <summary>
    /// Creates the initializer test class bound to the shared PostgreSQL fixture.
    /// </summary>
    /// <param name="fixture">Shared PostgreSQL test fixture.</param>
    public DatabaseInitializerTests(PostgresFixture fixture)
    {
        _fixture = fixture;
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
        Assert.Equal(ExpectedRooms, first.Rooms);
        Assert.Equal(15, first.Users.Length);
        Assert.Equal(ExpectedUsers, first.Users);
        Assert.Equal(15, first.Users.Count(user => user.Active));
        Assert.All(first.Users, user => Assert.True(user.Active));

        Assert.Equal(first.Rooms, second.Rooms);
        Assert.Equal(first.Users, second.Users);
        Assert.Equal(ExpectedRooms, second.Rooms);
        Assert.Equal(ExpectedUsers, second.Users);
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
