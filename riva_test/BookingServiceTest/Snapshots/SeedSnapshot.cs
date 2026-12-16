// File: SeedSnapshot.cs
// Combined snapshot of seeded rooms and users captured between idempotent initialization runs.

namespace BookingServiceTest.Snapshots;

internal sealed record SeedSnapshot(RoomSnapshot[] Rooms, UserSnapshot[] Users);
