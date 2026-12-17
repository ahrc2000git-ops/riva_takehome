// File: BookingListInputValidator.cs
// Centralizes strict raw GUID and YYYY-MM-DD parsing shared by every booking list endpoint.
using System.Globalization;
using System.Text.RegularExpressions;
using RivaBookingService.Exceptions;

namespace RivaBookingService.Infrastructure;

internal static partial class BookingListInputValidator
{
    private const string DateFormat = "yyyy-MM-dd";

    /// <summary>
    /// Reads an optional query value directly so explicit empty input is not converted to an omitted filter by model binding.
    /// </summary>
    /// <param name="query">The current request's query-string collection.</param>
    /// <param name="parameterName">The public query parameter name to read.</param>
    /// <returns>The raw supplied value, or null only when the parameter is absent.</returns>
    public static string? GetOptionalQueryValue(IQueryCollection query, string parameterName)
    {
        ArgumentNullException.ThrowIfNull(query);

        return query.TryGetValue(parameterName, out var values) ? values.ToString() : null;
    }

    /// <summary>
    /// Parses a required route GUID and rejects malformed and all-zero values with a domain validation error.
    /// </summary>
    /// <param name="value">Raw route value supplied by the caller.</param>
    /// <param name="parameterName">Public parameter name used in the caller-facing error detail.</param>
    /// <returns>A valid nonzero GUID.</returns>
    public static Guid ParseRequiredGuid(string? value, string parameterName)
    {
        if (value is null)
        {
            throw InvalidGuid(parameterName);
        }

        return ParseGuid(value, parameterName);
    }

    /// <summary>
    /// Parses an optional query GUID, distinguishing an omitted filter from an explicitly empty invalid value.
    /// </summary>
    /// <param name="value">Raw query value, or null only when the parameter was omitted.</param>
    /// <param name="parameterName">Public parameter name used in the caller-facing error detail.</param>
    /// <returns>A valid nonzero GUID, or null when the filter was omitted.</returns>
    public static Guid? ParseOptionalGuid(string? value, string parameterName)
    {
        return value is null ? null : ParseGuid(value, parameterName);
    }

    /// <summary>
    /// Parses an optional occupied UTC date using exact invariant grammar and real calendar-date validation.
    /// </summary>
    /// <param name="value">Raw query value, or null only when the date filter was omitted.</param>
    /// <returns>A valid calendar date, or null when the filter was omitted.</returns>
    public static DateOnly? ParseOptionalDate(string? value)
    {
        if (value is null)
        {
            return null;
        }

        if (!ExactDateGrammar().IsMatch(value)
            || !DateOnly.TryParseExact(
                value,
                DateFormat,
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var dateUtc))
        {
            throw new BookingValidationException(
                "date must use the exact YYYY-MM-DD format and represent a valid calendar date.");
        }

        return dateUtc;
    }

    /// <summary>
    /// Validates one supplied GUID without treating Guid.Empty as a usable reference.
    /// </summary>
    /// <param name="value">Raw required or optional GUID text.</param>
    /// <param name="parameterName">Public parameter name used in error messages.</param>
    /// <returns>The parsed nonzero GUID.</returns>
    private static Guid ParseGuid(string value, string parameterName)
    {
        if (!Guid.TryParse(value, out var id) || id == Guid.Empty)
        {
            throw InvalidGuid(parameterName);
        }

        return id;
    }

    /// <summary>
    /// Creates the consistent caller-safe validation error for every invalid route or query GUID.
    /// </summary>
    /// <param name="parameterName">Public parameter name to include in the detail.</param>
    /// <returns>A domain exception handled as RFC 7807 400 Bad Request.</returns>
    private static BookingValidationException InvalidGuid(string parameterName) =>
        new($"{parameterName} must be a valid non-empty GUID.");

    /// <summary>
    /// Supplies the invariant ten-character calendar-date grammar before DateOnly performs calendar validation.
    /// </summary>
    /// <returns>A compiled regular expression accepting exactly four-digit year, two-digit month, and two-digit day.</returns>
    [GeneratedRegex("^\\d{4}-\\d{2}-\\d{2}$", RegexOptions.CultureInvariant)]
    private static partial Regex ExactDateGrammar();
}
