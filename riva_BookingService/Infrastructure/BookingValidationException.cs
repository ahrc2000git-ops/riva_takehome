// Represents caller-input violations that the global handler exposes as HTTP 400 responses.
namespace RivaBookingService.Infrastructure;

public sealed class BookingValidationException : Exception
{
    // Creates a validation exception with a safe, caller-facing detail message.
    public BookingValidationException(string message)
        : base(message)
    {
    }
}
