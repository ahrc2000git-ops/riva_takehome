// Represents a parent reservation spanning one continuous UTC time range.
namespace RivaBookingService.Models;

public sealed class Booking
{
    public Guid BookingId { get; init; }

    public Guid RoomId { get; init; }

    public Guid BookedByUserId { get; init; }

    public DateTimeOffset BookingStartUtc { get; init; }

    public DateTimeOffset BookingEndUtc { get; init; }

    public DateTimeOffset CreatedAtUtc { get; init; }

    public DateTimeOffset? CancelledAtUtc { get; init; }
}
