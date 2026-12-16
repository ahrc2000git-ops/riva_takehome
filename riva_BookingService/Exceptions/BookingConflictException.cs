// File: BookingConflictException.cs
// Domain exception representing occupied room time windows mapped to a privacy-safe HTTP 409 Conflict.

using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Exceptions;

public sealed class BookingConflictException : Exception
{
    /// <summary>
    /// Creates a conflict exception and snapshots the supplied identity-free occupied windows in order.
    /// </summary>
    /// <param name="message">Human-readable conflict summary containing no booker identity.</param>
    /// <param name="conflicts">Optional occupied UTC time windows causing the conflict.</param>
    public BookingConflictException(
        string message,
        IEnumerable<ConflictWindowDto>? conflicts = null)
        : base(message)
    {
        Conflicts = conflicts?.ToArray() ?? Array.Empty<ConflictWindowDto>();
    }

    public IReadOnlyList<ConflictWindowDto> Conflicts { get; }
}
