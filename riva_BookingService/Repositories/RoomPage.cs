// File: RoomPage.cs
// Carries a database-retrieved room page and its independent total row count between persistence and service layers.

using RivaBookingService.Models;

namespace RivaBookingService.Repositories;

public sealed class RoomPage
{
    public IReadOnlyList<Room> Items { get; init; } = Array.Empty<Room>();

    public int TotalCount { get; init; }
}
