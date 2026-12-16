// File: UsersController.cs
// Exposes the thin HTTP logging and delegation layer for the unpaginated active-user lookup endpoint.

using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Services;

namespace RivaBookingService.Controllers;

[ApiController]
[Route("v1/users")]
public sealed class UsersController : ControllerBase
{
    private readonly IUserService _userService;
    private readonly ILogger<UsersController> _logger;

    /// <summary>
    /// Creates a users controller that delegates active-user retrieval to its service.
    /// </summary>
    /// <param name="userService">Scoped service responsible for active-user retrieval and mapping.</param>
    /// <param name="logger">Structured logger for request-level error diagnostics.</param>
    public UsersController(IUserService userService, ILogger<UsersController> logger)
    {
        _userService = userService ?? throw new ArgumentNullException(nameof(userService));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>
    /// Returns the service-produced, name-ordered array containing every and only active user.
    /// </summary>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>An unpaginated read-only collection of public active-user responses.</returns>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<UserResponse>), StatusCodes.Status200OK)]
    public async Task<IReadOnlyList<UserResponse>> GetUsersAsync(
        CancellationToken cancellationToken = default)
    {
        try
        {
            return await _userService.GetUsersAsync(cancellationToken);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error handling GET /v1/users.");
            throw;
        }
    }
}
