// File: EntityNotFoundException.cs
// Domain exception representing missing or unavailable domain entities mapped to HTTP 404 Not Found.

namespace RivaBookingService.Exceptions;

public sealed class EntityNotFoundException : Exception
{
    /// <summary>
    /// Creates a not-found exception with a safe, caller-facing error message.
    /// </summary>
    /// <param name="message">Human-readable description of the missing or inactive entity.</param>
    public EntityNotFoundException(string message)
        : base(message)
    {
    }
}
