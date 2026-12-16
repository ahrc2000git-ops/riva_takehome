// File: UserSeed.cs
// Internal deterministic user seed tuple used by DatabaseInitializer.

namespace RivaBookingService.Repositories;

internal sealed record UserSeed(Guid UserId, string Name);
