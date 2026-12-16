// File: ReferenceRepositoryTests.cs
// Direct real-PostgreSQL tests for reusable room-existence and active-user repository lookup helpers.

using RivaBookingService.Repositories;
using Xunit;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class ReferenceRepositoryTests
{
    private readonly BookingApiFixture _fixture;

    /// <summary>
    /// Creates repository tests bound to the collection's real PostgreSQL data source.
    /// </summary>
    /// <param name="fixture">Collection-owned API and PostgreSQL fixture.</param>
    public ReferenceRepositoryTests(BookingApiFixture fixture)
    {
        _fixture = fixture;
    }

    /// <summary>
    /// Verifies RoomExistsAsync distinguishes a seeded room from an unknown GUID through its locked Task-of-bool signature.
    /// </summary>
    /// <returns>A task representing the asynchronous repository test.</returns>
    [Fact]
    public async Task RoomExistsAsync_returns_true_for_existing_and_false_for_unknown_room()
    {
        IRoomRepository repository = new RoomRepository(_fixture.Postgres.DataSource);

        var exists = await repository.RoomExistsAsync(SeedTestData.BatmanId, CancellationToken.None);
        var missing = await repository.RoomExistsAsync(Guid.NewGuid(), CancellationToken.None);
        var empty = await repository.RoomExistsAsync(Guid.Empty, CancellationToken.None);

        Assert.True(exists);
        Assert.False(missing);
        Assert.False(empty);
    }

    /// <summary>
    /// Verifies GetActiveUserAsync returns the active domain user and null for both missing and committed inactive rows.
    /// </summary>
    /// <returns>A task representing the asynchronous repository test with guaranteed inactive-row cleanup.</returns>
    [Fact]
    public async Task GetActiveUserAsync_returns_active_user_and_null_for_missing_or_inactive_user()
    {
        await using var inactiveUser = await InactiveUserTestScope.CreateAsync(
            _fixture.Postgres.DataSource,
            "Repository Inactive Test User");

        IUserRepository repository = new UserRepository(_fixture.Postgres.DataSource);

        var active = await repository.GetActiveUserAsync(SeedTestData.AliceId, CancellationToken.None);
        var missing = await repository.GetActiveUserAsync(Guid.NewGuid(), CancellationToken.None);
        var inactive = await repository.GetActiveUserAsync(inactiveUser.UserId, CancellationToken.None);

        Assert.NotNull(active);
        Assert.Equal(SeedTestData.AliceId, active.UserId);
        Assert.Equal("Alice", active.Name);
        Assert.True(active.Active);
        Assert.Null(missing);
        Assert.Null(inactive);
    }
}
