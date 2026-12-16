// File: ApiJsonSerializerOptions.cs
// Centralizes the API's strict trailing-Z UTC and string-enum JSON serializer configuration (DRY).

using System.Text.Json;
using System.Text.Json.Serialization;

namespace RivaBookingService.Infrastructure;

public static class ApiJsonSerializerOptions
{
    /// <summary>
    /// Registers the strict trailing-Z UTC DateTimeOffset converter and string enum converter on the target options.
    /// </summary>
    /// <param name="options">Serializer options instance to configure.</param>
    public static void Configure(JsonSerializerOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        options.Converters.Add(new UtcZDateTimeOffsetConverter());
        options.Converters.Add(new JsonStringEnumConverter());
    }

    /// <summary>
    /// Creates a new web-default JsonSerializerOptions instance configured with the API's converters.
    /// </summary>
    /// <returns>A configured JsonSerializerOptions instance.</returns>
    public static JsonSerializerOptions Create()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        Configure(options);
        return options;
    }
}
