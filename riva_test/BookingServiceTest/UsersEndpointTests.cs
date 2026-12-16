// File: UsersEndpointTests.cs
// HTTP integration tests for the exact active-user array, deterministic ordering, and committed inactive-user exclusion.

using System.Net;
using System.Text.Json;
using RivaBookingService.Repositories;
using Xunit;
using static BookingServiceTest.ApiResponseAssertions;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class UsersEndpointTests : IDisposable
{
    private readonly BookingApiFixture _fixture;
    private readonly HttpClient _client;

    /// <summary>
    /// Creates a users test class using the shared API and direct database fixture for isolated inactive-user setup.
    /// </summary>
    /// <param name="fixture">Collection-owned API and PostgreSQL fixture.</param>
    public UsersEndpointTests(BookingApiFixture fixture)
    {
        _fixture = fixture;
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Verifies the exact 15 active users in name order, their deterministic GUID suffixes, and only userId/name JSON properties.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Fact]
    public async Task Users_returns_exact_ordered_active_seed_contract()
    {
        using var response = await _client.GetAsync("/v1/users");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        using var json = await ReadJsonAsync(response);
        AssertExpectedUsers(json.RootElement);
    }

    /// <summary>
    /// Verifies a committed, alphabetically early inactive user is neither returned nor reactivated by idempotent seed initialization.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP test with guaranteed database cleanup.</returns>
    [Fact]
    public async Task Committed_inactive_user_is_excluded_without_changing_active_count()
    {
        await using var inactiveUser = await InactiveUserTestScope.CreateAsync(
            _fixture.Postgres.DataSource,
            "Aardvark Inactive Test User");

        // Re-running startup seeding must not change the explicitly inactive non-seed row.
        await new DatabaseInitializer(_fixture.Postgres.DataSource).InitializeAsync();

        using var response = await _client.GetAsync("/v1/users");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = await ReadJsonAsync(response);

        AssertExpectedUsers(json.RootElement);
        Assert.DoesNotContain(
            json.RootElement.EnumerateArray(),
            user => user.GetProperty("userId").GetGuid() == inactiveUser.UserId);
    }

    /// <summary>
    /// Disposes this test class's client without disposing the shared API factory.
    /// </summary>
    public void Dispose() => _client.Dispose();

    /// <summary>
    /// Asserts that the root is exactly the expected top-level active-user array with no exposed active property.
    /// </summary>
    /// <param name="root">Parsed GET /v1/users response body.</param>
    private static void AssertExpectedUsers(JsonElement root)
    {
        Assert.Equal(JsonValueKind.Array, root.ValueKind);
        Assert.Equal(SeedTestData.UsersById.Length, root.GetArrayLength());

        for (var index = 0; index < SeedTestData.UsersById.Length; index++)
        {
            var user = root[index];
            AssertExactProperties(user, "userId", "name");
            Assert.Equal(SeedTestData.UsersById[index].UserId, user.GetProperty("userId").GetGuid());
            Assert.Equal(SeedTestData.UsersById[index].Name, user.GetProperty("name").GetString());
        }
    }
}
