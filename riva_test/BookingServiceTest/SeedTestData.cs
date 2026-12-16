// File: SeedTestData.cs
// Single DRY source of truth for deterministic seeded room and user IDs/names across integration tests.

using BookingServiceTest.Snapshots;

namespace BookingServiceTest;

internal static class SeedTestData
{
    public static readonly Guid IronManId = Guid.Parse("10000000-0000-0000-0000-000000000001");
    public static readonly Guid BatmanId = Guid.Parse("10000000-0000-0000-0000-000000000002");
    public static readonly Guid SupermanId = Guid.Parse("10000000-0000-0000-0000-000000000003");
    public static readonly Guid WonderWomanId = Guid.Parse("10000000-0000-0000-0000-000000000004");
    public static readonly Guid SpiderManId = Guid.Parse("10000000-0000-0000-0000-000000000005");

    public static readonly Guid AliceId = Guid.Parse("20000000-0000-0000-0000-000000000001");

    public static readonly RoomSnapshot[] RoomsById =
    [
        new(IronManId, "Iron Man"),
        new(BatmanId, "Batman"),
        new(SupermanId, "Superman"),
        new(WonderWomanId, "Wonder Woman"),
        new(SpiderManId, "Spider-Man")
    ];

    public static readonly UserSnapshot[] UsersById =
    [
        new(AliceId, "Alice", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000002"), "Bob", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000003"), "Carol", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000004"), "David", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000005"), "Emma", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000006"), "Frank", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000007"), "Grace", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000008"), "Henry", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000009"), "Ivy", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000010"), "Jack", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000011"), "Karen", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000012"), "Liam", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000013"), "Maya", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000014"), "Noah", true),
        new(Guid.Parse("20000000-0000-0000-0000-000000000015"), "Olivia", true)
    ];
}
