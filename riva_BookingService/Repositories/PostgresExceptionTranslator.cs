// File: PostgresExceptionTranslator.cs
// Centralizes PostgreSQL SQLSTATE detection and translation into privacy-safe domain exceptions.

using Npgsql;
using RivaBookingService.Exceptions;
using RivaBookingService.Models;
using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Repositories;

/// <summary>
/// Translates PostgreSQL constraint violations (23P01 exclusion, 23503 foreign key) into domain exceptions.
/// </summary>
public static class PostgresExceptionTranslator
{
    public const string ExclusionViolationSqlState = "23P01";
    public const string ForeignKeyViolationSqlState = "23503";

    private const string DefaultConflictMessage =
        "The requested booking overlaps one or more occupied time windows.";

    private const string DefaultForeignKeyMessage =
        "The room or user referenced by the booking no longer exists.";

    /// <summary>
    /// Determines whether a PostgreSQL exception represents a GiST exclusion constraint violation (SQLSTATE 23P01).
    /// </summary>
    /// <param name="exception">PostgreSQL exception thrown by a persistence command.</param>
    /// <returns>True when the exception's SQLSTATE is 23P01; otherwise false.</returns>
    public static bool IsExclusionViolation(PostgresException exception)
    {
        ArgumentNullException.ThrowIfNull(exception);
        return string.Equals(exception.SqlState, ExclusionViolationSqlState, StringComparison.Ordinal);
    }

    /// <summary>
    /// Determines whether a PostgreSQL exception represents a foreign-key constraint violation (SQLSTATE 23503).
    /// </summary>
    /// <param name="exception">PostgreSQL exception thrown by a persistence command.</param>
    /// <returns>True when the exception's SQLSTATE is 23503; otherwise false.</returns>
    public static bool IsForeignKeyViolation(PostgresException exception)
    {
        ArgumentNullException.ThrowIfNull(exception);
        return string.Equals(exception.SqlState, ForeignKeyViolationSqlState, StringComparison.Ordinal);
    }

    /// <summary>
    /// Creates a privacy-safe booking conflict exception containing only ordered occupied start/end windows.
    /// </summary>
    /// <param name="conflictingSlots">Persisted active slots overlapping the rejected request.</param>
    /// <returns>A BookingConflictException with timestamp-only conflict windows and no user identity.</returns>
    public static BookingConflictException CreateConflictException(
        IReadOnlyList<BookingSlot> conflictingSlots)
    {
        ArgumentNullException.ThrowIfNull(conflictingSlots);

        var windows = conflictingSlots
            .Select(slot => new ConflictWindowDto
            {
                StartUtc = slot.SlotStartUtc,
                EndUtc = slot.SlotEndUtc
            })
            .ToArray();

        return new BookingConflictException(DefaultConflictMessage, windows);
    }

    /// <summary>
    /// Creates an EntityNotFoundException for a PostgreSQL foreign-key violation.
    /// </summary>
    /// <param name="message">Optional caller-facing not-found message.</param>
    /// <returns>An EntityNotFoundException suitable for 404 ProblemDetails translation.</returns>
    public static EntityNotFoundException CreateForeignKeyNotFoundException(
        string? message = null) =>
        new(string.IsNullOrWhiteSpace(message) ? DefaultForeignKeyMessage : message);
}
