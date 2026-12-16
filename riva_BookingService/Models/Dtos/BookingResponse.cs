// Returns a booking, its display information, derived status, and child slots.
namespace RivaBookingService.Models.Dtos;

public sealed class BookingResponse
{
    public Guid BookingId { get; init; }

    public Guid RoomId { get; init; }

    public string RoomName { get; init; } = string.Empty;

    public Guid BookedByUserId { get; init; }

    public string BookedByUserName { get; init; } = string.Empty;

    public DateTimeOffset StartUtc { get; init; }

    public DateTimeOffset EndUtc { get; init; }

    public DateTimeOffset CreatedAtUtc { get; init; }

    public BookingStatus Status { get; init; }

    public IReadOnlyList<BookingSlotResponse> Slots { get; init; } = Array.Empty<BookingSlotResponse>();
}
