// File: CreateBookingResult.cs
// The single row returned by the one-statement booking insert: which references were found and how many slots were written.
namespace RivaBookingService.Repositories;

internal sealed class CreateBookingResult
{
    public bool RoomFound { get; init; }

    public string? RoomName { get; init; }

    public string? UserName { get; init; }

    public long InsertedSlots { get; init; }
}
