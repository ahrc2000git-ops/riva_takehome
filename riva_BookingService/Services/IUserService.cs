// File: IUserService.cs
// Declares active-user retrieval and public response mapping for the users endpoint.

using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Services;

public interface IUserService
{
    /// <summary>
    /// Retrieves all active users in repository-defined name order and maps them to public responses.
    /// </summary>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>An ordered read-only collection containing only user identifiers and names.</returns>
    Task<IReadOnlyList<UserResponse>> GetUsersAsync(CancellationToken cancellationToken = default);
}
