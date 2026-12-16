// Represents a seeded person who can create bookings.
namespace RivaBookingService.Models;

public sealed class User
{
    public Guid UserId { get; init; }

    public string Name { get; init; } = string.Empty;

    public bool Active { get; init; }
}
