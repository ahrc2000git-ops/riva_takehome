// Returns one UTC daily booking slice and its derived lifecycle status.
namespace RivaBookingService.Models.Dtos;

public sealed class BookingSlotResponse
{
    public Guid BookingSlotId { get; init; }

    public DateOnly DateUtc { get; init; }

    public DateTimeOffset StartUtc { get; init; }

    public DateTimeOffset EndUtc { get; init; }

    public BookingStatus Status { get; init; }
}
