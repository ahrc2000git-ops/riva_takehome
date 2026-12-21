// File: IBookingRepository.cs
// Declares transactional booking creation/cancellation, conflict lookup, and joined single/list booking reads.

using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

public interface IBookingRepository
{
    /// <summary>
    /// In one SQL statement: locks the room, checks the room exists and the user is active, and inserts the parent
    /// booking with all supplied daily slots. Only a 409 needs a second query, to read the occupied windows.
    /// </summary>
    /// <param name="booking">Parent booking row to insert.</param>
    /// <param name="slots">Complete set of daily occupancy rows belonging to the parent.</param>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>
    /// The persisted booking with room and user display names, built from the values just written; throws
    /// EntityNotFoundException for an unknown room or unknown/inactive user and BookingConflictException on overlap.
    /// </returns>
    Task<BookingReadModel> CreateBookingAsync(
        Booking booking,
        IReadOnlyList<BookingSlot> slots,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Retrieves one joined parent booking and every child slot in ascending start/end order.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier to retrieve.</param>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>The complete joined booking read model, or null when the parent does not exist.</returns>
    Task<BookingReadModel?> GetBookingAsync(
        Guid bookingId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Retrieves one joined, filtered, and deterministically ordered parent/slot result for an active or past list view.
    /// </summary>
    /// <param name="filter">Validated slot-view and optional room, user, and occupied-UTC-date predicates.</param>
    /// <param name="nowUtc">Single request UTC instant used for the exact active/past SQL boundary.</param>
    /// <param name="cancellationToken">Token used to cancel the database operation.</param>
    /// <returns>Grouped parents containing only matching non-cancelled child slots.</returns>
    Task<IReadOnlyList<BookingReadModel>> GetBookingListAsync(
        BookingListFilter filter,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Locks, validates, and soft-cancels an upcoming parent and every still-active child in one transaction.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier to lock and cancel.</param>
    /// <param name="nowUtc">Single service-captured instant used for validation and every cancellation timestamp.</param>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>A task completing after commit, or throwing the appropriate domain validation, lookup, or conflict error.</returns>
    Task CancelBookingAsync(
        Guid bookingId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Locks a parent, validates and soft-cancels one of its unstarted children, and rolls up the last active child atomically.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier that must own the target slot.</param>
    /// <param name="slotId">Child booking-slot identifier to cancel.</param>
    /// <param name="nowUtc">Single service-captured instant used for validation and all cancellation timestamps.</param>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>A task completing after commit, or throwing the appropriate domain validation, lookup, or conflict error.</returns>
    Task CancelBookingSlotAsync(
        Guid bookingId,
        Guid slotId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default);
}
