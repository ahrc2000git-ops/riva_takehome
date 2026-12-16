// File: BookingsController.cs
// Exposes thin HTTP endpoints for booking creation and unfiltered single-booking retrieval.

using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Exceptions;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Services;

namespace RivaBookingService.Controllers;

[ApiController]
[Route("v1/bookings")]
public sealed class BookingsController : ControllerBase
{
    private readonly IBookingService _bookingService;
    private readonly ILogger<BookingsController> _logger;

    /// <summary>
    /// Creates a bookings controller that delegates all validation and business rules to the booking service.
    /// </summary>
    /// <param name="bookingService">Scoped booking orchestration service.</param>
    /// <param name="logger">Structured logger for request-context diagnostics.</param>
    public BookingsController(IBookingService bookingService, ILogger<BookingsController> logger)
    {
        _bookingService = bookingService ?? throw new ArgumentNullException(nameof(bookingService));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>
    /// Creates a booking and returns 201 with an exact relative Location header and the complete persisted response.
    /// </summary>
    /// <param name="request">JSON room, user, and strictly UTC start/end values.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>A Created result whose Location dereferences to the new parent booking.</returns>
    [HttpPost]
    [ProducesResponseType(typeof(BookingResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict, "application/problem+json")]
    public async Task<ActionResult<BookingResponse>> CreateBookingAsync(
        [FromBody] CreateBookingRequest request,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var response = await _bookingService.CreateBookingAsync(request, cancellationToken);
            return Created($"/v1/bookings/{response.BookingId}", response);
        }
        catch (Exception ex) when (ex is BookingValidationException
            or EntityNotFoundException
            or BookingConflictException)
        {
            _logger.LogWarning(
                "POST /v1/bookings failed for room {RoomId}, user {UserId}: {Message}",
                request?.RoomId,
                request?.UserId,
                ex.Message);
            throw;
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Unexpected error handling POST /v1/bookings for room {RoomId}, user {UserId}.",
                request?.RoomId,
                request?.UserId);
            throw;
        }
    }

    /// <summary>
    /// Binds one route GUID and returns its complete booking without schedule or cancellation filtering.
    /// </summary>
    /// <param name="id">Parent booking identifier; malformed values are rejected by ApiController binding.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>The persisted booking response with independently derived parent and slot statuses.</returns>
    [HttpGet("{id}")]
    [ProducesResponseType(typeof(BookingResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<BookingResponse> GetBookingAsync(
        [FromRoute] Guid id,
        CancellationToken cancellationToken = default)
    {
        try
        {
            return await _bookingService.GetBookingAsync(id, cancellationToken);
        }
        catch (Exception ex) when (ex is BookingValidationException or EntityNotFoundException)
        {
            _logger.LogWarning("GET /v1/bookings/{BookingId} failed: {Message}", id, ex.Message);
            throw;
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error handling GET /v1/bookings/{BookingId}.", id);
            throw;
        }
    }
}
