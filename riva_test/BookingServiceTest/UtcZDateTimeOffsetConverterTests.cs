// Verifies the strict trailing-Z UTC JSON converter independently of ASP.NET model binding.
using System.Globalization;
using System.Text.Json;
using RivaBookingService.Infrastructure;
using Xunit;

namespace BookingServiceTest;

public sealed class UtcZDateTimeOffsetConverterTests
{
    private static readonly JsonSerializerOptions Options = CreateOptions();

    // Valid extended ISO timestamps with an uppercase T and Z must retain their UTC instant.
    [Theory]
    [InlineData("\"2026-12-17T10:00Z\"", "2026-12-17T10:00:00Z")]
    [InlineData("\"2026-12-17T10:00:00Z\"", "2026-12-17T10:00:00Z")]
    [InlineData("\"2026-12-17T10:00:00.1Z\"", "2026-12-17T10:00:00.1000000Z")]
    [InlineData("\"2026-12-17T10:00:00.1234567Z\"", "2026-12-17T10:00:00.1234567Z")]
    public void Deserialize_accepts_supported_trailing_Z_syntax(string json, string expectedRoundTrip)
    {
        var value = JsonSerializer.Deserialize<DateTimeOffset>(json, Options);

        var expected = DateTimeOffset.Parse(
            expectedRoundTrip,
            CultureInfo.InvariantCulture,
            DateTimeStyles.RoundtripKind);
        Assert.Equal(TimeSpan.Zero, value.Offset);
        Assert.Equal(expected.UtcDateTime, value.UtcDateTime);
    }

    // Every non-contract token or timestamp must fail with JsonException rather than coerce a value.
    [Theory]
    [InlineData("\"2026-12-17T10:00:00\"")]
    [InlineData("\"2026-12-17T10:00:00+00:00\"")]
    [InlineData("\"2026-12-17T10:00:00-07:00\"")]
    [InlineData("\"2026-12-17T10:00:00+02:00\"")]
    [InlineData("\"2026-12-17T10:00:00z\"")]
    [InlineData("\"2026-12-17t10:00:00Z\"")]
    [InlineData("\" 2026-12-17T10:00:00Z\"")]
    [InlineData("\"2026-12-17T10:00:00Z \"")]
    [InlineData("\"not-a-date\"")]
    [InlineData("\"2026-02-30T10:00:00Z\"")]
    [InlineData("\"2026-13-17T10:00:00Z\"")]
    [InlineData("\"2026-12-17T24:00:00Z\"")]
    [InlineData("\"2026-12-17T10:00:00.12345678Z\"")]
    [InlineData("\"2026-12-17T10:00:00Zextra\"")]
    [InlineData("123")]
    [InlineData("true")]
    [InlineData("null")]
    [InlineData("[]")]
    [InlineData("{}")]
    public void Deserialize_rejects_invalid_tokens_and_values(string json)
    {
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<DateTimeOffset>(json, Options));
    }

    // Serialization must use UTC with no fractional suffix when the value has no subsecond ticks.
    [Fact]
    public void Serialize_emits_seconds_and_uppercase_Z_for_whole_seconds()
    {
        var value = new DateTimeOffset(2026, 12, 17, 10, 0, 0, TimeSpan.Zero);

        var json = JsonSerializer.Serialize(value, Options);

        Assert.Equal("\"2026-12-17T10:00:00Z\"", json);
    }

    // Significant fractional ticks must be written compactly and converted to the UTC instant.
    [Theory]
    [InlineData(1_000_000L, "+00:00", "\"2026-12-17T10:00:00.1Z\"")]
    [InlineData(1_200_000L, "+00:00", "\"2026-12-17T10:00:00.12Z\"")]
    [InlineData(1_234_567L, "+00:00", "\"2026-12-17T10:00:00.1234567Z\"")]
    [InlineData(1L, "+00:00", "\"2026-12-17T10:00:00.0000001Z\"")]
    [InlineData(0L, "+02:00", "\"2026-12-17T08:00:00Z\"")]
    public void Serialize_emits_only_significant_fractional_digits_in_utc(
        long ticks,
        string offset,
        string expected)
    {
        var value = new DateTimeOffset(2026, 12, 17, 10, 0, 0, TimeSpan.Parse(offset.TrimStart('+'), CultureInfo.InvariantCulture)).AddTicks(ticks);

        var json = JsonSerializer.Serialize(value, Options);

        Assert.Equal(expected, json);
    }

    // A converter round-trip must preserve both the instant and every significant tick.
    [Fact]
    public void Round_trip_preserves_the_instant_and_all_ticks()
    {
        var original = new DateTimeOffset(2026, 12, 17, 10, 0, 0, TimeSpan.FromHours(-7))
            .AddTicks(1_234_567);

        var json = JsonSerializer.Serialize(original, Options);
        var roundTripped = JsonSerializer.Deserialize<DateTimeOffset>(json, Options);

        Assert.Equal(original.UtcDateTime, roundTripped.UtcDateTime);
        Assert.Equal(original.UtcDateTime.Ticks, roundTripped.UtcDateTime.Ticks);
        Assert.Equal(TimeSpan.Zero, roundTripped.Offset);
    }

    // The test options isolate exactly the converter under test.
    private static JsonSerializerOptions CreateOptions()
    {
        var options = new JsonSerializerOptions();
        options.Converters.Add(new UtcZDateTimeOffsetConverter());
        return options;
    }
}
