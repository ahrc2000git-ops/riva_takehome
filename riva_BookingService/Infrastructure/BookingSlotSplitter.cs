// Splits validated half-open UTC booking ranges into nonempty per-calendar-day occupancy slots.
using RivaBookingService.Models;

namespace RivaBookingService.Infrastructure;

public sealed class BookingSlotSplitter : IBookingSlotSplitter
{
    // Produces ordered, contiguous daily slots; direct non-UTC or non-positive ranges are programmer misuse.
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
        var generatedIds = new HashSet<Guid>();
        var cursor = startUtc;

        while (cursor < endUtc)
        {
            var sliceEnd = GetSliceEnd(cursor, endUtc);
            Guid slotId;
            do
            {
                slotId = Guid.NewGuid();
            }
            while (!generatedIds.Add(slotId));

            slots.Add(new BookingSlot
            {
                BookingSlotId = slotId,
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

    // Returns the earlier of the next UTC midnight and the booking's exclusive end.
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
