// File: RoomsController.cs
// Exposes thin HTTP endpoints for paginated room lookup and room-scoped active bookings.

using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Exceptions;
using RivaBookingService.Infrastructure;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Services;

namespace RivaBookingService.Controllers;

[ApiController]
[Route("v1/rooms")]
public sealed class RoomsController : ControllerBase
{
    private readonly IRoomService _roomService;
    private readonly IBookingService _bookingService;
    private readonly ILogger<RoomsController> _logger;

    /// <summary>
    /// Creates a rooms controller that delegates room-page and room-scoped booking operations to its services.
    /// </summary>
    /// <param name="roomService">Scoped service responsible for room-page retrieval and validation.</param>
    /// <param name="bookingService">Scoped service responsible for room-scoped active booking lists.</param>
    /// <param name="logger">Structured logger for request-level error and warning diagnostics.</param>
    public RoomsController(
        IRoomService roomService,
        IBookingService bookingService,
        ILogger<RoomsController> logger)
    {
        _roomService = roomService ?? throw new ArgumentNullException(nameof(roomService));
        _bookingService = bookingService ?? throw new ArgumentNullException(nameof(bookingService));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>
    /// Binds a raw route room ID and optional occupied UTC date, then delegates room-scoped active booking retrieval.
    /// </summary>
    /// <param name="id">Required room route GUID, retained as text for consistent strict validation.</param>
    /// <param name="date">Optional exact YYYY-MM-DD occupied UTC date.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>An unpaginated ascending BookingResponse array for the existing room.</returns>
    [HttpGet("{id}/bookings")]
    [ProducesResponseType(typeof(IReadOnlyList<BookingResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IReadOnlyList<BookingResponse>> GetRoomBookingsAsync(
        [FromRoute] string id,
        [FromQuery] string? date = null,
        CancellationToken cancellationToken = default)
    {
        try
        {
            date = BookingListInputValidator.GetOptionalQueryValue(Request.Query, nameof(date));
            return await _bookingService.GetActiveRoomBookingsAsync(id, date, cancellationToken);
        }
        catch (Exception ex) when (ex is BookingValidationException or EntityNotFoundException)
        {
            _logger.LogWarning(
                "GET /v1/rooms/{RoomId}/bookings failed for date {Date}: {Message}",
                id,
                date,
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
                "Unexpected error handling GET /v1/rooms/{RoomId}/bookings for date {Date}.",
                id,
                date);
            throw;
        }
    }

    /// <summary>
    /// Binds optional one-based page and page-size query values and returns the service-produced room envelope.
    /// </summary>
    /// <param name="page">Requested page number, defaulting independently to 1.</param>
    /// <param name="pageSize">Requested page size, defaulting independently to 2.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>The requested paginated room response.</returns>
    [HttpGet]
    [ProducesResponseType(typeof(PagedResponse<RoomResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    public async Task<PagedResponse<RoomResponse>> GetRoomsAsync(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 2,
        CancellationToken cancellationToken = default)
    {
        try
        {
            return await _roomService.GetRoomsAsync(page, pageSize, cancellationToken);
        }
        catch (BookingValidationException ex)
        {
            _logger.LogWarning(
                "Invalid GET /v1/rooms request (page={Page}, pageSize={PageSize}): {Message}",
                page,
                pageSize,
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
                "Unexpected error handling GET /v1/rooms (page={Page}, pageSize={PageSize}).",
                page,
                pageSize);
            throw;
        }
    }
}
