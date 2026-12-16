// File: PostgresCollection.cs
// xUnit collection definition sharing one PostgresFixture across PostgreSQL integration tests with parallelization disabled.

using Xunit;

namespace BookingServiceTest;

[CollectionDefinition(PostgresCollection.Name, DisableParallelization = true)]
public sealed class PostgresCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "PostgreSQL integration";
}
