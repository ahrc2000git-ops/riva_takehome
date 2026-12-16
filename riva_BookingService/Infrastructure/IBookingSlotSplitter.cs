// File: IBookingSlotSplitter.cs
// Defines pure UTC calendar-day decomposition for a booking's half-open time range.

using RivaBookingService.Models;

namespace RivaBookingService.Infrastructure;

public interface IBookingSlotSplitter
{
    /// <summary>
    /// Splits a half-open UTC interval [startUtc, endUtc) into ordered, contiguous single-day BookingSlots.
    /// </summary>
    /// <param name="bookingId">Parent booking identifier.</param>
    /// <param name="roomId">Booked room identifier.</param>
    /// <param name="startUtc">Inclusive UTC start instant.</param>
    /// <param name="endUtc">Exclusive UTC end instant.</param>
    /// <returns>Ascending daily BookingSlots spanning [startUtc, endUtc).</returns>
    IReadOnlyList<BookingSlot> Split(
        Guid bookingId,
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc);
}
