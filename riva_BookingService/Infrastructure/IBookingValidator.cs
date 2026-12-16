// Defines deterministic caller-input validation for booking creation requests.
using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Infrastructure;

public interface IBookingValidator
{
    // Validates the supplied request and throws BookingValidationException for the first violated rule.
    void Validate(CreateBookingRequest request);
}
