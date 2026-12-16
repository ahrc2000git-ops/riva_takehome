// File: BookingReadModel.cs
// Represents the joined parent booking, room/user display values, and ordered child slots used by API mapping.

using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

public sealed class BookingReadModel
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

    public IReadOnlyList<BookingSlot> Slots { get; init; } = Array.Empty<BookingSlot>();
}
