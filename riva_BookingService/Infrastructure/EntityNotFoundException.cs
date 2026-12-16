// Represents missing or unavailable domain entities that map to HTTP 404 responses.
namespace RivaBookingService.Infrastructure;

public sealed class EntityNotFoundException : Exception
{
    // Creates a not-found exception with a safe, caller-facing detail message.
    public EntityNotFoundException(string message)
        : base(message)
    {
    }
}
