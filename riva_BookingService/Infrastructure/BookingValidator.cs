// File: BookingValidator.cs
// Validates booking IDs, UTC offsets, ordering, duration bounds, quarter-hour alignment, and future start.

using RivaBookingService.Exceptions;
using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Infrastructure;

public sealed class BookingValidator : IBookingValidator
{
    private const string GridMessage =
        "startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.";

    private static readonly TimeSpan MinimumDuration = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan MaximumDuration = TimeSpan.FromDays(14);
    private readonly TimeProvider _timeProvider;

    /// <summary>
    /// Creates a validator that reads the current UTC clock exclusively from the supplied time provider.
    /// </summary>
    /// <param name="timeProvider">Clock abstraction used to enforce future-only booking starts.</param>
    public BookingValidator(TimeProvider timeProvider)
    {
        _timeProvider = timeProvider ?? throw new ArgumentNullException(nameof(timeProvider));
    }

    /// <summary>
    /// Validates one booking creation request in deterministic order, throwing BookingValidationException on violation.
    /// </summary>
    /// <param name="request">Booking creation request DTO to validate.</param>
    public void Validate(CreateBookingRequest request)
    {
        if (request is null)
        {
            throw new BookingValidationException("Request body is required.");
        }

        if (request.RoomId == Guid.Empty)
        {
            throw new BookingValidationException("roomId must be a non-empty GUID.");
        }

        if (request.UserId == Guid.Empty)
        {
            throw new BookingValidationException("userId must be a non-empty GUID.");
        }

        if (request.StartUtc.Offset != TimeSpan.Zero || request.EndUtc.Offset != TimeSpan.Zero)
        {
            throw new BookingValidationException("startUtc and endUtc must be UTC timestamps.");
        }

        if (request.EndUtc <= request.StartUtc)
        {
            throw new BookingValidationException("endUtc must be later than startUtc.");
        }

        var duration = request.EndUtc - request.StartUtc;
        if (duration < MinimumDuration)
        {
            throw new BookingValidationException("A booking must be at least 15 minutes.");
        }

        if (!IsOnQuarterHourGrid(request.StartUtc) || !IsOnQuarterHourGrid(request.EndUtc))
        {
            throw new BookingValidationException(GridMessage);
        }

        if (duration > MaximumDuration)
        {
            throw new BookingValidationException(
                "A booking cannot exceed 14 days. Create a separate booking for the remaining time.");
        }

        var nowUtc = _timeProvider.GetUtcNow();
        if (request.StartUtc <= nowUtc)
        {
            throw new BookingValidationException(
                "startUtc must be strictly later than the current UTC time.");
        }
    }

    /// <summary>
    /// Determines whether a UTC timestamp falls on a 15-minute boundary with zero seconds and fractional ticks.
    /// </summary>
    /// <param name="value">Timestamp to check.</param>
    /// <returns>True when minutes are divisible by 15 and sub-minute ticks are zero; otherwise false.</returns>
    private static bool IsOnQuarterHourGrid(DateTimeOffset value) =>
        value.Minute % 15 == 0 && value.Ticks % TimeSpan.TicksPerMinute == 0;
}
