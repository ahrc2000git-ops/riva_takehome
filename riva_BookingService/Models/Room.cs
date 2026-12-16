// Represents a physical meeting room that can be reserved.
namespace RivaBookingService.Models;

public sealed class Room
{
    public Guid RoomId { get; init; }

    public string RoomName { get; init; } = string.Empty;
}
