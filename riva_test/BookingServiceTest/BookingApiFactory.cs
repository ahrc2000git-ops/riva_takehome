// File: BookingApiFactory.cs
// Reusable HTTP test host that replaces application persistence and time with the shared PostgreSQL fixture and one fake clock.

using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;

namespace BookingServiceTest;

/// <summary>
/// Hosts the real API in memory while retaining all normal application registrations other than the externally owned database and fake clock.
/// </summary>
public sealed class BookingApiFactory : WebApplicationFactory<Program>
{
    public static readonly DateTimeOffset InitialUtc = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
    private readonly PostgresFixture _postgres;

    /// <summary>
    /// Creates an API factory bound to the existing collection-owned PostgreSQL fixture.
    /// </summary>
    /// <param name="postgres">Initialized PostgreSQL fixture whose data source must be used by application services.</param>
    public BookingApiFactory(PostgresFixture postgres)
    {
        _postgres = postgres ?? throw new ArgumentNullException(nameof(postgres));
        FakeTime = new FakeTimeProvider(InitialUtc);
    }

    /// <summary>
    /// Gets the single mutable fake clock observed by every client and application service created by this factory.
    /// </summary>
    public FakeTimeProvider FakeTime { get; }

    /// <summary>
    /// Replaces only the database and time registrations before the application host starts, and enables Development Swagger.
    /// </summary>
    /// <param name="builder">Application web host builder supplied by WebApplicationFactory.</param>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<NpgsqlDataSource>();
            services.AddSingleton(_postgres.DataSource);

            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(FakeTime);
        });
    }
}
