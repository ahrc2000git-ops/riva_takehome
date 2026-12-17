// File: BookingReadModelGrouper.cs
// Groups the shared flat joined list projection into ordered parent read models with their matching child slots.
using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

internal static class BookingReadModelGrouper
{
    /// <summary>
    /// Converts already filtered and ordered flat rows into one parent per booking while preserving SQL ordering.
    /// </summary>
    /// <param name="rows">Joined parent/slot rows ordered for the requested active or past view.</param>
    /// <returns>Parent read models in first-row order, each containing only its joined matching slots.</returns>
    public static IReadOnlyList<BookingReadModel> Group(IEnumerable<BookingListRow> rows)
    {
        ArgumentNullException.ThrowIfNull(rows);

        return rows
            .GroupBy(row => row.BookingId)
            .Select(group =>
            {
                var parent = group.First();
                return new BookingReadModel
                {
                    BookingId = parent.BookingId,
                    RoomId = parent.RoomId,
                    RoomName = parent.RoomName,
                    BookedByUserId = parent.BookedByUserId,
                    BookedByUserName = parent.BookedByUserName,
                    BookingStartUtc = parent.BookingStartUtc,
                    BookingEndUtc = parent.BookingEndUtc,
                    CreatedAtUtc = parent.CreatedAtUtc,
                    CancelledAtUtc = parent.CancelledAtUtc,
                    Slots = group.Select(row => new BookingSlot
                    {
                        BookingSlotId = row.BookingSlotId,
                        BookingId = row.BookingId,
                        RoomId = row.RoomId,
                        SlotDateUtc = row.SlotDateUtc,
                        SlotStartUtc = row.SlotStartUtc,
                        SlotEndUtc = row.SlotEndUtc,
                        CancelledAtUtc = row.SlotCancelledAtUtc
                    }).ToArray()
                };
            })
            .ToArray();
    }
}
