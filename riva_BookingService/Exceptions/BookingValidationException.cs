// File: BookingValidationException.cs
// Domain exception representing caller-input and business-rule violations mapped to HTTP 400 Bad Request.

namespace RivaBookingService.Exceptions;

public sealed class BookingValidationException : Exception
{
    /// <summary>
    /// Creates a validation exception with a safe, caller-facing error message.
    /// </summary>
    /// <param name="message">Human-readable description of the violated booking rule.</param>
    public BookingValidationException(string message)
        : base(message)
    {
    }
}
