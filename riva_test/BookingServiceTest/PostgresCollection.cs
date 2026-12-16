// File: PostgresCollection.cs
// xUnit collection definition sharing one composed PostgreSQL/API fixture with parallelization disabled.

using Xunit;

namespace BookingServiceTest;

[CollectionDefinition(PostgresCollection.Name, DisableParallelization = true)]
public sealed class PostgresCollection : ICollectionFixture<BookingApiFixture>
{
    public const string Name = "PostgreSQL integration";
}
