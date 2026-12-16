// Validates booking IDs, UTC timestamps, grid alignment, duration, and future start in a fixed order.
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

    // Creates a validator that obtains the current UTC instant exclusively from the supplied time provider.
    public BookingValidator(TimeProvider timeProvider)
    {
        _timeProvider = timeProvider ?? throw new ArgumentNullException(nameof(timeProvider));
    }

    // Validates one request in rule order, returning normally when valid or throwing on the first violation.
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

        if (!IsOnQuarterHourGrid(request.StartUtc) || !IsOnQuarterHourGrid(request.EndUtc))
        {
            throw new BookingValidationException(GridMessage);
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

    // Checks whether a timestamp has a quarter-hour minute and no seconds or subsecond ticks.
    private static bool IsOnQuarterHourGrid(DateTimeOffset value) =>
        value.Minute % 15 == 0 && value.Ticks % TimeSpan.TicksPerMinute == 0;
}
