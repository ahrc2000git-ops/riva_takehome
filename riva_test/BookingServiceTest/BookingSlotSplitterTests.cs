// Verifies pure UTC calendar-day splitting and all midnight and fourteen-day boundaries.
using RivaBookingService.Infrastructure;
using RivaBookingService.Models;
using Xunit;

namespace BookingServiceTest;

public sealed class BookingSlotSplitterTests
{
    private static readonly Guid BookingId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    private static readonly Guid RoomId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
    private readonly BookingSlotSplitter _splitter = new();

    // A range within one UTC date must produce exactly the original half-open interval.
    [Fact]
    public void Split_returns_one_slot_for_a_same_day_range()
    {
        var start = Utc(2026, 12, 17, 10, 0);
        var end = Utc(2026, 12, 17, 11, 30);

        var slots = _splitter.Split(BookingId, RoomId, start, end);

        var slot = Assert.Single(slots);
        Assert.Equal(start, slot.SlotStartUtc);
        Assert.Equal(end, slot.SlotEndUtc);
        Assert.Equal(new DateOnly(2026, 12, 17), slot.SlotDateUtc);
        AssertValidSlots(slots, start, end);
    }

    // An end exactly at midnight is exclusive and must not create an empty next-day slot.
    [Fact]
    public void Split_excludes_an_empty_slot_when_end_is_midnight()
    {
        var start = Utc(2026, 12, 16, 23, 0);
        var end = Utc(2026, 12, 17, 0, 0);

        var slots = _splitter.Split(BookingId, RoomId, start, end);

        var slot = Assert.Single(slots);
        Assert.Equal(new DateOnly(2026, 12, 16), slot.SlotDateUtc);
        Assert.Equal(start, slot.SlotStartUtc);
        Assert.Equal(end, slot.SlotEndUtc);
        AssertValidSlots(slots, start, end);
    }

    // Crossing midnight must emit both occupied dates with contiguous fifteen-minute slices.
    [Fact]
    public void Split_creates_two_slots_across_midnight()
    {
        var start = Utc(2026, 12, 16, 23, 45);
        var end = Utc(2026, 12, 17, 0, 15);

        var slots = _splitter.Split(BookingId, RoomId, start, end);

        Assert.Equal(2, slots.Count);
        Assert.Equal(start, slots[0].SlotStartUtc);
        Assert.Equal(Utc(2026, 12, 17, 0, 0), slots[0].SlotEndUtc);
        Assert.Equal(new DateOnly(2026, 12, 16), slots[0].SlotDateUtc);
        Assert.Equal(Utc(2026, 12, 17, 0, 0), slots[1].SlotStartUtc);
        Assert.Equal(end, slots[1].SlotEndUtc);
        Assert.Equal(new DateOnly(2026, 12, 17), slots[1].SlotDateUtc);
        AssertValidSlots(slots, start, end);
    }

    // A multi-day range must produce ascending day slices, including a full intervening day.
    [Fact]
    public void Split_creates_three_ordered_slots_for_a_multi_day_range()
    {
        var start = Utc(2026, 12, 16, 10, 0);
        var end = Utc(2026, 12, 18, 14, 0);

        var slots = _splitter.Split(BookingId, RoomId, start, end);

        Assert.Equal(3, slots.Count);
        AssertSlot(slots[0], Utc(2026, 12, 16, 10, 0), Utc(2026, 12, 17, 0, 0));
        AssertSlot(slots[1], Utc(2026, 12, 17, 0, 0), Utc(2026, 12, 18, 0, 0));
        AssertSlot(slots[2], Utc(2026, 12, 18, 0, 0), Utc(2026, 12, 18, 14, 0));
        AssertValidSlots(slots, start, end);
    }

    // A mid-day fourteen-day span touches fifteen UTC dates and must retain every daily slot.
    [Fact]
    public void Split_supports_exact_fourteen_days_starting_mid_day()
    {
        var start = Utc(2026, 12, 1, 10, 0);
        var end = start.AddDays(14);

        var slots = _splitter.Split(BookingId, RoomId, start, end);

        Assert.Equal(15, slots.Count);
        Assert.Equal(new DateOnly(2026, 12, 1), slots.First().SlotDateUtc);
        Assert.Equal(new DateOnly(2026, 12, 15), slots.Last().SlotDateUtc);
        AssertValidSlots(slots, start, end);
    }

    // A midnight-to-midnight fourteen-day span occupies exactly fourteen dates with no terminal empty slot.
    [Fact]
    public void Split_supports_exact_fourteen_midnight_to_midnight_days()
    {
        var start = Utc(2026, 12, 1, 0, 0);
        var end = start.AddDays(14);

        var slots = _splitter.Split(BookingId, RoomId, start, end);

        Assert.Equal(14, slots.Count);
        Assert.All(slots, slot => Assert.Equal(TimeSpan.FromDays(1), slot.SlotEndUtc - slot.SlotStartUtc));
        Assert.Equal(new DateOnly(2026, 12, 14), slots.Last().SlotDateUtc);
        AssertValidSlots(slots, start, end);
    }

    // Assert the expected boundaries and UTC calendar date for one slot.
    private static void AssertSlot(BookingSlot slot, DateTimeOffset start, DateTimeOffset end)
    {
        Assert.Equal(start, slot.SlotStartUtc);
        Assert.Equal(end, slot.SlotEndUtc);
        Assert.Equal(DateOnly.FromDateTime(start.UtcDateTime), slot.SlotDateUtc);
    }

    // Check IDs, ownership, UTC dates, ordering, contiguity, coverage, and minimum slot duration.
    private static void AssertValidSlots(
        IReadOnlyList<BookingSlot> slots,
        DateTimeOffset expectedStart,
        DateTimeOffset expectedEnd)
    {
        Assert.NotEmpty(slots);
        Assert.Equal(expectedStart, slots.First().SlotStartUtc);
        Assert.Equal(expectedEnd, slots.Last().SlotEndUtc);
        Assert.Equal(slots.Count, slots.Select(slot => slot.BookingSlotId).Distinct().Count());

        for (var index = 0; index < slots.Count; index++)
        {
            var slot = slots[index];
            Assert.NotEqual(Guid.Empty, slot.BookingSlotId);
            Assert.Equal(BookingId, slot.BookingId);
            Assert.Equal(RoomId, slot.RoomId);
            Assert.Null(slot.CancelledAtUtc);
            Assert.Equal(TimeSpan.Zero, slot.SlotStartUtc.Offset);
            Assert.Equal(TimeSpan.Zero, slot.SlotEndUtc.Offset);
            Assert.Equal(DateOnly.FromDateTime(slot.SlotStartUtc.UtcDateTime), slot.SlotDateUtc);
            Assert.True(slot.SlotEndUtc > slot.SlotStartUtc);
            Assert.True(slot.SlotEndUtc - slot.SlotStartUtc >= TimeSpan.FromMinutes(15));

            var nextMidnight = slot.SlotDateUtc.ToDateTime(TimeOnly.MinValue).AddDays(1);
            Assert.True(slot.SlotEndUtc.UtcDateTime <= nextMidnight);
            if (index > 0)
            {
                Assert.Equal(slots[index - 1].SlotEndUtc, slot.SlotStartUtc);
                Assert.True(slots[index - 1].SlotStartUtc < slot.SlotStartUtc);
            }
        }
    }

    // Build an unambiguous UTC timestamp for splitter data.
    private static DateTimeOffset Utc(int year, int month, int day, int hour, int minute) =>
        new(year, month, day, hour, minute, 0, TimeSpan.Zero);
}
