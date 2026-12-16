// Represents the portion of a booking occupying one UTC calendar day.
namespace RivaBookingService.Models;

public sealed class BookingSlot
{
    public Guid BookingSlotId { get; init; }

    public Guid BookingId { get; init; }

    public Guid RoomId { get; init; }

    public DateOnly SlotDateUtc { get; init; }

    public DateTimeOffset SlotStartUtc { get; init; }

    public DateTimeOffset SlotEndUtc { get; init; }

    public DateTimeOffset? CancelledAtUtc { get; init; }
}
