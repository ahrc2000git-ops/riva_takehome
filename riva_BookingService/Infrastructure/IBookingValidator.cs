// File: IBookingValidator.cs
// Defines deterministic caller-input and business-rule validation for booking creation requests.

using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Infrastructure;

public interface IBookingValidator
{
    /// <summary>
    /// Validates a booking creation request and throws BookingValidationException on the first violated rule.
    /// </summary>
    /// <param name="request">Booking creation request DTO to validate.</param>
    void Validate(CreateBookingRequest request);
}
