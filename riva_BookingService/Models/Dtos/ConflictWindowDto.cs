// Describes an occupied UTC interval without revealing the booker's identity.
namespace RivaBookingService.Models.Dtos;

public sealed class ConflictWindowDto
{
    public DateTimeOffset StartUtc { get; init; }

    public DateTimeOffset EndUtc { get; init; }
}
