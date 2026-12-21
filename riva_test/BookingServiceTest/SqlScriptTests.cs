// File: SqlScriptTests.cs
// Discovers and executes standalone PostgreSQL constraint verification scripts in SqlTests/ against real PostgreSQL.

using Dapper;
using Xunit;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class SqlScriptTests
{
    private static readonly string[] ExpectedScripts =
    [
        "01_gist_overlap_shapes.sql",
        "02_allowed_non_overlapping_slots.sql",
        "03_check_constraints.sql",
        "04_foreign_keys.sql",
        "05_cancel_rebook.sql",
        "06_booking_slot_parent_consistency.sql"
    ];

    private readonly PostgresFixture _fixture;

    /// <summary>
    /// Creates the SQL script verification runner bound to the shared PostgreSQL fixture.
    /// </summary>
    /// <param name="fixture">Composed collection fixture owning the shared PostgreSQL database and API host.</param>
    public SqlScriptTests(BookingApiFixture fixture)
    {
        _fixture = fixture.Postgres;
    }

    /// <summary>
    /// Verifies every expected standalone SQL script is copied to output and passes cleanly against PostgreSQL.
    /// </summary>
    /// <returns>A task representing the asynchronous test execution.</returns>
    [Fact]
    public async Task Every_expected_standalone_SQL_script_passes_against_real_PostgreSQL()
    {
        var scriptDirectory = Path.Combine(AppContext.BaseDirectory, "SqlTests");
        Assert.True(
            Directory.Exists(scriptDirectory),
            $"SQL script output directory was not found: {scriptDirectory}. Check the PreserveNewest copy rule.");

        var discoveredScripts = Directory
            .EnumerateFiles(scriptDirectory, "*.sql", SearchOption.AllDirectories)
            .OrderBy(path => path, StringComparer.Ordinal)
            .ToArray();

        var discoveredFileNames = discoveredScripts
            .Select(Path.GetFileName)
            .OrderBy(name => name, StringComparer.Ordinal)
            .ToArray();

        Assert.Equal(
            ExpectedScripts.OrderBy(name => name, StringComparer.Ordinal),
            discoveredFileNames);
        Assert.NotEmpty(discoveredScripts);

        foreach (var scriptPath in discoveredScripts)
        {
            var fileName = Path.GetFileName(scriptPath);

            try
            {
                // Pass the complete file to PostgreSQL. Semicolons inside PL/pgSQL
                // DO bodies must never be treated as script separators.
                var sql = await File.ReadAllTextAsync(scriptPath);
                await using var connection = await _fixture.DataSource.OpenConnectionAsync();
                await connection.ExecuteAsync(sql, commandTimeout: 120);
            }
            catch (Exception exception)
            {
                throw new InvalidOperationException(
                    $"Standalone SQL verification script '{fileName}' failed: {exception.Message}",
                    exception);
            }
        }
    }
}
