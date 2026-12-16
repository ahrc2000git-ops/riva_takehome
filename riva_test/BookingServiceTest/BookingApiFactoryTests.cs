// File: BookingApiFactoryTests.cs
// Verifies reusable HTTP-host wiring to the fixture data source and one stable, explicitly controlled fake clock.

using Dapper;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class BookingApiFactoryTests
{
    private readonly BookingApiFixture _fixture;

    /// <summary>
    /// Creates factory-wiring tests using the same collection fixture consumed by endpoint tests.
    /// </summary>
    /// <param name="fixture">Collection-owned API and PostgreSQL fixture.</param>
    public BookingApiFactoryTests(BookingApiFixture fixture)
    {
        _fixture = fixture;
    }

    /// <summary>
    /// Proves application services receive the exact fixture data source and fake-clock object, and creating clients never resets or advances time.
    /// </summary>
    [Fact]
    public void Factory_uses_fixture_database_and_same_fake_clock_across_clients()
    {
        // This test deliberately advances its clock, so it uses an unshared factory and cannot
        // leak a later time into other collection tests or require an invalid backward reset.
        using var factory = new BookingApiFactory(_fixture.Postgres);
        Assert.Equal(BookingApiFactory.InitialUtc, factory.FakeTime.GetUtcNow());

        using var firstClient = factory.CreateClient();
        var applicationDataSource = factory.Services.GetRequiredService<NpgsqlDataSource>();
        var applicationTime = factory.Services.GetRequiredService<TimeProvider>();

        Assert.Same(_fixture.Postgres.DataSource, applicationDataSource);
        Assert.Same(factory.FakeTime, applicationTime);
        Assert.Equal(BookingApiFactory.InitialUtc, applicationTime.GetUtcNow());

        var advancedUtc = BookingApiFactory.InitialUtc.AddHours(3);
        factory.FakeTime.SetUtcNow(advancedUtc);
        using var secondClient = factory.CreateClient();

        Assert.Equal(advancedUtc, factory.FakeTime.GetUtcNow());
        Assert.Equal(advancedUtc, factory.Services.GetRequiredService<TimeProvider>().GetUtcNow());
        Assert.Same(factory.FakeTime, factory.Services.GetRequiredService<TimeProvider>());
    }

    /// <summary>
    /// Proves disposing a BookingApiFactory never disposes the collection-owned PostgresFixture data source.
    /// </summary>
    /// <returns>A task representing the asynchronous non-disposal test.</returns>
    [Fact]
    public async Task Disposing_factory_does_not_dispose_shared_postgres_data_source()
    {
        using (var factory = new BookingApiFactory(_fixture.Postgres))
        using (var client = factory.CreateClient())
        {
            Assert.NotNull(client);
        }

        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var probe = await connection.ExecuteScalarAsync<int>("SELECT 1;");
        Assert.Equal(1, probe);
    }
}
