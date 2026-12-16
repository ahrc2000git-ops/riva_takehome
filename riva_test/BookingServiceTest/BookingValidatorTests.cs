// Exercises every deterministic booking-validation boundary using a controlled UTC clock.
using Microsoft.Extensions.Time.Testing;
using RivaBookingService.Exceptions;
using RivaBookingService.Infrastructure;
using RivaBookingService.Models.Dtos;
using Xunit;
using static BookingServiceTest.TestTimestamps;

namespace BookingServiceTest;

public sealed class BookingValidatorTests
{
    private const string GridMessage =
        "startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.";

    private static readonly DateTimeOffset Now = Utc(2026, 12, 16, 9, 0);
    private static readonly DateTimeOffset ValidStart = Utc(2026, 12, 17, 10, 0);

    // Every supported quarter-hour minute increment is valid with the exact minimum duration.
    [Theory]
    [InlineData(0)]
    [InlineData(15)]
    [InlineData(30)]
    [InlineData(45)]
    public void Validate_accepts_all_supported_minute_increments(int minute)
    {
        var start = Utc(2026, 12, 17, 10, minute);
        var validator = CreateValidator();

        var exception = Record.Exception(() => validator.Validate(Request(start, start.AddMinutes(15))));

        Assert.Null(exception);
    }

    // A missing body has its own required error and cannot cause a NullReferenceException.
    [Fact]
    public void Validate_rejects_null_request_with_required_message()
    {
        var exception = Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(null!));

        Assert.Equal("Request body is required.", exception.Message);
    }

    // Empty room and user IDs are rejected with their field-specific messages.
    [Fact]
    public void Validate_rejects_empty_room_and_user_ids()
    {
        var emptyRoom = Request(roomId: Guid.Empty);
        var emptyUser = Request(userId: Guid.Empty);

        var roomException = Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(emptyRoom));
        var userException = Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(emptyUser));

        Assert.Equal("roomId must be a non-empty GUID.", roomException.Message);
        Assert.Equal("userId must be a non-empty GUID.", userException.Message);
    }

    // Directly constructed requests with nonzero offsets fail before any precision rules.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Validate_rejects_nonzero_offsets_in_direct_requests(bool invalidStart)
    {
        var offset = TimeSpan.FromHours(2);
        var start = new DateTimeOffset(2026, 12, 17, 10, 0, 0, invalidStart ? offset : TimeSpan.Zero);
        var end = new DateTimeOffset(2026, 12, 17, 10, 15, 0, invalidStart ? TimeSpan.Zero : offset);

        var exception = Assert.Throws<BookingValidationException>(
            () => CreateValidator().Validate(Request(start, end)));

        Assert.Equal("startUtc and endUtc must be UTC timestamps.", exception.Message);
    }

    // Off-grid minutes are rejected independently at the start and end.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Validate_rejects_off_grid_minutes(bool invalidStart)
    {
        var start = invalidStart ? ValidStart.AddMinutes(7) : ValidStart;
        var end = invalidStart ? ValidStart.AddMinutes(30) : ValidStart.AddMinutes(17);

        var exception = Assert.Throws<BookingValidationException>(
            () => CreateValidator().Validate(Request(start, end)));

        Assert.Equal(GridMessage, exception.Message);
    }

    // Seconds, milliseconds, microseconds, and individual ticks are forbidden at either endpoint.
    [Theory]
    [InlineData(true, 1L)]
    [InlineData(true, 10L)]
    [InlineData(true, 10_000L)]
    [InlineData(true, 10_000_000L)]
    [InlineData(false, 1L)]
    [InlineData(false, 10L)]
    [InlineData(false, 10_000L)]
    [InlineData(false, 10_000_000L)]
    public void Validate_rejects_seconds_and_subsecond_precision(bool invalidStart, long ticks)
    {
        var start = invalidStart ? ValidStart.AddTicks(ticks) : ValidStart;
        var end = invalidStart ? ValidStart.AddMinutes(30) : ValidStart.AddMinutes(30).AddTicks(ticks);

        var exception = Assert.Throws<BookingValidationException>(
            () => CreateValidator().Validate(Request(start, end)));

        Assert.Equal(GridMessage, exception.Message);
    }

    // Zero-length and reversed ranges fail ordering before duration or future-time checks.
    [Theory]
    [InlineData(0)]
    [InlineData(-15)]
    public void Validate_rejects_zero_and_reversed_ranges(int endOffsetMinutes)
    {
        var exception = Assert.Throws<BookingValidationException>(
            () => CreateValidator().Validate(Request(ValidStart, ValidStart.AddMinutes(endOffsetMinutes))));

        Assert.Equal("endUtc must be later than startUtc.", exception.Message);
    }

    // Exactly 15 minutes is valid; any positive range shorter than 15 minutes returns the minimum-duration message.
    [Fact]
    public void Validate_enforces_exact_and_below_minimum_duration()
    {
        var exactMinimum = Request(ValidStart, ValidStart.AddMinutes(15));
        var shorter = Request(ValidStart, ValidStart.AddMinutes(10));

        Assert.Null(Record.Exception(() => CreateValidator().Validate(exactMinimum)));
        var exception = Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(shorter));
        Assert.Equal("A booking must be at least 15 minutes.", exception.Message);
    }

    // Exactly fourteen days is valid, while fifteen minutes more receives the required guidance.
    [Fact]
    public void Validate_enforces_exact_and_over_maximum_duration()
    {
        var exactMaximum = Request(ValidStart, ValidStart.AddDays(14));
        var overMaximum = Request(ValidStart, ValidStart.AddDays(14).AddMinutes(15));

        Assert.Null(Record.Exception(() => CreateValidator().Validate(exactMaximum)));
        var exception = Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(overMaximum));
        Assert.Equal(
            "A booking cannot exceed 14 days. Create a separate booking for the remaining time.",
            exception.Message);
    }

    // Past and exactly-now starts fail, while a strictly future start is accepted.
    [Theory]
    [InlineData(-15, false)]
    [InlineData(0, false)]
    [InlineData(15, true)]
    public void Validate_requires_a_strictly_future_start(int startOffsetMinutes, bool shouldPass)
    {
        var start = Now.AddMinutes(startOffsetMinutes);
        var request = Request(start, start.AddMinutes(15));

        var exception = Record.Exception(() => CreateValidator().Validate(request));

        if (shouldPass)
        {
            Assert.Null(exception);
        }
        else
        {
            var validationException = Assert.IsType<BookingValidationException>(exception);
            Assert.Equal(
                "startUtc must be strictly later than the current UTC time.",
                validationException.Message);
        }
    }

    // Advancing the fake clock must affect validation, proving no system-clock fallback is used.
    [Fact]
    public void Validate_uses_the_injected_time_provider()
    {
        var clock = new FakeTimeProvider(Now);
        var validator = new BookingValidator(clock);
        var request = Request(Now.AddMinutes(15), Now.AddMinutes(30));
        Assert.Null(Record.Exception(() => validator.Validate(request)));

        clock.Advance(TimeSpan.FromMinutes(15));

        var exception = Assert.Throws<BookingValidationException>(() => validator.Validate(request));
        Assert.Equal("startUtc must be strictly later than the current UTC time.", exception.Message);
    }

    // The declared rule order makes failures deterministic when several inputs are invalid.
    [Fact]
    public void Validate_applies_rules_in_the_locked_order()
    {
        var bothIdsEmpty = Request(roomId: Guid.Empty, userId: Guid.Empty);
        Assert.Equal(
            "roomId must be a non-empty GUID.",
            Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(bothIdsEmpty)).Message);

        var reversedAndOffGrid = Request(ValidStart.AddMinutes(1), ValidStart);
        Assert.Equal(
            "endUtc must be later than startUtc.",
            Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(reversedAndOffGrid)).Message);

        var shortAndOffGrid = Request(ValidStart, ValidStart.AddMinutes(10));
        Assert.Equal(
            "A booking must be at least 15 minutes.",
            Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(shortAndOffGrid)).Message);

        var offGridAndOverMaximum = Request(ValidStart.AddMinutes(7), ValidStart.AddDays(15));
        Assert.Equal(
            GridMessage,
            Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(offGridAndOverMaximum)).Message);

        var overMaximumAndPast = Request(Now.AddDays(-15), Now.AddMinutes(15));
        Assert.Equal(
            "A booking cannot exceed 14 days. Create a separate booking for the remaining time.",
            Assert.Throws<BookingValidationException>(() => CreateValidator().Validate(overMaximumAndPast)).Message);
    }

    // Construct a validator whose only clock is the deterministic fake.
    private static BookingValidator CreateValidator() => new(new FakeTimeProvider(Now));

    // Construct an otherwise valid request so each test can isolate one input violation.
    private static CreateBookingRequest Request(
        DateTimeOffset? start = null,
        DateTimeOffset? end = null,
        Guid? roomId = null,
        Guid? userId = null) => new()
    {
        RoomId = roomId ?? Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"),
        UserId = userId ?? Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
        StartUtc = start ?? ValidStart,
        EndUtc = end ?? ValidStart.AddMinutes(15)
    };
}
