// File: UserService.cs
// Orchestrates active-user retrieval and maps domain users to the minimal public response contract.

using RivaBookingService.Models;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Repositories;

namespace RivaBookingService.Services;

public sealed class UserService : IUserService
{
    private readonly IUserRepository _userRepository;

    /// <summary>
    /// Creates a user service backed by the scoped user persistence abstraction.
    /// </summary>
    /// <param name="userRepository">Repository used to retrieve active users in name order.</param>
    public UserService(IUserRepository userRepository)
    {
        _userRepository = userRepository ?? throw new ArgumentNullException(nameof(userRepository));
    }

    /// <summary>
    /// Retrieves all active users and maps every row without exposing its domain active flag.
    /// </summary>
    /// <param name="cancellationToken">Token used to cancel asynchronous repository work.</param>
    /// <returns>An ordered read-only collection of public user responses.</returns>
    public async Task<IReadOnlyList<UserResponse>> GetUsersAsync(
        CancellationToken cancellationToken = default)
    {
        var users = await _userRepository.GetActiveUsersAsync(cancellationToken);
        return users.Select(ToResponse).ToArray();
    }

    /// <summary>
    /// Maps one active domain user to its two-field public API representation.
    /// </summary>
    /// <param name="user">Active domain user returned by the repository.</param>
    /// <returns>A response containing only the user identifier and display name.</returns>
    private static UserResponse ToResponse(User user) => new()
    {
        UserId = user.UserId,
        Name = user.Name
    };
}
