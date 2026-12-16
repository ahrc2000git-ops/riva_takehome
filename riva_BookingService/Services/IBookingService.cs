// File: IBookingService.cs
// Declares validated booking creation and single-booking retrieval with complete API response mapping.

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
    /// Retrieves and maps one booking without schedule, date, or cancellation filtering.
    /// </summary>
    /// <param name="bookingId">Nonempty parent booking identifier.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>The complete persisted booking response.</returns>
    Task<BookingResponse> GetBookingAsync(
        Guid bookingId,
        CancellationToken cancellationToken = default);
}
