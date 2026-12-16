// Returns the public identity and display name of a seeded user.
namespace RivaBookingService.Models.Dtos;

public sealed class UserResponse
{
    public Guid UserId { get; init; }

    public string Name { get; init; } = string.Empty;
}
