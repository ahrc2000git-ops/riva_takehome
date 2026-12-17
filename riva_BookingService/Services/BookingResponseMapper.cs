// File: BookingResponseMapper.cs
// Centralizes lifecycle derivation and direction-aware response mapping for creation, GET-by-ID, and list reads.

using RivaBookingService.Models;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Repositories;

namespace RivaBookingService.Services;

internal static class BookingResponseMapper
{
    /// <summary>
    /// Maps one joined persistence read model and independently derives every parent and child lifecycle status.
    /// </summary>
    /// <param name="booking">Joined parent, display values, and child slots returned by the repository.</param>
    /// <param name="nowUtc">Current UTC instant supplied by the application's TimeProvider.</param>
    /// <param name="descendingSlots">Whether past-list children require descending rather than established ascending order.</param>
    /// <returns>A complete API response with deterministically ordered children and independent statuses.</returns>
    public static BookingResponse Map(
        BookingReadModel booking,
        DateTimeOffset nowUtc,
        bool descendingSlots = false)
    {
        ArgumentNullException.ThrowIfNull(booking);

        var orderedSlots = descendingSlots
            ? booking.Slots
                .OrderByDescending(slot => slot.SlotStartUtc)
                .ThenByDescending(slot => slot.SlotEndUtc)
                .ThenByDescending(slot => slot.BookingSlotId)
            : booking.Slots
                .OrderBy(slot => slot.SlotStartUtc)
                .ThenBy(slot => slot.SlotEndUtc)
                .ThenBy(slot => slot.BookingSlotId);

        return new BookingResponse
        {
            BookingId = booking.BookingId,
            RoomId = booking.RoomId,
            RoomName = booking.RoomName,
            BookedByUserId = booking.BookedByUserId,
            BookedByUserName = booking.BookedByUserName,
            StartUtc = booking.BookingStartUtc,
            EndUtc = booking.BookingEndUtc,
            CreatedAtUtc = booking.CreatedAtUtc,
            Status = GetStatus(
                booking.BookingStartUtc,
                booking.BookingEndUtc,
                booking.CancelledAtUtc,
                nowUtc),
            Slots = orderedSlots
                .Select(slot => new BookingSlotResponse
                {
                    BookingSlotId = slot.BookingSlotId,
                    DateUtc = slot.SlotDateUtc,
                    StartUtc = slot.SlotStartUtc,
                    EndUtc = slot.SlotEndUtc,
                    Status = GetStatus(
                        slot.SlotStartUtc,
                        slot.SlotEndUtc,
                        slot.CancelledAtUtc,
                        nowUtc)
                })
                .ToArray()
        };
    }

    /// <summary>
    /// Applies cancellation precedence followed by the exact upcoming, past, and in-progress timestamp boundaries.
    /// </summary>
    /// <param name="startUtc">Inclusive parent or slot start.</param>
    /// <param name="endUtc">Exclusive parent or slot end.</param>
    /// <param name="cancelledAtUtc">Optional cancellation timestamp for this specific parent or slot.</param>
    /// <param name="nowUtc">Current UTC instant used for lifecycle comparisons.</param>
    /// <returns>The derived lifecycle status for the supplied timestamps.</returns>
    private static BookingStatus GetStatus(
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        DateTimeOffset? cancelledAtUtc,
        DateTimeOffset nowUtc)
    {
        if (cancelledAtUtc is not null)
        {
            return BookingStatus.Cancelled;
        }

        if (startUtc > nowUtc)
        {
            return BookingStatus.Upcoming;
        }

        if (endUtc <= nowUtc)
        {
            return BookingStatus.Past;
        }

        return BookingStatus.InProgress;
    }
}
