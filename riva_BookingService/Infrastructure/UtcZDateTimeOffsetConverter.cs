// Enforces the API's strict trailing-Z UTC JSON timestamp syntax and compact UTC output.
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace RivaBookingService.Infrastructure;

public sealed class UtcZDateTimeOffsetConverter : JsonConverter<DateTimeOffset>
{
    private static readonly Regex UtcTimestampSyntax = new(
        @"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?Z$",
        RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);

    private static readonly string[] ParseFormats =
    [
        "yyyy-MM-dd'T'HH:mm'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd'T'HH:mm:ss.FFFFFFF'Z'"
    ];

    // Reads a complete JSON string token, accepting only a valid uppercase trailing-Z UTC timestamp.
    public override DateTimeOffset Read(
        ref Utf8JsonReader reader,
        Type typeToConvert,
        JsonSerializerOptions options)
    {
        if (reader.TokenType != JsonTokenType.String)
        {
            throw new JsonException("Expected a UTC timestamp string ending in 'Z'.");
        }

        var value = reader.GetString();
        if (value is null || !UtcTimestampSyntax.IsMatch(value))
        {
            throw new JsonException("Expected a UTC timestamp string ending in 'Z'.");
        }

        if (!DateTimeOffset.TryParseExact(
                value,
                ParseFormats,
                CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
                out var timestamp))
        {
            throw new JsonException($"'{value}' is not a valid UTC timestamp.");
        }

        return timestamp;
    }

    // Writes the timestamp's UTC instant with seconds and only significant fractional ticks, followed by Z.
    public override void Write(
        Utf8JsonWriter writer,
        DateTimeOffset value,
        JsonSerializerOptions options)
    {
        var utcValue = value.ToUniversalTime();
        var text = utcValue.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture);
        var fractionalTicks = utcValue.Ticks % TimeSpan.TicksPerSecond;

        if (fractionalTicks != 0)
        {
            var fraction = fractionalTicks.ToString("D7", CultureInfo.InvariantCulture).TrimEnd('0');
            text = $"{text}.{fraction}";
        }

        writer.WriteStringValue($"{text}Z");
    }
}
