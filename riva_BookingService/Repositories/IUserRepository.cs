// File: IUserRepository.cs
// Declares active-user listing and reusable active-user lookup operations backed by PostgreSQL.

using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

public interface IUserRepository
{
    /// <summary>
    /// Retrieves every active user in ascending name order.
    /// </summary>
    /// <param name="cancellationToken">Token used to cancel the database operation.</param>
    /// <returns>An ordered read-only collection of active domain users.</returns>
    Task<IReadOnlyList<User>> GetActiveUsersAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Retrieves an active user, treating unknown and inactive identifiers as normal misses.
    /// </summary>
    /// <param name="userId">User identifier to locate.</param>
    /// <param name="cancellationToken">Token used to cancel the database operation.</param>
    /// <returns>The active domain user, or null when the identifier is unknown or inactive.</returns>
    Task<User?> GetActiveUserAsync(Guid userId, CancellationToken cancellationToken = default);
}
