// Returns the public identity and display name of a meeting room.
namespace RivaBookingService.Models.Dtos;

public sealed class RoomResponse
{
    public Guid RoomId { get; init; }

    public string RoomName { get; init; } = string.Empty;
}
