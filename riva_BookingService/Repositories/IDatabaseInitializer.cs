// File: IDatabaseInitializer.cs
// Contract for idempotent PostgreSQL schema creation and deterministic seed initialization.

namespace RivaBookingService.Repositories;

public interface IDatabaseInitializer
{
    /// <summary>
    /// Creates required PostgreSQL extensions, tables, constraints, and deterministic seed rows idempotently.
    /// </summary>
    /// <param name="cancellationToken">Token used to cancel initialization.</param>
    /// <returns>A task representing the asynchronous initialization operation.</returns>
    Task InitializeAsync(CancellationToken cancellationToken = default);
}
