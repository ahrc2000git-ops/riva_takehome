// File: BookingSlotSplitter.cs
// Splits validated half-open UTC booking ranges into nonempty per-calendar-day occupancy slots.

using RivaBookingService.Models;

namespace RivaBookingService.Infrastructure;

public sealed class BookingSlotSplitter : IBookingSlotSplitter
{
    /// <summary>
    /// Produces ascending, contiguous single-UTC-day BookingSlots covering [startUtc, endUtc).
    /// </summary>
    /// <param name="bookingId">Parent booking identifier.</param>
    /// <param name="roomId">Booked room identifier.</param>
    /// <param name="startUtc">Inclusive UTC start instant.</param>
    /// <param name="endUtc">Exclusive UTC end instant (must be later than startUtc).</param>
    /// <returns>Read-only list of daily BookingSlots reconstructing [startUtc, endUtc).</returns>
    public IReadOnlyList<BookingSlot> Split(
        Guid bookingId,
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc)
    {
        if (startUtc.Offset != TimeSpan.Zero || endUtc.Offset != TimeSpan.Zero)
        {
            throw new ArgumentException("Booking slot splitting requires UTC timestamps.");
        }

        if (endUtc <= startUtc)
        {
            throw new ArgumentException("endUtc must be later than startUtc.", nameof(endUtc));
        }

        var slots = new List<BookingSlot>();
        var cursor = startUtc;

        while (cursor < endUtc)
        {
            var sliceEnd = GetSliceEnd(cursor, endUtc);
            slots.Add(new BookingSlot
            {
                BookingSlotId = Guid.NewGuid(),
                BookingId = bookingId,
                RoomId = roomId,
                SlotDateUtc = DateOnly.FromDateTime(cursor.UtcDateTime),
                SlotStartUtc = cursor,
                SlotEndUtc = sliceEnd,
                CancelledAtUtc = null
            });

            cursor = sliceEnd;
        }

        return slots;
    }

    /// <summary>
    /// Computes the exclusive end of the current UTC calendar-day slice.
    /// </summary>
    /// <param name="cursor">Current UTC slice start instant.</param>
    /// <param name="endUtc">Overall booking exclusive UTC end instant.</param>
    /// <returns>The earlier of the next UTC midnight and endUtc.</returns>
    private static DateTimeOffset GetSliceEnd(DateTimeOffset cursor, DateTimeOffset endUtc)
    {
        if (cursor.UtcDateTime.Date == endUtc.UtcDateTime.Date)
        {
            return endUtc;
        }

        var nextMidnight = cursor.UtcDateTime.Date.AddDays(1);
        return new DateTimeOffset(nextMidnight, TimeSpan.Zero);
    }
}
