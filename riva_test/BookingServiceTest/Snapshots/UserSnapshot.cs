// File: UserSnapshot.cs
// Value-equality snapshot of a seeded user row used by DatabaseInitializerTests.

namespace BookingServiceTest.Snapshots;

internal sealed record UserSnapshot(Guid UserId, string Name, bool Active);
