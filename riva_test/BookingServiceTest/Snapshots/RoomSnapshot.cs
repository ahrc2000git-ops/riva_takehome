// File: RoomSnapshot.cs
// Value-equality snapshot of a seeded room row used by DatabaseInitializerTests.

namespace BookingServiceTest.Snapshots;

internal sealed record RoomSnapshot(Guid RoomId, string RoomName);
