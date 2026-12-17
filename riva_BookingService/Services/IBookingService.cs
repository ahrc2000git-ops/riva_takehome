// File: IBookingService.cs
// Declares validated booking creation, two-tier soft cancellation, and unfiltered single/filtered list retrieval.

using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Services;

public interface IBookingService
{
    /// <summary>
    /// Validates and atomically creates one booking, then returns its persisted display representation.
    /// </summary>
    /// <param name="request">Caller-supplied room, user, and UTC booking range.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>The complete newly created booking response.</returns>
    Task<BookingResponse> CreateBookingAsync(
        CreateBookingRequest request,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Retrieves and maps one booking without active/past, date, or cancellation filtering.
    /// </summary>
    /// <param name="bookingId">Nonempty parent booking identifier.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>The complete persisted booking response.</returns>
    Task<BookingResponse> GetBookingAsync(
        Guid bookingId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Returns active slots across all rooms after strict optional date/room validation and room reference checking.
    /// </summary>
    /// <param name="date">Optional raw occupied UTC date in exact YYYY-MM-DD form.</param>
    /// <param name="roomId">Optional raw room GUID filter; null means omitted, while empty is invalid.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>An unpaginated ascending parent array containing only active matching slots.</returns>
    Task<IReadOnlyList<BookingResponse>> GetActiveBookingsAsync(
        string? date,
        string? roomId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Returns active slots for one existing room after strict route/date validation.
    /// </summary>
    /// <param name="roomId">Raw required route room GUID.</param>
    /// <param name="date">Optional raw occupied UTC date filter.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>An unpaginated ascending parent array for the route room.</returns>
    Task<IReadOnlyList<BookingResponse>> GetActiveRoomBookingsAsync(
        string roomId,
        string? date,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Returns active slots across all rooms for one existing active user.
    /// </summary>
    /// <param name="userId">Raw required route user GUID.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>An unpaginated ascending parent array for the route user.</returns>
    Task<IReadOnlyList<BookingResponse>> GetActiveUserBookingsAsync(
        string userId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Returns elapsed slots with optional AND-combined references and occupied UTC date after all reference checks.
    /// </summary>
    /// <param name="roomId">Optional raw room GUID filter.</param>
    /// <param name="userId">Optional raw active-user GUID filter.</param>
    /// <param name="date">Optional raw occupied UTC date filter.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>An unpaginated descending parent array containing only past matching slots.</returns>
    Task<IReadOnlyList<BookingResponse>> GetPastBookingsAsync(
        string? roomId,
        string? userId,
        string? date,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Validates a parent identifier and atomically soft-cancels one upcoming booking and all its active children.
    /// </summary>
    /// <param name="bookingId">Nonempty parent booking identifier.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>A task that completes after the cancellation transaction commits.</returns>
    Task CancelBookingAsync(
        Guid bookingId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Validates both identifiers and atomically soft-cancels one unstarted child, rolling up its parent when appropriate.
    /// </summary>
    /// <param name="bookingId">Nonempty parent booking identifier.</param>
    /// <param name="slotId">Nonempty child booking-slot identifier.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>A task that completes after the cancellation and any parent rollup commit.</returns>
    Task CancelBookingSlotAsync(
        Guid bookingId,
        Guid slotId,
        CancellationToken cancellationToken = default);
}
