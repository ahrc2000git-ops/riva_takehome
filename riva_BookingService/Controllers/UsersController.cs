// File: UsersController.cs
// Exposes thin HTTP endpoints for active-user lookup and user-scoped active bookings.
// Failures propagate to GlobalExceptionHandler, which logs them once and writes RFC 7807 ProblemDetails.

using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Services;

namespace RivaBookingService.Controllers;

[ApiController]
[Route("v1/users")]
public sealed class UsersController : ControllerBase
{
    private readonly IUserService _userService;
    private readonly IBookingService _bookingService;

    /// <summary>
    /// Creates a users controller that delegates active-user lookup and user-scoped booking retrieval to its services.
    /// </summary>
    /// <param name="userService">Scoped service responsible for active-user retrieval and mapping.</param>
    /// <param name="bookingService">Scoped service responsible for user-scoped active booking lists.</param>
    public UsersController(IUserService userService, IBookingService bookingService)
    {
        _userService = userService ?? throw new ArgumentNullException(nameof(userService));
        _bookingService = bookingService ?? throw new ArgumentNullException(nameof(bookingService));
    }

    /// <summary>
    /// Binds one raw route user ID and returns that active user's ascending bookings across all rooms.
    /// </summary>
    /// <param name="userId">Required user route GUID, retained as text for strict malformed/empty validation.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>An unpaginated ascending BookingResponse array for the existing active user.</returns>
    [HttpGet("{userId}/bookings")]
    [ProducesResponseType(typeof(IReadOnlyList<BookingResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IReadOnlyList<BookingResponse>> GetUserBookingsAsync(
        [FromRoute] string userId,
        CancellationToken cancellationToken = default) =>
        await _bookingService.GetActiveUserBookingsAsync(userId, cancellationToken);

    /// <summary>
    /// Returns the service-produced, name-ordered array containing every and only active user.
    /// </summary>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>An unpaginated read-only collection of public active-user responses.</returns>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<UserResponse>), StatusCodes.Status200OK)]
    public async Task<IReadOnlyList<UserResponse>> GetUsersAsync(
        CancellationToken cancellationToken = default) =>
        await _userService.GetUsersAsync(cancellationToken);
}
