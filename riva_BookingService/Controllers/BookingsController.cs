// File: BookingsController.cs
// Exposes thin HTTP endpoints for booking creation, two-tier cancellation, active/past lists, and single-booking retrieval.
// Failures propagate to GlobalExceptionHandler, which logs them once and writes RFC 7807 ProblemDetails.

using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Infrastructure;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Services;

namespace RivaBookingService.Controllers;

[ApiController]
[Route("v1/bookings")]
public sealed class BookingsController : ControllerBase
{
    private readonly IBookingService _bookingService;

    /// <summary>
    /// Creates a bookings controller that delegates all validation and business rules to the booking service.
    /// </summary>
    /// <param name="bookingService">Scoped booking orchestration service.</param>
    public BookingsController(IBookingService bookingService)
    {
        _bookingService = bookingService ?? throw new ArgumentNullException(nameof(bookingService));
    }

    /// <summary>
    /// Binds raw optional date and room filters and returns the service-produced all-rooms active bookings.
    /// </summary>
    /// <param name="date">Optional occupied UTC date; raw binding preserves explicit empty values for strict validation.</param>
    /// <param name="roomId">Optional room GUID; raw binding preserves malformed and empty values for domain errors.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>An unpaginated ascending BookingResponse array.</returns>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<BookingResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IReadOnlyList<BookingResponse>> GetActiveBookingsAsync(
        [FromQuery] string? date = null,
        [FromQuery] string? roomId = null,
        CancellationToken cancellationToken = default)
    {
        date = BookingListInputValidator.GetOptionalQueryValue(Request.Query, nameof(date));
        roomId = BookingListInputValidator.GetOptionalQueryValue(Request.Query, nameof(roomId));
        return await _bookingService.GetActiveBookingsAsync(date, roomId, cancellationToken);
    }

    /// <summary>
    /// Binds all raw optional past filters and returns the service-produced descending historical slot list.
    /// </summary>
    /// <param name="roomId">Optional room GUID filter.</param>
    /// <param name="userId">Optional active-user GUID filter.</param>
    /// <param name="date">Optional occupied UTC date filter.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>An unpaginated descending BookingResponse array.</returns>
    [HttpGet("past")]
    [ProducesResponseType(typeof(IReadOnlyList<BookingResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IReadOnlyList<BookingResponse>> GetPastBookingsAsync(
        [FromQuery] string? roomId = null,
        [FromQuery] string? userId = null,
        [FromQuery] string? date = null,
        CancellationToken cancellationToken = default)
    {
        roomId = BookingListInputValidator.GetOptionalQueryValue(Request.Query, nameof(roomId));
        userId = BookingListInputValidator.GetOptionalQueryValue(Request.Query, nameof(userId));
        date = BookingListInputValidator.GetOptionalQueryValue(Request.Query, nameof(date));
        return await _bookingService.GetPastBookingsAsync(roomId, userId, date, cancellationToken);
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
        var response = await _bookingService.CreateBookingAsync(request, cancellationToken);
        return Created($"/v1/bookings/{response.BookingId}", response);
    }

    /// <summary>
    /// Binds one route GUID and returns its complete booking without active/past, date, or cancellation filtering.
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
        CancellationToken cancellationToken = default) =>
        await _bookingService.GetBookingAsync(id, cancellationToken);

    /// <summary>
    /// Delegates all-or-nothing soft cancellation of one upcoming parent and its active children, returning no response body.
    /// </summary>
    /// <param name="id">Parent booking identifier; malformed values are rejected by ApiController binding.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>204 No Content after the cancellation transaction commits.</returns>
    [HttpDelete("{id}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict, "application/problem+json")]
    public async Task<IActionResult> CancelBookingAsync(
        [FromRoute] Guid id,
        CancellationToken cancellationToken = default)
    {
        await _bookingService.CancelBookingAsync(id, cancellationToken);
        return NoContent();
    }

    /// <summary>
    /// Delegates single-day soft cancellation and last-active-slot parent rollup without requiring caller identity.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier; malformed values are rejected by ApiController binding.</param>
    /// <param name="slotId">Child booking-slot identifier; malformed values are rejected by ApiController binding.</param>
    /// <param name="cancellationToken">Request cancellation token propagated to the service.</param>
    /// <returns>204 No Content after the slot and any parent cancellation transaction commits.</returns>
    [HttpDelete("{bookingId}/slots/{slotId}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict, "application/problem+json")]
    public async Task<IActionResult> CancelBookingSlotAsync(
        [FromRoute] Guid bookingId,
        [FromRoute] Guid slotId,
        CancellationToken cancellationToken = default)
    {
        await _bookingService.CancelBookingSlotAsync(bookingId, slotId, cancellationToken);
        return NoContent();
    }
}
