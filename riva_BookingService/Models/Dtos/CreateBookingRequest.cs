// Carries the caller-supplied room, user, and UTC range for a new booking.
namespace RivaBookingService.Models.Dtos;

public sealed class CreateBookingRequest
{
    public Guid RoomId { get; init; }

    public Guid UserId { get; init; }

    public DateTimeOffset StartUtc { get; init; }

    public DateTimeOffset EndUtc { get; init; }
}
