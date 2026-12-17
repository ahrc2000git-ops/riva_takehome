// File: BookingListEndpointTests.cs
// RIVA-5 real-PostgreSQL HTTP tests for slot-level list partitioning, filters, contracts, ordering, validation, and cancellation exclusion.

using System.Net;
using System.Text.Json;
using Xunit;
using static BookingServiceTest.ApiResponseAssertions;
using static BookingServiceTest.TestTimestamps;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class BookingListEndpointTests : IAsyncLifetime
{
    private static readonly DateTimeOffset Now = BookingApiFactory.InitialUtc;
    private readonly HttpClient _client;
    private readonly ListReadTestScope _scope;

    /// <summary>
    /// Creates one isolated RIVA-5 scenario against the shared host and fixed InitialUtc clock.
    /// </summary>
    /// <param name="fixture">Collection-owned real database and API factory.</param>
    public BookingListEndpointTests(BookingApiFixture fixture)
    {
        _client = fixture.Factory.CreateClient();
        _scope = new ListReadTestScope(fixture.Postgres.DataSource);
    }

    /// <summary>
    /// Completes synchronous setup without advancing, rewinding, or replacing the shared fake clock.
    /// </summary>
    /// <returns>A completed task.</returns>
    public Task InitializeAsync() => Task.CompletedTask;

    /// <summary>
    /// Verifies the all-rooms day view, room narrowing, omitted-date behavior, exact joined DTO values, and ascending grouping.
    /// </summary>
    /// <returns>A task representing the asynchronous multi-room active-bookings test.</returns>
    [Fact]
    public async Task All_rooms_active_bookings_support_day_and_room_filters_with_exact_grouped_contract()
    {
        var roomA = await _scope.CreateRoomAsync();
        var roomB = await _scope.CreateRoomAsync();
        var alice = await _scope.CreateUserAsync("RIVA-5 Alice");
        var bob = await _scope.CreateUserAsync("RIVA-5 Bob");
        var day = Utc(2026, 2, 10, 0, 0);
        var aStart = day.AddHours(10);
        var aEnd = day.AddDays(1).AddHours(11);
        var aCreated = day.AddDays(-2);
        var bStart = day.AddHours(9);
        var bEnd = day.AddHours(9).AddMinutes(45);
        var bCreated = day.AddDays(-3);
        var a = await _scope.SeedBookingAsync(roomA, alice, aStart, aEnd, aCreated);
        var b = await _scope.SeedBookingAsync(roomB, bob, bStart, bEnd, bCreated);
        var elapsed = await _scope.SeedBookingAsync(roomA, alice, Now.AddHours(-2), Now.AddHours(-1));
        var cancelled = await _scope.SeedBookingAsync(
            roomB, bob, day.AddDays(2), day.AddDays(2).AddHours(1),
            createdAtUtc: Now.AddDays(-1),
            parentCancelledAtUtc: Now);

        using (var response = await _client.GetAsync($"/v1/bookings?date={day:yyyy-MM-dd}"))
        using (var document = await ReadBookingListAsync(response))
        {
            var owned = Owned(document.RootElement, roomA, roomB);
            Assert.Equal(new[] { b.BookingId, a.BookingId }, Ids(owned));
            AssertBooking(
                owned[0], b.BookingId, roomB, ListReadTestScope.RoomName(roomB), bob, "RIVA-5 Bob",
                bStart, bEnd, bCreated, "Upcoming");
            AssertBookingSlot(Assert.Single(owned[0].GetProperty("slots").EnumerateArray()), b.SlotIds[0], bStart, bEnd, "Upcoming");
            AssertBooking(
                owned[1], a.BookingId, roomA, ListReadTestScope.RoomName(roomA), alice, "RIVA-5 Alice",
                aStart, aEnd, aCreated, "Upcoming");
            AssertBookingSlot(
                Assert.Single(owned[1].GetProperty("slots").EnumerateArray()),
                a.SlotIds[0], aStart, day.AddDays(1), "Upcoming");
        }

        using (var response = await _client.GetAsync($"/v1/bookings?date={day:yyyy-MM-dd}&roomId={roomA}"))
        using (var document = await ReadBookingListAsync(response))
        {
            var parent = Assert.Single(document.RootElement.EnumerateArray());
            Assert.Equal(a.BookingId, parent.GetProperty("bookingId").GetGuid());
            Assert.Equal(a.SlotIds[0], Assert.Single(parent.GetProperty("slots").EnumerateArray()).GetProperty("bookingSlotId").GetGuid());
        }

        using (var response = await _client.GetAsync("/v1/bookings"))
        using (var document = await ReadBookingListAsync(response))
        {
            var owned = Owned(document.RootElement, roomA, roomB);
            Assert.Equal(new[] { b.BookingId, a.BookingId }, Ids(owned));
            Assert.DoesNotContain(elapsed.BookingId, Ids(owned));
            Assert.DoesNotContain(cancelled.BookingId, Ids(owned));
            Assert.Equal(a.SlotIds, SlotIds(Assert.Single(owned, item => Id(item) == a.BookingId)));
        }
    }

    /// <summary>
    /// Verifies start, middle, and end UTC-date queries return only that day's child while preserving the original parent span.
    /// </summary>
    /// <returns>A task representing the asynchronous room-bookings multi-day test.</returns>
    [Fact]
    public async Task Room_bookings_start_middle_and_end_dates_return_same_parent_with_only_that_day_slot()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Multi-day User");
        var start = Utc(2026, 12, 16, 10, 0);
        var end = Utc(2026, 12, 18, 14, 0);
        var createdAt = Utc(2026, 12, 1, 9, 0);
        var seeded = await _scope.SeedBookingAsync(roomId, userId, start, end, createdAt);
        (DateOnly Date, DateTimeOffset Start, DateTimeOffset End, Guid SlotId)[] cases =
        [
            (new DateOnly(2026, 12, 16), start, Utc(2026, 12, 17, 0, 0), seeded.SlotIds[0]),
            (new DateOnly(2026, 12, 17), Utc(2026, 12, 17, 0, 0), Utc(2026, 12, 18, 0, 0), seeded.SlotIds[1]),
            (new DateOnly(2026, 12, 18), Utc(2026, 12, 18, 0, 0), end, seeded.SlotIds[2])
        ];

        foreach (var expected in cases)
        {
            using var response = await _client.GetAsync($"/v1/rooms/{roomId}/bookings?date={expected.Date:yyyy-MM-dd}");
            using var document = await ReadBookingListAsync(response);
            var parent = Assert.Single(document.RootElement.EnumerateArray());
            AssertBooking(
                parent, seeded.BookingId, roomId, ListReadTestScope.RoomName(roomId), userId, "RIVA-5 Multi-day User",
                start, end, createdAt, "Upcoming");
            AssertBookingSlot(
                Assert.Single(parent.GetProperty("slots").EnumerateArray()),
                expected.SlotId, expected.Start, expected.End, "Upcoming");
        }

        foreach (var date in new[] { "2026-12-15", "2026-12-19" })
        {
            using var response = await _client.GetAsync($"/v1/rooms/{roomId}/bookings?date={date}");
            await AssertEmptyBookingListAsync(response);
        }
    }

    /// <summary>
    /// Verifies an exclusive-midnight end occupies December 16 only and never creates a December 17 list match.
    /// </summary>
    /// <returns>A task representing the asynchronous UTC-date boundary test.</returns>
    [Fact]
    public async Task Exclusive_midnight_booking_matches_only_its_occupied_utc_date()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Midnight User");
        var start = Utc(2026, 12, 16, 23, 0);
        var end = Utc(2026, 12, 17, 0, 0);
        var seeded = await _scope.SeedBookingAsync(roomId, userId, start, end);

        using (var response = await _client.GetAsync($"/v1/rooms/{roomId}/bookings?date=2026-12-16"))
        using (var document = await ReadBookingListAsync(response))
        {
            var parent = Assert.Single(document.RootElement.EnumerateArray());
            Assert.Equal(seeded.BookingId, Id(parent));
            Assert.Equal(seeded.SlotIds[0], Assert.Single(parent.GetProperty("slots").EnumerateArray()).GetProperty("bookingSlotId").GetGuid());
        }

        using var nextDayResponse = await _client.GetAsync($"/v1/rooms/{roomId}/bookings?date=2026-12-17");
        await AssertEmptyBookingListAsync(nextDayResponse);
    }

    /// <summary>
    /// Verifies slot_end == now is past, slot_start == now is InProgress, and upcoming slots remain in every active view.
    /// </summary>
    /// <returns>A task representing the asynchronous exact-active/past-boundary test.</returns>
    [Fact]
    public async Task Exact_now_boundary_partitions_all_active_views_and_past_view()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Boundary User");
        var elapsed = await _scope.SeedBookingAsync(roomId, userId, Now.AddHours(-1), Now);
        var inProgress = await _scope.SeedBookingAsync(roomId, userId, Now, Now.AddHours(1));
        var upcoming = await _scope.SeedBookingAsync(roomId, userId, Now.AddHours(1), Now.AddHours(2));

        foreach (var path in ActiveListPaths(roomId, userId))
        {
            using var response = await _client.GetAsync(path);
            using var document = await ReadBookingListAsync(response);
            var owned = Owned(document.RootElement, roomId);
            Assert.Equal(new[] { inProgress.BookingId, upcoming.BookingId }, Ids(owned));
            Assert.Equal("InProgress", owned[0].GetProperty("status").GetString());
            AssertBookingSlot(
                Assert.Single(owned[0].GetProperty("slots").EnumerateArray()),
                inProgress.SlotIds[0], Now, Now.AddHours(1), "InProgress");
            AssertBookingSlot(
                Assert.Single(owned[1].GetProperty("slots").EnumerateArray()),
                upcoming.SlotIds[0], Now.AddHours(1), Now.AddHours(2), "Upcoming");
        }

        using var pastResponse = await _client.GetAsync($"/v1/bookings/past?roomId={roomId}");
        using var pastDocument = await ReadBookingListAsync(pastResponse);
        var pastParent = Assert.Single(pastDocument.RootElement.EnumerateArray());
        Assert.Equal(elapsed.BookingId, Id(pastParent));
        Assert.Equal("Past", pastParent.GetProperty("status").GetString());
        AssertBookingSlot(
            Assert.Single(pastParent.GetProperty("slots").EnumerateArray()),
            elapsed.SlotIds[0], Now.AddHours(-1), Now, "Past");
    }

    /// <summary>
    /// Verifies Q23 mid-span partitioning with disjoint child IDs and independent InProgress-parent/Past-child mapping.
    /// </summary>
    /// <returns>A task representing the asynchronous four-day mid-span test.</returns>
    [Fact]
    public async Task Mid_span_parent_appears_in_active_and_past_views_with_disjoint_slot_subsets()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Mid-span User");
        var currentDay = new DateTimeOffset(Now.Year, Now.Month, Now.Day, 0, 0, 0, TimeSpan.Zero);
        var start = currentDay.AddDays(-1).AddHours(13);
        var end = currentDay.AddDays(2).AddHours(23);
        var createdAt = start.AddDays(-2);
        var seeded = await _scope.SeedBookingAsync(roomId, userId, start, end, createdAt);

        foreach (var path in ActiveListPaths(roomId, userId))
        {
            using var response = await _client.GetAsync(path);
            using var document = await ReadBookingListAsync(response);
            var parent = Assert.Single(Owned(document.RootElement, roomId));
            AssertBooking(
                parent, seeded.BookingId, roomId, ListReadTestScope.RoomName(roomId), userId, "RIVA-5 Mid-span User",
                start, end, createdAt, "InProgress");
            Assert.Equal(seeded.SlotIds.Skip(1), SlotIds(parent));
            Assert.Equal("InProgress", parent.GetProperty("slots")[0].GetProperty("status").GetString());
            Assert.All(parent.GetProperty("slots").EnumerateArray().Skip(1), slot => Assert.Equal("Upcoming", slot.GetProperty("status").GetString()));
            Assert.DoesNotContain(seeded.SlotIds[0], SlotIds(parent));
        }

        using var pastResponse = await _client.GetAsync($"/v1/bookings/past?roomId={roomId}&userId={userId}");
        using var pastDocument = await ReadBookingListAsync(pastResponse);
        var pastParent = Assert.Single(pastDocument.RootElement.EnumerateArray());
        AssertBooking(
            pastParent, seeded.BookingId, roomId, ListReadTestScope.RoomName(roomId), userId, "RIVA-5 Mid-span User",
            start, end, createdAt, "InProgress");
        AssertBookingSlot(
            Assert.Single(pastParent.GetProperty("slots").EnumerateArray()),
            seeded.SlotIds[0], start, currentDay, "Past");
        Assert.Empty(SlotIds(pastParent).Intersect(seeded.SlotIds.Skip(1)));
    }

    /// <summary>
    /// Verifies active-user isolation across rooms and user-filtered past isolation with opposite deterministic directions.
    /// </summary>
    /// <returns>A task representing the asynchronous user-route and past-user test.</returns>
    [Fact]
    public async Task User_views_include_only_that_users_slots_across_rooms_and_exclude_other_users()
    {
        var roomA = await _scope.CreateRoomAsync();
        var roomB = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Selected User");
        var otherUserId = await _scope.CreateUserAsync("RIVA-5 Other User");
        var inProgress = await _scope.SeedBookingAsync(roomA, userId, Now.AddHours(-1), Now.AddHours(1));
        var upcoming = await _scope.SeedBookingAsync(roomB, userId, Now.AddDays(2), Now.AddDays(2).AddHours(1));
        var earlierPast = await _scope.SeedBookingAsync(roomA, userId, Now.AddDays(-4), Now.AddDays(-4).AddHours(1));
        var laterPast = await _scope.SeedBookingAsync(roomB, userId, Now.AddDays(-2), Now.AddDays(-2).AddHours(1));
        var other = await _scope.SeedBookingAsync(roomB, otherUserId, Now.AddDays(3), Now.AddDays(3).AddHours(1));

        using (var response = await _client.GetAsync($"/v1/users/{userId}/bookings"))
        using (var document = await ReadBookingListAsync(response))
        {
            var parents = document.RootElement.EnumerateArray().ToArray();
            Assert.Equal(new[] { inProgress.BookingId, upcoming.BookingId }, Ids(parents));
            Assert.DoesNotContain(other.BookingId, Ids(parents));
            Assert.DoesNotContain(earlierPast.BookingId, Ids(parents));
            Assert.DoesNotContain(laterPast.BookingId, Ids(parents));
            Assert.Equal("InProgress", parents[0].GetProperty("status").GetString());
            AssertBookingSlot(
                Assert.Single(parents[0].GetProperty("slots").EnumerateArray()),
                inProgress.SlotIds[1], Now, Now.AddHours(1), "InProgress");
        }

        using var pastResponse = await _client.GetAsync($"/v1/bookings/past?userId={userId}");
        using var pastDocument = await ReadBookingListAsync(pastResponse);
        var pastParents = pastDocument.RootElement.EnumerateArray().ToArray();
        Assert.Equal(
            new[] { inProgress.BookingId, laterPast.BookingId, earlierPast.BookingId },
            Ids(pastParents));
        Assert.Equal("InProgress", pastParents[0].GetProperty("status").GetString());
        AssertBookingSlot(
            Assert.Single(pastParents[0].GetProperty("slots").EnumerateArray()),
            inProgress.SlotIds[0], Now.AddHours(-1), Now, "Past");
    }

    /// <summary>
    /// Verifies every past filter independently and in combination, exact subsets, descending order, and valid no-match arrays.
    /// </summary>
    /// <returns>A task representing the asynchronous combinable-filter test.</returns>
    [Fact]
    public async Task Past_filters_combine_with_and_semantics_and_return_exact_descending_subsets()
    {
        var roomA = await _scope.CreateRoomAsync();
        var roomB = await _scope.CreateRoomAsync();
        var userA = await _scope.CreateUserAsync("RIVA-5 Past A");
        var userB = await _scope.CreateUserAsync("RIVA-5 Past B");
        var firstStart = Now.AddDays(-5).AddHours(8);
        var first = await _scope.SeedBookingAsync(roomA, userA, firstStart, firstStart.AddHours(1));
        var secondStart = Now.AddDays(-4).AddHours(8);
        var second = await _scope.SeedBookingAsync(roomA, userB, secondStart, secondStart.AddHours(1));
        var thirdStart = Now.AddDays(-5).AddHours(10);
        var third = await _scope.SeedBookingAsync(roomB, userA, thirdStart, thirdStart.AddHours(1));

        await AssertPastIdsAsync(
            $"/v1/bookings/past",
            new[] { roomA, roomB },
            second.BookingId, third.BookingId, first.BookingId);
        await AssertPastIdsAsync(
            $"/v1/bookings/past?roomId={roomA}", new[] { roomA, roomB }, second.BookingId, first.BookingId);
        await AssertPastIdsAsync(
            $"/v1/bookings/past?userId={userA}", new[] { roomA, roomB }, third.BookingId, first.BookingId);
        await AssertPastIdsAsync(
            $"/v1/bookings/past?date={firstStart:yyyy-MM-dd}", new[] { roomA, roomB }, third.BookingId, first.BookingId);

        using var combinedResponse = await _client.GetAsync(
            $"/v1/bookings/past?roomId={roomA}&userId={userA}&date={firstStart:yyyy-MM-dd}");
        using var combinedDocument = await ReadBookingListAsync(combinedResponse);
        var combinedParent = Assert.Single(combinedDocument.RootElement.EnumerateArray());
        Assert.Equal(first.BookingId, Id(combinedParent));
        Assert.Equal(first.SlotIds, SlotIds(combinedParent));

        using var noMatchResponse = await _client.GetAsync(
            $"/v1/bookings/past?roomId={roomA}&userId={userA}&date={Now.AddDays(-30):yyyy-MM-dd}");
        await AssertEmptyBookingListAsync(noMatchResponse);
    }

    /// <summary>
    /// Verifies fully cancelled parents and individually cancelled children are excluded from all lists but retained and exposed by GET-by-ID.
    /// </summary>
    /// <returns>A task representing the asynchronous cancellation and regression test.</returns>
    [Fact]
    public async Task Cancellation_exclusion_is_defensive_and_get_by_id_remains_unfiltered()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Cancellation User");
        var fully = await _scope.SeedBookingAsync(
            roomId, userId, Now.AddDays(-1).AddHours(13), Now.AddDays(1).AddHours(13),
            parentCancelledAtUtc: Now.AddDays(-3));
        var partialStart = Now.AddDays(-2).AddHours(10);
        var partialEnd = Now.AddDays(1).AddHours(10);
        DateTimeOffset?[] cancellation =
        [
            null,
            Now.AddDays(-2),
            null,
            Now.AddDays(-1)
        ];
        var partial = await _scope.SeedBookingAsync(
            roomId, userId, partialStart, partialEnd,
            slotCancellation: cancellation);

        foreach (var path in ActiveListPaths(roomId, userId))
        {
            using var response = await _client.GetAsync(path);
            using var document = await ReadBookingListAsync(response);
            var parent = Assert.Single(Owned(document.RootElement, roomId));
            Assert.Equal(partial.BookingId, Id(parent));
            Assert.Equal(new[] { partial.SlotIds[2] }, SlotIds(parent));
        }

        using (var response = await _client.GetAsync($"/v1/bookings/past?roomId={roomId}&userId={userId}"))
        using (var document = await ReadBookingListAsync(response))
        {
            var parent = Assert.Single(document.RootElement.EnumerateArray());
            Assert.Equal(partial.BookingId, Id(parent));
            Assert.Equal(new[] { partial.SlotIds[0] }, SlotIds(parent));
        }

        var fullyPersisted = await _scope.GetPersistedSlotsAsync(fully.BookingId);
        Assert.Equal(3, fullyPersisted.Length);
        Assert.All(fullyPersisted, slot => Assert.NotNull(slot.CancelledAtUtc));
        Assert.NotNull(await _scope.GetParentCancellationAsync(fully.BookingId));
        var partialPersisted = await _scope.GetPersistedSlotsAsync(partial.BookingId);
        Assert.Equal(4, partialPersisted.Length);
        Assert.Null(await _scope.GetParentCancellationAsync(partial.BookingId));

        using (var response = await _client.GetAsync($"/v1/bookings/{fully.BookingId}"))
        using (var document = await ReadJsonAsync(response))
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("Cancelled", document.RootElement.GetProperty("status").GetString());
            Assert.Equal(fully.SlotIds, SlotIds(document.RootElement));
            Assert.All(document.RootElement.GetProperty("slots").EnumerateArray(), slot => Assert.Equal("Cancelled", slot.GetProperty("status").GetString()));
        }

        using var partialResponse = await _client.GetAsync($"/v1/bookings/{partial.BookingId}");
        using var partialDocument = await ReadJsonAsync(partialResponse);
        Assert.Equal(HttpStatusCode.OK, partialResponse.StatusCode);
        Assert.Equal(partial.SlotIds, SlotIds(partialDocument.RootElement));
        Assert.Equal(
            new[] { "Past", "Cancelled", "InProgress", "Cancelled" },
            partialDocument.RootElement.GetProperty("slots").EnumerateArray().Select(slot => slot.GetProperty("status").GetString()).ToArray());
    }

    /// <summary>
    /// Verifies cancelling all trailing children cannot keep an elapsed parent active through its original future end timestamp.
    /// </summary>
    /// <returns>A task representing the asynchronous remaining-slot classification test.</returns>
    [Fact]
    public async Task Cancelled_trailing_slots_do_not_keep_elapsed_parent_active()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Trailing Cancellation User");
        var start = Now.AddDays(-2).AddHours(10);
        var end = Now.AddDays(2).AddHours(10);
        DateTimeOffset?[] cancellation = [null, null, Now.AddDays(-2), Now.AddDays(-2), Now.AddDays(-2)];
        var seeded = await _scope.SeedBookingAsync(roomId, userId, start, end, slotCancellation: cancellation);

        foreach (var path in ActiveListPaths(roomId, userId, includeRoomFilterOnAll: true))
        {
            using var response = await _client.GetAsync(path);
            await AssertEmptyBookingListAsync(response);
        }

        using var pastResponse = await _client.GetAsync($"/v1/bookings/past?roomId={roomId}");
        using var pastDocument = await ReadBookingListAsync(pastResponse);
        var parent = Assert.Single(pastDocument.RootElement.EnumerateArray());
        Assert.Equal(seeded.BookingId, Id(parent));
        Assert.Equal("InProgress", parent.GetProperty("status").GetString());
        Assert.Equal(new[] { seeded.SlotIds[1], seeded.SlotIds[0] }, SlotIds(parent));
    }

    /// <summary>
    /// Verifies original-parent ordering, booking-ID tie-breakers, child direction, and unchanged ascending GET-by-ID children.
    /// </summary>
    /// <returns>A task representing the asynchronous active/past ordering test.</returns>
    [Fact]
    public async Task Active_and_past_ordering_include_parent_id_ties_and_direction_aware_children()
    {
        var rooms = new[] { await _scope.CreateRoomAsync(), await _scope.CreateRoomAsync(), await _scope.CreateRoomAsync() };
        var userId = await _scope.CreateUserAsync("RIVA-5 Ordering User");
        var midspanId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1");
        var tieLowId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2");
        var tieHighId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3");
        var inProgressId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4");
        var midspan = await _scope.SeedBookingAsync(rooms[0], userId, Now.AddDays(-10), Now.AddDays(3), bookingId: midspanId);
        var inProgress = await _scope.SeedBookingAsync(rooms[1], userId, Now.AddHours(-1), Now.AddHours(1), bookingId: inProgressId);
        _ = await _scope.SeedBookingAsync(rooms[1], userId, Now.AddDays(2), Now.AddDays(2).AddHours(1), bookingId: tieLowId);
        _ = await _scope.SeedBookingAsync(rooms[2], userId, Now.AddDays(2), Now.AddDays(2).AddHours(1), bookingId: tieHighId);

        using (var response = await _client.GetAsync("/v1/bookings"))
        using (var document = await ReadBookingListAsync(response))
        {
            var owned = Owned(document.RootElement, rooms);
            // Original parent starts put midspan before inProgress even though both have an active child starting at Now.
            Assert.Equal(new[] { midspanId, inProgressId, tieLowId, tieHighId }, Ids(owned));
            Assert.Equal(midspan.SlotIds.Skip(10), SlotIds(owned[0]));
            Assert.Equal(new[] { inProgress.SlotIds[1] }, SlotIds(owned[1]));
        }

        var pastLowId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1");
        var pastHighId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2");
        var recentId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3");
        _ = await _scope.SeedBookingAsync(rooms[1], userId, Now.AddDays(-6), Now.AddDays(-6).AddHours(1), bookingId: pastLowId);
        _ = await _scope.SeedBookingAsync(rooms[2], userId, Now.AddDays(-6), Now.AddDays(-6).AddHours(1), bookingId: pastHighId);
        var recent = await _scope.SeedBookingAsync(rooms[2], userId, Now.AddDays(-4), Now.AddDays(-2), bookingId: recentId);

        using (var response = await _client.GetAsync("/v1/bookings/past"))
        using (var document = await ReadBookingListAsync(response))
        {
            var owned = Owned(document.RootElement, rooms);
            // Original parent starts put the midnight-crossing InProgress booking first and midspan last.
            Assert.Equal(new[] { inProgressId, recentId, pastHighId, pastLowId, midspanId }, Ids(owned));
            Assert.Equal("InProgress", owned[0].GetProperty("status").GetString());
            AssertBookingSlot(
                Assert.Single(owned[0].GetProperty("slots").EnumerateArray()),
                inProgress.SlotIds[0], Now.AddHours(-1), Now, "Past");
            Assert.Equal(recent.SlotIds.Reverse(), SlotIds(owned[1]));
            Assert.Equal(midspan.SlotIds.Take(10).Reverse(), SlotIds(owned[4]));
        }

        using var getResponse = await _client.GetAsync($"/v1/bookings/{recentId}");
        using var getDocument = await ReadJsonAsync(getResponse);
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        Assert.Equal(recent.SlotIds, SlotIds(getDocument.RootElement));
    }

    /// <summary>
    /// Produces the cartesian product of date-capable routes and invalid date inputs for strict 400 validation tests.
    /// </summary>
    /// <returns>Route kind and invalid date string pairs.</returns>
    public static IEnumerable<object[]> InvalidDateRouteCases()
    {
        string[] routeKinds = ["all", "room", "past"];
        string[] invalidDates = ["2026-02-30", "not-a-date", "2026-2-03", "02/03/2026", "2026-12-16T10:00:00Z", ""];
        foreach (var routeKind in routeKinds)
        {
            foreach (var invalidDate in invalidDates)
            {
                yield return [routeKind, invalidDate];
            }
        }
    }

    /// <summary>
    /// Verifies exact YYYY-MM-DD grammar and real calendar validation on every date-capable list route.
    /// </summary>
    /// <param name="routeKind">All-rooms, room-scoped, or past route.</param>
    /// <param name="date">Malformed, empty, non-contract, timestamp, or impossible supplied date.</param>
    /// <returns>A task representing the asynchronous RFC 7807 validation assertion.</returns>
    [Theory]
    [MemberData(nameof(InvalidDateRouteCases))]
    public async Task Invalid_dates_return_400_problem_details_on_every_applicable_route(string routeKind, string date)
    {
        var roomId = routeKind == "room" ? await _scope.CreateRoomAsync() : Guid.NewGuid();
        var path = routeKind switch
        {
            "all" => $"/v1/bookings?date={Uri.EscapeDataString(date)}",
            "room" => $"/v1/rooms/{roomId}/bookings?date={Uri.EscapeDataString(date)}",
            "past" => $"/v1/bookings/past?date={Uri.EscapeDataString(date)}",
            _ => throw new ArgumentOutOfRangeException(nameof(routeKind))
        };
        var instance = path.Split('?')[0];

        using var response = await _client.GetAsync(path);

        await AssertBadRequestProblemAsync(response, instance);
    }

    /// <summary>
    /// Verifies malformed, explicitly empty query, and all-zero route/query GUIDs return 400 rather than omitted filters or lookups.
    /// </summary>
    /// <param name="routeKind">Route and GUID parameter combination under test.</param>
    /// <param name="rawId">Malformed, empty, or all-zero GUID text.</param>
    /// <returns>A task representing the asynchronous RFC 7807 GUID validation assertion.</returns>
    [Theory]
    [InlineData("all-room", "not-a-guid")]
    [InlineData("all-room", "")]
    [InlineData("all-room", "00000000-0000-0000-0000-000000000000")]
    [InlineData("room", "not-a-guid")]
    [InlineData("room", "00000000-0000-0000-0000-000000000000")]
    [InlineData("user", "not-a-guid")]
    [InlineData("user", "00000000-0000-0000-0000-000000000000")]
    [InlineData("past-room", "not-a-guid")]
    [InlineData("past-room", "")]
    [InlineData("past-room", "00000000-0000-0000-0000-000000000000")]
    [InlineData("past-user", "not-a-guid")]
    [InlineData("past-user", "")]
    [InlineData("past-user", "00000000-0000-0000-0000-000000000000")]
    public async Task Invalid_guids_return_400_problem_details_on_every_applicable_route(string routeKind, string rawId)
    {
        var encoded = Uri.EscapeDataString(rawId);
        var path = routeKind switch
        {
            "all-room" => $"/v1/bookings?roomId={encoded}",
            "room" => $"/v1/rooms/{encoded}/bookings",
            "user" => $"/v1/users/{encoded}/bookings",
            "past-room" => $"/v1/bookings/past?roomId={encoded}",
            "past-user" => $"/v1/bookings/past?userId={encoded}",
            _ => throw new ArgumentOutOfRangeException(nameof(routeKind))
        };

        using var response = await _client.GetAsync(path);

        await AssertBadRequestProblemAsync(response, path.Split('?')[0]);
    }

    /// <summary>
    /// Verifies unknown rooms/users and inactive users return 404, including combined past filters that would otherwise be empty.
    /// </summary>
    /// <returns>A task representing the asynchronous reference-validation matrix.</returns>
    [Fact]
    public async Task Unknown_or_inactive_references_return_404_even_when_combined_filters_guarantee_no_matches()
    {
        var unknownRoom = Guid.NewGuid();
        var unknownUser = Guid.NewGuid();
        foreach (var (path, instance) in new[]
                 {
                     ($"/v1/bookings?roomId={unknownRoom}", "/v1/bookings"),
                     ($"/v1/rooms/{unknownRoom}/bookings", $"/v1/rooms/{unknownRoom}/bookings"),
                     ($"/v1/bookings/past?roomId={unknownRoom}", "/v1/bookings/past")
                 })
        {
            using var response = await _client.GetAsync(path);
            await AssertNotFoundProblemAsync(response, instance);
        }

        foreach (var (path, instance) in new[]
                 {
                     ($"/v1/users/{unknownUser}/bookings", $"/v1/users/{unknownUser}/bookings"),
                     ($"/v1/bookings/past?userId={unknownUser}", "/v1/bookings/past")
                 })
        {
            using var response = await _client.GetAsync(path);
            await AssertNotFoundProblemAsync(response, instance);
        }

        var knownRoom = await _scope.CreateRoomAsync();
        var knownUser = await _scope.CreateUserAsync("RIVA-5 Known Empty User");
        using (var response = await _client.GetAsync(
                   $"/v1/bookings/past?roomId={unknownRoom}&userId={knownUser}&date=2026-02-03"))
        {
            await AssertNotFoundProblemAsync(response, "/v1/bookings/past");
        }
        using (var response = await _client.GetAsync(
                   $"/v1/bookings/past?roomId={knownRoom}&userId={unknownUser}&date=2026-02-03"))
        {
            await AssertNotFoundProblemAsync(response, "/v1/bookings/past");
        }

        var inactiveUser = await _scope.CreateUserAsync("RIVA-5 Inactive User", active: false);
        using (var response = await _client.GetAsync($"/v1/users/{inactiveUser}/bookings"))
        {
            await AssertNotFoundProblemAsync(response, $"/v1/users/{inactiveUser}/bookings");
        }
        using (var response = await _client.GetAsync(
                   $"/v1/bookings/past?roomId={knownRoom}&userId={inactiveUser}&date=2026-02-03"))
        {
            await AssertNotFoundProblemAsync(response, "/v1/bookings/past");
        }
    }

    /// <summary>
    /// Verifies known empty references succeed with exact 200 [] responses on all four list routes.
    /// </summary>
    /// <returns>A task representing the asynchronous reference-before-empty test.</returns>
    [Fact]
    public async Task Known_empty_room_and_active_user_return_200_empty_array_after_reference_checks()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-5 Empty Active User");
        var paths = new[]
        {
            $"/v1/bookings?roomId={roomId}&date=2026-02-03",
            $"/v1/rooms/{roomId}/bookings?date=2026-02-03",
            $"/v1/users/{userId}/bookings",
            $"/v1/bookings/past?roomId={roomId}&userId={userId}&date=2026-02-03"
        };

        foreach (var path in paths)
        {
            using var response = await _client.GetAsync(path);
            await AssertEmptyBookingListAsync(response);
        }
    }

    /// <summary>
    /// Verifies all supplied past-filter syntax is validated before any unknown reference can trigger a lookup failure.
    /// </summary>
    /// <returns>A task representing the asynchronous validation-precedence test.</returns>
    [Fact]
    public async Task Past_validates_all_input_syntax_before_performing_reference_checks()
    {
        using (var response = await _client.GetAsync(
                   $"/v1/bookings/past?roomId={Guid.NewGuid()}&userId=not-a-guid"))
        {
            await AssertBadRequestProblemAsync(response, "/v1/bookings/past");
        }

        using var invalidDateResponse = await _client.GetAsync(
            $"/v1/bookings/past?roomId={Guid.NewGuid()}&userId={Guid.NewGuid()}&date=2026-02-30");
        await AssertBadRequestProblemAsync(invalidDateResponse, "/v1/bookings/past");
    }

    /// <summary>
    /// Disposes the HTTP client and removes only rows owned by this RIVA-5 scenario.
    /// </summary>
    /// <returns>A task representing reliable asynchronous cleanup.</returns>
    public async Task DisposeAsync()
    {
        try
        {
            await _scope.DisposeAsync();
        }
        finally
        {
            _client.Dispose();
        }
    }

    /// <summary>
    /// Asserts the owned subset of an unfiltered past response has exactly the expected descending parent IDs.
    /// </summary>
    /// <param name="path">Past endpoint with optional filters.</param>
    /// <param name="roomIds">Scope-owned room IDs used to exclude unrelated shared-database rows.</param>
    /// <param name="expectedIds">Expected parent IDs in response order.</param>
    /// <returns>A task representing the asynchronous request and assertions.</returns>
    private async Task AssertPastIdsAsync(string path, Guid[] roomIds, params Guid[] expectedIds)
    {
        using var response = await _client.GetAsync(path);
        using var document = await ReadBookingListAsync(response);
        Assert.Equal(expectedIds, Ids(Owned(document.RootElement, roomIds)));
    }

    /// <summary>
    /// Reduces an unfiltered list response to parents owned by this test's rooms.
    /// </summary>
    /// <param name="root">Successful JSON array root.</param>
    /// <param name="roomIds">Scope-owned room identifiers.</param>
    /// <returns>Matching parent elements in their original response order.</returns>
    private static JsonElement[] Owned(JsonElement root, params Guid[] roomIds)
    {
        var ownedRooms = roomIds.ToHashSet();
        return root.EnumerateArray().Where(item => ownedRooms.Contains(item.GetProperty("roomId").GetGuid())).ToArray();
    }

    /// <summary>
    /// Extracts parent IDs without reordering them.
    /// </summary>
    /// <param name="parents">Parent JSON elements.</param>
    /// <returns>Ordered booking identifiers.</returns>
    private static Guid[] Ids(IEnumerable<JsonElement> parents) => parents.Select(Id).ToArray();

    /// <summary>
    /// Extracts one parent booking ID.
    /// </summary>
    /// <param name="parent">Parent JSON object.</param>
    /// <returns>The parent booking identifier.</returns>
    private static Guid Id(JsonElement parent) => parent.GetProperty("bookingId").GetGuid();

    /// <summary>
    /// Returns the three active booking list routes for a test room and user.
    /// </summary>
    /// <param name="roomId">Test-owned room identifier.</param>
    /// <param name="userId">Test-owned active user identifier.</param>
    /// <param name="includeRoomFilterOnAll">When true, appends roomId to /v1/bookings.</param>
    /// <returns>All three active list route paths.</returns>
    private static string[] ActiveListPaths(Guid roomId, Guid userId, bool includeRoomFilterOnAll = false) =>
    [
        includeRoomFilterOnAll ? $"/v1/bookings?roomId={roomId}" : "/v1/bookings",
        $"/v1/rooms/{roomId}/bookings",
        $"/v1/users/{userId}/bookings"
    ];

    /// <summary>
    /// Extracts child IDs without imposing an order on the response.
    /// </summary>
    /// <param name="parent">Parent JSON object containing a slots array.</param>
    /// <returns>Child identifiers in actual response order.</returns>
    private static Guid[] SlotIds(JsonElement parent) =>
        parent.GetProperty("slots").EnumerateArray().Select(slot => slot.GetProperty("bookingSlotId").GetGuid()).ToArray();
}
