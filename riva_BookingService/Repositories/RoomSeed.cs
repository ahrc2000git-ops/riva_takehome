// File: RoomSeed.cs
// Internal deterministic room seed tuple used by DatabaseInitializer.

namespace RivaBookingService.Repositories;

internal sealed record RoomSeed(Guid RoomId, string RoomName);
