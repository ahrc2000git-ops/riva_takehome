// File: BookingListRow.cs
// Represents one flat joined parent-plus-slot row returned by the shared booking list SQL projection.
namespace RivaBookingService.Repositories;

public sealed class BookingListRow
{
    public Guid BookingId { get; init; }

    public Guid RoomId { get; init; }

    public string RoomName { get; init; } = string.Empty;

    public Guid BookedByUserId { get; init; }

    public string BookedByUserName { get; init; } = string.Empty;

    public DateTimeOffset BookingStartUtc { get; init; }

    public DateTimeOffset BookingEndUtc { get; init; }

    public DateTimeOffset CreatedAtUtc { get; init; }

    public DateTimeOffset? CancelledAtUtc { get; init; }

    public Guid BookingSlotId { get; init; }

    public DateOnly SlotDateUtc { get; init; }

    public DateTimeOffset SlotStartUtc { get; init; }

    public DateTimeOffset SlotEndUtc { get; init; }

    public DateTimeOffset? SlotCancelledAtUtc { get; init; }
}
