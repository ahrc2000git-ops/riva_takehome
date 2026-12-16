// Represents occupied booking windows and maps to a privacy-safe HTTP 409 response.
using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Infrastructure;

public sealed class BookingConflictException : Exception
{
    // Creates a conflict exception and snapshots the supplied identity-free windows in their original order.
    public BookingConflictException(
        string message,
        IEnumerable<ConflictWindowDto>? conflicts = null)
        : base(message)
    {
        Conflicts = conflicts?.ToArray() ?? Array.Empty<ConflictWindowDto>();
    }

    public IReadOnlyList<ConflictWindowDto> Conflicts { get; }
}
