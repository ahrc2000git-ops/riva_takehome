// File: RoomsController.cs
// Exposes the thin HTTP binding, logging, and delegation layer for paginated room lookup requests.

using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Exceptions;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Services;

namespace RivaBookingService.Controllers;

[ApiController]
[Route("v1/rooms")]
public sealed class RoomsController : ControllerBase
{
    private readonly IRoomService _roomService;
    private readonly ILogger<RoomsController> _logger;

    /// <summary>
    /// Creates a rooms controller that delegates pagination and business rules to its service.
    /// </summary>
    /// <param name="roomService">Scoped service responsible for room-page retrieval and validation.</param>
    /// <param name="logger">Structured logger for request-level error and warning diagnostics.</param>
    public RoomsController(IRoomService roomService, ILogger<RoomsController> logger)
    {
        _roomService = roomService ?? throw new ArgumentNullException(nameof(roomService));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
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
