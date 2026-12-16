// Defines pure UTC calendar-day decomposition for a booking's half-open time range.
using RivaBookingService.Models;

namespace RivaBookingService.Infrastructure;

public interface IBookingSlotSplitter
{
    // Splits [startUtc, endUtc) into ordered, contiguous daily slots owned by the supplied booking and room.
    IReadOnlyList<BookingSlot> Split(
        Guid bookingId,
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc);
}
