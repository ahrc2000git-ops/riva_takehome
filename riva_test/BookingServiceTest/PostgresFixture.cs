using Dapper;
using Npgsql;
using RivaBookingService.Repositories;
using Testcontainers.PostgreSql;
using Xunit;

namespace BookingServiceTest;

/// <summary>
/// Owns the real PostgreSQL instance used by every test in the collection. An
/// override database is isolated to one uniquely named, fixture-owned schema.
/// </summary>
public sealed class PostgresFixture : IAsyncLifetime
{
    private PostgreSqlContainer? _container;
    private NpgsqlDataSource? _dataSource;
    private string? _ownedSchema;

    public NpgsqlDataSource DataSource => _dataSource
        ?? throw new InvalidOperationException("The PostgreSQL fixture has not been initialized.");

    public async Task InitializeAsync()
    {
        try
        {
            var overrideConnectionString = Environment.GetEnvironmentVariable("TEST_DB_CONNECTION_STRING");
            string baseConnectionString;

            if (string.IsNullOrWhiteSpace(overrideConnectionString))
            {
                _container = new PostgreSqlBuilder("postgres:16-alpine")
                    .WithDatabase("riva_booking")
                    .WithUsername("riva")
                    .WithPassword("riva")
                    .Build();

                await _container.StartAsync();
                baseConnectionString = _container.GetConnectionString();
            }
            else
            {
                baseConnectionString = overrideConnectionString;
                _ownedSchema = $"riva_test_{Guid.NewGuid():N}";

                await using var setupDataSource = NpgsqlDataSource.Create(baseConnectionString);
                await using var setupConnection = await setupDataSource.OpenConnectionAsync();
                await setupConnection.ExecuteAsync(
                    $"CREATE SCHEMA {QuoteIdentifier(_ownedSchema)};");
            }

            var connectionStringBuilder = new NpgsqlConnectionStringBuilder(baseConnectionString);
            if (_ownedSchema is not null)
            {
                // Unqualified application SQL resolves in the owned schema while a
                // pre-existing btree_gist extension remains resolvable in public.
                connectionStringBuilder.SearchPath = $"{_ownedSchema},public";
            }

            _dataSource = NpgsqlDataSource.Create(connectionStringBuilder.ConnectionString);
            var initializer = new DatabaseInitializer(_dataSource);
            await initializer.InitializeAsync();
        }
        catch (Exception initializationException)
        {
            try
            {
                await DisposeAsync();
            }
            catch (Exception cleanupException)
            {
                throw new AggregateException(
                    "PostgreSQL fixture initialization failed, and fixture cleanup also failed.",
                    initializationException,
                    cleanupException);
            }

            throw new InvalidOperationException(
                "PostgreSQL fixture initialization failed. Docker/Testcontainers or the " +
                "TEST_DB_CONNECTION_STRING override must provide a usable PostgreSQL 16 database.",
                initializationException);
        }
    }

    public async Task DisposeAsync()
    {
        var cleanupFailures = new List<Exception>();

        if (_dataSource is not null)
        {
            try
            {
                if (_ownedSchema is not null)
                {
                    await using var connection = await _dataSource.OpenConnectionAsync();
                    await connection.ExecuteAsync(
                        $"DROP SCHEMA IF EXISTS {QuoteIdentifier(_ownedSchema)} CASCADE;");
                }
            }
            catch (Exception exception)
            {
                cleanupFailures.Add(new InvalidOperationException(
                    $"Failed to drop fixture-owned schema '{_ownedSchema}'.", exception));
            }

            try
            {
                await _dataSource.DisposeAsync();
                _dataSource = null;
            }
            catch (Exception exception)
            {
                cleanupFailures.Add(exception);
            }
        }

        if (_container is not null)
        {
            try
            {
                await _container.DisposeAsync();
                _container = null;
            }
            catch (Exception exception)
            {
                cleanupFailures.Add(exception);
            }
        }

        if (cleanupFailures.Count > 0)
        {
            throw new AggregateException("PostgreSQL fixture cleanup failed.", cleanupFailures);
        }
    }

    private static string QuoteIdentifier(string identifier) =>
        $"\"{identifier.Replace("\"", "\"\"")}\"";
}

[CollectionDefinition(PostgresCollection.Name, DisableParallelization = true)]
public sealed class PostgresCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "PostgreSQL integration";
}
