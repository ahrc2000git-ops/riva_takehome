// File: BookingApiFixture.cs
// Composed collection fixture that owns and initializes one PostgreSQL fixture and one reusable API factory.

using Xunit;

namespace BookingServiceTest;

/// <summary>
/// Owns the shared real database and in-memory API host for the nonparallel PostgreSQL collection.
/// </summary>
public sealed class BookingApiFixture : IAsyncLifetime
{
    /// <summary>
    /// Creates the composed fixture without starting either the database or the application host.
    /// </summary>
    public BookingApiFixture()
    {
        Postgres = new PostgresFixture();
        Factory = new BookingApiFactory(Postgres);
    }

    /// <summary>
    /// Gets the collection-owned PostgreSQL fixture for direct repository setup and assertions.
    /// </summary>
    public PostgresFixture Postgres { get; }

    /// <summary>
    /// Gets the shared in-memory API factory used by HTTP integration tests.
    /// </summary>
    public BookingApiFactory Factory { get; }

    /// <summary>
    /// Initializes PostgreSQL before any collection test can create a client and start the application against it.
    /// </summary>
    /// <returns>A task representing asynchronous fixture setup.</returns>
    public Task InitializeAsync() => Postgres.InitializeAsync();

    /// <summary>
    /// Disposes the API host before the owned database, guaranteeing PostgreSQL cleanup even if host disposal fails.
    /// </summary>
    /// <returns>A task representing asynchronous fixture teardown.</returns>
    public async Task DisposeAsync()
    {
        try
        {
            Factory.Dispose();
        }
        finally
        {
            await Postgres.DisposeAsync();
        }
    }
}
