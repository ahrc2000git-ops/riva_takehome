// File: UserService.cs
// Orchestrates active-user retrieval, logs failures, and maps domain users to the minimal public response contract.

using RivaBookingService.Models;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Repositories;

namespace RivaBookingService.Services;

public sealed class UserService : IUserService
{
    private readonly IUserRepository _userRepository;
    private readonly ILogger<UserService> _logger;

    /// <summary>
    /// Creates a user service backed by the scoped user persistence abstraction and structured logger.
    /// </summary>
    /// <param name="userRepository">Repository used to retrieve active users in name order.</param>
    /// <param name="logger">Structured logger for persistence error diagnostics.</param>
    public UserService(IUserRepository userRepository, ILogger<UserService> logger)
    {
        _userRepository = userRepository ?? throw new ArgumentNullException(nameof(userRepository));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>
    /// Retrieves all active users and maps every row without exposing its domain active flag.
    /// </summary>
    /// <param name="cancellationToken">Token used to cancel asynchronous repository work.</param>
    /// <returns>An ordered read-only collection of public user responses.</returns>
    public async Task<IReadOnlyList<UserResponse>> GetUsersAsync(
        CancellationToken cancellationToken = default)
    {
        try
        {
            var users = await _userRepository.GetActiveUsersAsync(cancellationToken);
            return users.Select(ToResponse).ToArray();
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to retrieve active users.");
            throw;
        }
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
