// File: BookingsEndpointTests.cs
// RIVA-4 HTTP integration tests for booking creation, retrieval, persistence, conflicts, validation, and lifecycle mapping.

using System.Net;
using System.Text;
using System.Text.Json;
using Dapper;
using RivaBookingService.Models;
using Xunit;
using static BookingServiceTest.ApiResponseAssertions;
using static BookingServiceTest.TestTimestamps;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class BookingsEndpointTests : IAsyncLifetime
{
    private readonly BookingApiFixture _fixture;
    private readonly HttpClient _client;
    private readonly List<Guid> _roomIds = [];

    /// <summary>
    /// Creates an isolated booking test using the shared real-PostgreSQL API and a client owned by this test instance.
    /// </summary>
    /// <param name="fixture">Collection-owned API factory and PostgreSQL fixture.</param>
    public BookingsEndpointTests(BookingApiFixture fixture)
    {
        _fixture = fixture;
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Completes synchronous xUnit initialization; all ordinary cases retain the factory's initial fake clock.
    /// </summary>
    /// <returns>A completed initialization task.</returns>
    public Task InitializeAsync() => Task.CompletedTask;

    /// <summary>
    /// Verifies single-day creation, the exact relative Location header, the complete response contract, and Location dereference.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Fact]
    public async Task Create_returns_201_exact_location_and_get_returns_the_same_persisted_booking()
    {
        var roomId = await CreateRoomAsync();
        var start = Utc(2026, 12, 16, 10, 0);
        var end = Utc(2026, 12, 16, 11, 0);

        using var createResponse = await PostBookingAsync(roomId, start, end);
        using var created = await ReadCreatedBookingAsync(
            createResponse, roomId, start, end, (start, end));

        var bookingId = created.RootElement.GetProperty("bookingId").GetGuid();
        var createdSlotId = created.RootElement.GetProperty("slots")[0].GetProperty("bookingSlotId").GetGuid();
        Assert.Equal($"/v1/bookings/{bookingId}", createResponse.Headers.Location?.OriginalString);

        using var getResponse = await _client.GetAsync(createResponse.Headers.Location);
        using var retrieved = await ReadOkBookingAsync(
            getResponse, bookingId, roomId, start, end, (start, end));

        Assert.Equal("Alice", retrieved.RootElement.GetProperty("bookedByUserName").GetString());
        Assert.Equal(RoomName(roomId), retrieved.RootElement.GetProperty("roomName").GetString());
        Assert.Equal(createdSlotId, retrieved.RootElement.GetProperty("slots")[0].GetProperty("bookingSlotId").GetGuid());
        Assert.Equal(
            created.RootElement.GetProperty("createdAtUtc").GetString(),
            retrieved.RootElement.GetProperty("createdAtUtc").GetString());

        var persistedSlots = await GetSlotsAsync(bookingId);
        var persistedSlot = Assert.Single(persistedSlots);
        Assert.Equal(createdSlotId, persistedSlot.BookingSlotId);
        Assert.Null(persistedSlot.CancelledAtUtc);
    }

    /// <summary>
    /// Verifies half-open adjacency in one room and identical occupied windows in different rooms are all accepted.
    /// </summary>
    /// <returns>A task representing the asynchronous creation test.</returns>
    [Fact]
    public async Task Adjacent_same_room_and_identical_windows_in_different_rooms_succeed()
    {
        var firstRoomId = await CreateRoomAsync();
        var secondRoomId = await CreateRoomAsync();
        var start = Utc(2026, 12, 16, 10, 0);
        var middle = Utc(2026, 12, 16, 11, 0);
        var end = Utc(2026, 12, 16, 12, 0);

        await CreateBookingAsync(firstRoomId, start, middle);
        await CreateBookingAsync(firstRoomId, middle, end);
        await CreateBookingAsync(secondRoomId, start, middle);

        Assert.Equal((3L, 3L), await GetRowCountsAsync(firstRoomId, secondRoomId));
    }

    /// <summary>
    /// Verifies an end exactly at UTC midnight creates one December 16 child and no empty December 17 child.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP and direct-SQL test.</returns>
    [Fact]
    public async Task End_at_midnight_persists_only_the_occupied_utc_date()
    {
        var roomId = await CreateRoomAsync();
        var start = Utc(2026, 12, 16, 23, 0);
        var end = Utc(2026, 12, 17, 0, 0);

        using var response = await PostBookingAsync(roomId, start, end);
        using var created = await ReadCreatedBookingAsync(response, roomId, start, end, (start, end));
        var bookingId = created.RootElement.GetProperty("bookingId").GetGuid();

        var december16Count = await GetSlotCountForDateAsync(bookingId, new DateOnly(2026, 12, 16));
        var december17Count = await GetSlotCountForDateAsync(bookingId, new DateOnly(2026, 12, 17));

        Assert.Equal(1L, december16Count);
        Assert.Equal(0L, december17Count);
    }

    /// <summary>
    /// Verifies every active same-room overlap shape returns all occupied window data without identity and persists no new rows.
    /// </summary>
    /// <param name="requestedStart">Overlapping request's inclusive UTC start.</param>
    /// <param name="requestedEnd">Overlapping request's exclusive UTC end.</param>
    /// <returns>A task representing the asynchronous conflict and rollback test.</returns>
    [Theory]
    [InlineData("2026-12-16T10:00:00Z", "2026-12-16T11:00:00Z")]
    [InlineData("2026-12-16T09:30:00Z", "2026-12-16T10:30:00Z")]
    [InlineData("2026-12-16T10:30:00Z", "2026-12-16T11:30:00Z")]
    [InlineData("2026-12-16T10:15:00Z", "2026-12-16T10:45:00Z")]
    [InlineData("2026-12-16T09:00:00Z", "2026-12-16T12:00:00Z")]
    public async Task Every_overlap_shape_returns_privacy_safe_conflict_and_no_new_rows(
        string requestedStart,
        string requestedEnd)
    {
        var roomId = await CreateRoomAsync();
        var occupiedStart = Utc(2026, 12, 16, 10, 0);
        var occupiedEnd = Utc(2026, 12, 16, 11, 0);
        await CreateBookingAsync(roomId, occupiedStart, occupiedEnd);
        var before = await GetRowCountsAsync(roomId);

        using var response = await PostRawBookingAsync(
            roomId.ToString(), SeedTestData.AliceId.ToString(), requestedStart, requestedEnd);

        await AssertConflictAsync(response, (occupiedStart, occupiedEnd));
        Assert.Equal(before, await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies a three-day parent persists exactly three ordered contiguous daily slots and accepts an adjacent tail booking.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP and direct-SQL test.</returns>
    [Fact]
    public async Task Multi_day_creation_persists_three_ordered_contiguous_slots_and_allows_adjacent_tail()
    {
        var roomId = await CreateRoomAsync();
        var start = Utc(2026, 12, 16, 10, 0);
        var end = Utc(2026, 12, 18, 14, 0);
        (DateTimeOffset Start, DateTimeOffset End)[] expectedSlots =
        [
            (start, Utc(2026, 12, 17, 0, 0)),
            (Utc(2026, 12, 17, 0, 0), Utc(2026, 12, 18, 0, 0)),
            (Utc(2026, 12, 18, 0, 0), end)
        ];

        using var response = await PostBookingAsync(roomId, start, end);
        using var created = await ReadCreatedBookingAsync(response, roomId, start, end, expectedSlots);
        var bookingId = created.RootElement.GetProperty("bookingId").GetGuid();

        Assert.Equal((1L, 3L), await GetRowCountsAsync(roomId));
        var persistedSlots = await GetSlotsAsync(bookingId);
        AssertSlots(persistedSlots, expectedSlots);
        Assert.Equal(
            created.RootElement.GetProperty("slots").EnumerateArray()
                .Select(slot => slot.GetProperty("bookingSlotId").GetGuid()),
            persistedSlots.Select(slot => slot.BookingSlotId));

        var parent = await GetParentAsync(bookingId);
        Assert.NotNull(parent);
        Assert.Equal(start, parent.BookingStartUtc);
        Assert.Equal(end, parent.BookingEndUtc);
        Assert.Null(parent.CancelledAtUtc);

        await CreateBookingAsync(roomId, end, Utc(2026, 12, 18, 15, 0));
        Assert.Equal((2L, 4L), await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies a multi-day booking ending at 2026-12-19T00:00:00Z persists exactly 3 slots with zero Dec 19 rows,
    /// while extending by 15 minutes to 2026-12-19T00:15:00Z introduces a 4th slot on Dec 19.
    /// </summary>
    /// <returns>A task representing the asynchronous multi-day midnight boundary test.</returns>
    [Fact]
    public async Task Multi_day_midnight_end_persists_three_slots_while_fifteen_minutes_past_midnight_persists_fourth_slot()
    {
        var start = Utc(2026, 12, 16, 10, 0);
        var midnightEnd = Utc(2026, 12, 19, 0, 0);
        var pastMidnightEnd = Utc(2026, 12, 19, 0, 15);

        var threeDayRoomId = await CreateRoomAsync();
        (DateTimeOffset Start, DateTimeOffset End)[] expectedThreeSlots =
        [
            (start, Utc(2026, 12, 17, 0, 0)),
            (Utc(2026, 12, 17, 0, 0), Utc(2026, 12, 18, 0, 0)),
            (Utc(2026, 12, 18, 0, 0), midnightEnd)
        ];

        using (var response = await PostBookingAsync(threeDayRoomId, start, midnightEnd))
        using (var created = await ReadCreatedBookingAsync(response, threeDayRoomId, start, midnightEnd, expectedThreeSlots))
        {
            var bookingId = created.RootElement.GetProperty("bookingId").GetGuid();
            Assert.Equal((1L, 3L), await GetRowCountsAsync(threeDayRoomId));
            AssertSlots(await GetSlotsAsync(bookingId), expectedThreeSlots);
            Assert.Equal(0L, await GetSlotCountForDateAsync(bookingId, new DateOnly(2026, 12, 19)));
        }

        var fourDayRoomId = await CreateRoomAsync();
        (DateTimeOffset Start, DateTimeOffset End)[] expectedFourSlots =
        [
            (start, Utc(2026, 12, 17, 0, 0)),
            (Utc(2026, 12, 17, 0, 0), Utc(2026, 12, 18, 0, 0)),
            (Utc(2026, 12, 18, 0, 0), midnightEnd),
            (midnightEnd, pastMidnightEnd)
        ];

        using (var response = await PostBookingAsync(fourDayRoomId, start, pastMidnightEnd))
        using (var created = await ReadCreatedBookingAsync(response, fourDayRoomId, start, pastMidnightEnd, expectedFourSlots))
        {
            var bookingId = created.RootElement.GetProperty("bookingId").GetGuid();
            Assert.Equal((1L, 4L), await GetRowCountsAsync(fourDayRoomId));
            AssertSlots(await GetSlotsAsync(bookingId), expectedFourSlots);
            Assert.Equal(1L, await GetSlotCountForDateAsync(bookingId, new DateOnly(2026, 12, 19)));
        }
    }

    /// <summary>
    /// Verifies a conflict on the first, middle, or last day of a 3-slot span (Dec 16, 17, 18) rolls back the entire booking.
    /// </summary>
    /// <param name="conflictDay">December day containing the pre-existing 15-minute booking.</param>
    /// <returns>A task representing the asynchronous rollback test.</returns>
    [Theory]
    [InlineData(16)]
    [InlineData(17)]
    [InlineData(18)]
    public async Task Conflict_on_any_day_rolls_back_the_entire_multi_day_booking(int conflictDay)
    {
        var roomId = await CreateRoomAsync();
        var occupiedStart = Utc(2026, 12, conflictDay, 12, 0);
        var occupiedEnd = occupiedStart.AddMinutes(15);
        await CreateBookingAsync(roomId, occupiedStart, occupiedEnd);
        var before = await GetRowCountsAsync(roomId);

        using var response = await PostBookingAsync(
            roomId,
            Utc(2026, 12, 16, 10, 0),
            Utc(2026, 12, 19, 0, 0));

        await AssertConflictAsync(response, (occupiedStart, occupiedEnd));
        var after = await GetRowCountsAsync(roomId);
        Assert.Equal(before, after);
        Assert.Equal(1L, after.Parents);
        Assert.Equal(1L, after.Slots);
    }

    /// <summary>
    /// Verifies one failed multi-day request reports both occupied windows in deterministic order without user identity or partial persistence.
    /// </summary>
    /// <returns>A task representing the asynchronous multi-conflict test.</returns>
    [Fact]
    public async Task Multi_day_conflict_returns_all_occupied_windows_in_order_and_persists_nothing_new()
    {
        var roomId = await CreateRoomAsync();
        var firstStart = Utc(2026, 12, 16, 10, 0);
        var firstEnd = Utc(2026, 12, 16, 11, 0);
        var secondStart = Utc(2026, 12, 17, 14, 0);
        var secondEnd = Utc(2026, 12, 17, 15, 0);
        await CreateBookingAsync(roomId, firstStart, firstEnd);
        await CreateBookingAsync(roomId, secondStart, secondEnd);
        var before = await GetRowCountsAsync(roomId);

        using var response = await PostBookingAsync(
            roomId,
            Utc(2026, 12, 16, 9, 0),
            Utc(2026, 12, 17, 16, 0));

        await AssertConflictAsync(response, (firstStart, firstEnd), (secondStart, secondEnd));
        Assert.Equal(before, await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies offset-less, nonzero-offset, and +00:00 timestamps fail strict JSON binding as ProblemDetails, not server errors.
    /// </summary>
    /// <param name="start">Raw request start timestamp string.</param>
    /// <param name="end">Raw request end timestamp string.</param>
    /// <returns>A task representing the asynchronous validation test.</returns>
    [Theory]
    [InlineData("2026-12-16T10:00:00", "2026-12-16T11:00:00Z")]
    [InlineData("2026-12-16T10:00:00Z", "2026-12-16T11:00:00")]
    [InlineData("2026-12-16T10:00:00-07:00", "2026-12-16T18:00:00Z")]
    [InlineData("2026-12-16T10:00:00+02:00", "2026-12-16T11:00:00Z")]
    [InlineData("2026-12-16T10:00:00+00:00", "2026-12-16T11:00:00Z")]
    [InlineData("2026-12-16T10:00:00Z", "2026-12-16T11:00:00+00:00")]
    public async Task Non_strict_utc_timestamp_syntax_returns_400_problem_details(string start, string end)
    {
        var roomId = await CreateRoomAsync();

        using var response = await PostRawBookingAsync(
            roomId.ToString(), SeedTestData.AliceId.ToString(), start, end);

        await AssertBadRequestProblemAsync(response, "/v1/bookings");
        Assert.Equal((0L, 0L), await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies off-grid minutes, seconds, and fractional seconds at either endpoint return 400 and create no rows.
    /// </summary>
    /// <param name="start">Raw request start timestamp string.</param>
    /// <param name="end">Raw request end timestamp string.</param>
    /// <returns>A task representing the asynchronous validation test.</returns>
    [Theory]
    [InlineData("2026-12-16T10:07:00Z", "2026-12-16T11:00:00Z")]
    [InlineData("2026-12-16T10:00:00Z", "2026-12-16T11:07:00Z")]
    [InlineData("2026-12-16T10:00:30Z", "2026-12-16T11:00:00Z")]
    [InlineData("2026-12-16T10:00:00Z", "2026-12-16T11:00:30Z")]
    [InlineData("2026-12-16T10:00:00.500Z", "2026-12-16T11:00:00Z")]
    [InlineData("2026-12-16T10:00:00Z", "2026-12-16T11:00:00.500Z")]
    public async Task Off_grid_or_subminute_precision_returns_400_and_no_rows(string start, string end)
    {
        var roomId = await CreateRoomAsync();

        using var response = await PostRawBookingAsync(
            roomId.ToString(), SeedTestData.AliceId.ToString(), start, end);

        await AssertBadRequestProblemAsync(response, "/v1/bookings");
        Assert.Equal((0L, 0L), await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies duration failures preserve the required minimum-duration and separate-booking advice in ProblemDetails detail.
    /// </summary>
    /// <param name="end">Invalid request end timestamp.</param>
    /// <param name="expectedDetail">Required caller-facing detail substring.</param>
    /// <returns>A task representing the asynchronous validation test.</returns>
    [Theory]
    [InlineData("2026-12-16T10:10:00Z", "at least 15 minutes")]
    [InlineData("2026-12-30T10:15:00Z", "separate booking")]
    public async Task Duration_violations_return_400_with_locked_advice(string end, string expectedDetail)
    {
        var roomId = await CreateRoomAsync();

        using var response = await PostRawBookingAsync(
            roomId.ToString(), SeedTestData.AliceId.ToString(), "2026-12-16T10:00:00Z", end);

        await AssertBadRequestWithDetailAsync(response, expectedDetail);
        Assert.Equal((0L, 0L), await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies exactly-now, past, zero-length, and reversed intervals return 400 and persist no rows.
    /// </summary>
    /// <param name="start">Invalid inclusive start timestamp.</param>
    /// <param name="end">Invalid exclusive end timestamp.</param>
    /// <returns>A task representing the asynchronous validation test.</returns>
    [Theory]
    [InlineData("2026-01-01T00:00:00Z", "2026-01-01T00:15:00Z")]
    [InlineData("2025-12-31T23:45:00Z", "2026-01-01T00:00:00Z")]
    [InlineData("2026-12-16T10:00:00Z", "2026-12-16T10:00:00Z")]
    [InlineData("2026-12-16T11:00:00Z", "2026-12-16T10:00:00Z")]
    public async Task Past_now_zero_length_and_reversed_ranges_return_400(string start, string end)
    {
        var roomId = await CreateRoomAsync();

        using var response = await PostRawBookingAsync(
            roomId.ToString(), SeedTestData.AliceId.ToString(), start, end);

        await AssertBadRequestProblemAsync(response, "/v1/bookings");
        Assert.Equal((0L, 0L), await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies empty and malformed room/user GUIDs in request bodies produce 400 ProblemDetails and no database writes.
    /// </summary>
    /// <param name="roomId">Raw room GUID JSON string value.</param>
    /// <param name="userId">Raw user GUID JSON string value.</param>
    /// <returns>A task representing the asynchronous validation test.</returns>
    [Theory]
    [InlineData("00000000-0000-0000-0000-000000000000", "20000000-0000-0000-0000-000000000001")]
    [InlineData("ROOM_ID", "00000000-0000-0000-0000-000000000000")]
    [InlineData("not-a-guid", "20000000-0000-0000-0000-000000000001")]
    [InlineData("ROOM_ID", "not-a-guid")]
    public async Task Empty_or_malformed_request_guids_return_400(string roomId, string userId)
    {
        var actualRoomId = await CreateRoomAsync();
        var effectiveRoomId = roomId == "ROOM_ID" ? actualRoomId.ToString() : roomId;

        using var response = await PostRawBookingAsync(
            effectiveRoomId,
            userId,
            "2026-12-16T10:00:00Z",
            "2026-12-16T11:00:00Z");

        await AssertBadRequestProblemAsync(response, "/v1/bookings");
        Assert.Equal((0L, 0L), await GetRowCountsAsync(actualRoomId));
    }

    /// <summary>
    /// Verifies empty and malformed GET booking route GUIDs produce RFC 7807 400 responses.
    /// </summary>
    /// <param name="routeId">Empty or malformed route GUID segment.</param>
    /// <returns>A task representing the asynchronous route-validation test.</returns>
    [Theory]
    [InlineData("00000000-0000-0000-0000-000000000000")]
    [InlineData("not-a-guid")]
    public async Task Empty_or_malformed_get_booking_id_returns_400(string routeId)
    {
        using var response = await _client.GetAsync($"/v1/bookings/{routeId}");

        await AssertBadRequestProblemAsync(response, $"/v1/bookings/{routeId}");
    }

    /// <summary>
    /// Verifies exact 15-minute and exact 14-day requests are valid and return their full ascending slot collections.
    /// </summary>
    /// <returns>A task representing the asynchronous duration-boundary test.</returns>
    [Fact]
    public async Task Exact_minimum_and_maximum_durations_are_accepted()
    {
        var minimumRoomId = await CreateRoomAsync();
        var minimumStart = Utc(2026, 12, 16, 10, 0);
        var minimumEnd = minimumStart.AddMinutes(15);
        await CreateBookingAsync(minimumRoomId, minimumStart, minimumEnd);

        var maximumRoomId = await CreateRoomAsync();
        var maximumStart = Utc(2026, 12, 16, 0, 0);
        var maximumEnd = maximumStart.AddDays(14);
        var maximumSlots = Enumerable.Range(0, 14)
            .Select(index => (Start: maximumStart.AddDays(index), End: maximumStart.AddDays(index + 1)))
            .ToArray();

        using var response = await PostBookingAsync(maximumRoomId, maximumStart, maximumEnd);
        using var created = await ReadCreatedBookingAsync(
            response, maximumRoomId, maximumStart, maximumEnd, maximumSlots);

        Assert.Equal(14, created.RootElement.GetProperty("slots").GetArrayLength());
        Assert.Equal((1L, 14L), await GetRowCountsAsync(maximumRoomId));
    }

    /// <summary>
    /// Verifies unknown rooms, unknown users, and committed inactive users all return 404 without creating partial rows.
    /// </summary>
    /// <returns>A task representing the asynchronous entity-validation test.</returns>
    [Fact]
    public async Task Unknown_room_unknown_user_and_inactive_user_return_404()
    {
        var start = Utc(2026, 12, 16, 10, 0);
        var end = Utc(2026, 12, 16, 11, 0);

        using (var unknownRoomResponse = await PostBookingAsync(Guid.NewGuid(), start, end))
        {
            await AssertNotFoundProblemAsync(unknownRoomResponse, "/v1/bookings");
        }

        var roomId = await CreateRoomAsync();
        using (var unknownUserResponse = await PostBookingAsync(roomId, start, end, Guid.NewGuid()))
        {
            await AssertNotFoundProblemAsync(unknownUserResponse, "/v1/bookings");
        }

        await using var inactiveUser = await InactiveUserTestScope.CreateAsync(
            _fixture.Postgres.DataSource, "RIVA-4 Inactive User");
        using (var inactiveUserResponse = await PostBookingAsync(roomId, start, end, inactiveUser.UserId))
        {
            await AssertNotFoundProblemAsync(inactiveUserResponse, "/v1/bookings");
        }

        Assert.Equal((0L, 0L), await GetRowCountsAsync(roomId));
    }

    /// <summary>
    /// Verifies a well-formed nonempty booking ID with no parent row returns 404 ProblemDetails.
    /// </summary>
    /// <returns>A task representing the asynchronous GET test.</returns>
    [Fact]
    public async Task Unknown_get_booking_id_returns_404()
    {
        var bookingId = Guid.NewGuid();

        using var response = await _client.GetAsync($"/v1/bookings/{bookingId}");

        await AssertNotFoundProblemAsync(response, $"/v1/bookings/{bookingId}");
    }

    /// <summary>
    /// Verifies exact active boundaries, early-cancellation precedence as time advances, and mixed multi-day slot statuses through GET.
    /// </summary>
    /// <returns>A task representing the asynchronous lifecycle-mapping test.</returns>
    [Fact]
    public async Task Get_maps_parent_and_slot_lifecycle_boundaries_and_cancellation_independently()
    {
        var now = _fixture.Factory.FakeTime.GetUtcNow();

        // Active single-slot boundaries
        await AssertLifecycleCaseAsync(
            now.AddMinutes(15), now.AddHours(1), null, "Upcoming",
            (now.AddMinutes(15), now.AddHours(1), null, "Upcoming"));
        await AssertLifecycleCaseAsync(
            now, now.AddHours(1), null, "InProgress",
            (now, now.AddHours(1), null, "InProgress"));
        await AssertLifecycleCaseAsync(
            now.AddHours(-1), now, null, "Past",
            (now.AddHours(-1), now, null, "Past"));

        // Early-cancelled bookings (cancelled before start) remain Cancelled across Upcoming, InProgress, and Past windows
        await AssertLifecycleCaseAsync(
            now.AddMinutes(15), now.AddHours(1), now, "Cancelled",
            (now.AddMinutes(15), now.AddHours(1), now, "Cancelled"));
        await AssertLifecycleCaseAsync(
            now, now.AddHours(1), now.AddMinutes(-30), "Cancelled",
            (now, now.AddHours(1), now.AddMinutes(-30), "Cancelled"));
        await AssertLifecycleCaseAsync(
            now.AddHours(-1), now, now.AddHours(-2), "Cancelled",
            (now.AddHours(-1), now, now.AddHours(-2), "Cancelled"));

        // Multi-day active booking with Past, InProgress, early-cancelled future, and Upcoming slots under one InProgress parent
        var day1Start = now.AddHours(-14);
        var day2Start = now;
        var day3Start = now.AddDays(1);
        var day4Start = now.AddDays(2);
        var day4End = day4Start.AddHours(14);
        await AssertLifecycleCaseAsync(
            day1Start, day4End, null, "InProgress",
            (day1Start, day2Start, null, "Past"),
            (day2Start, day3Start, null, "InProgress"),
            (day3Start, day4Start, now, "Cancelled"),
            (day4Start, day4End, null, "Upcoming"));
    }

    /// <summary>
    /// Disposes the client and deletes all test-owned slots, parents, and rooms without affecting shared fixture ownership.
    /// </summary>
    /// <returns>A task representing reliable asynchronous test cleanup.</returns>
    public async Task DisposeAsync()
    {
        try
        {
            if (_roomIds.Count > 0)
            {
                await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
                var parameters = new { RoomIds = _roomIds.ToArray() };
                await connection.ExecuteAsync(
                    "DELETE FROM booking_slots WHERE room_id = ANY(@RoomIds);", parameters);
                await connection.ExecuteAsync(
                    "DELETE FROM bookings WHERE room_id = ANY(@RoomIds);", parameters);
                await connection.ExecuteAsync(
                    "DELETE FROM rooms WHERE room_id = ANY(@RoomIds);", parameters);
            }
        }
        finally
        {
            _client.Dispose();
        }
    }

    /// <summary>
    /// Inserts a uniquely named test-owned room and registers it for cleanup.
    /// </summary>
    /// <returns>The newly committed room ID.</returns>
    private async Task<Guid> CreateRoomAsync()
    {
        var roomId = Guid.NewGuid();
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        await connection.ExecuteAsync(
            "INSERT INTO rooms (room_id, room_name) VALUES (@RoomId, @RoomName);",
            new { RoomId = roomId, RoomName = RoomName(roomId) });
        _roomIds.Add(roomId);
        return roomId;
    }

    /// <summary>
    /// Creates a booking and asserts its complete single-slot 201 response, returning its generated parent ID.
    /// </summary>
    /// <param name="roomId">Existing test-owned room ID.</param>
    /// <param name="start">Inclusive UTC start.</param>
    /// <param name="end">Exclusive UTC end.</param>
    /// <returns>The generated parent booking ID.</returns>
    private async Task<Guid> CreateBookingAsync(Guid roomId, DateTimeOffset start, DateTimeOffset end)
    {
        using var response = await PostBookingAsync(roomId, start, end);
        using var created = await ReadCreatedBookingAsync(response, roomId, start, end, (start, end));
        return created.RootElement.GetProperty("bookingId").GetGuid();
    }

    /// <summary>
    /// Posts a strongly typed UTC booking request using the seeded active Alice user unless another user is specified.
    /// </summary>
    /// <param name="roomId">Request room ID.</param>
    /// <param name="start">Inclusive UTC start.</param>
    /// <param name="end">Exclusive UTC end.</param>
    /// <param name="userId">Optional request user ID.</param>
    /// <returns>The completed HTTP response.</returns>
    private Task<HttpResponseMessage> PostBookingAsync(
        Guid roomId,
        DateTimeOffset start,
        DateTimeOffset end,
        Guid? userId = null) =>
        PostRawBookingAsync(
            roomId.ToString(),
            (userId ?? SeedTestData.AliceId).ToString(),
            FormatUtc(start),
            FormatUtc(end));

    /// <summary>
    /// Posts raw GUID and timestamp strings so malformed model-binding cases exercise the real JSON pipeline.
    /// </summary>
    /// <param name="roomId">Raw room ID string.</param>
    /// <param name="userId">Raw user ID string.</param>
    /// <param name="start">Raw start timestamp string.</param>
    /// <param name="end">Raw end timestamp string.</param>
    /// <returns>The completed HTTP response.</returns>
    private async Task<HttpResponseMessage> PostRawBookingAsync(
        string roomId,
        string userId,
        string start,
        string end)
    {
        var json = JsonSerializer.Serialize(new { roomId, userId, startUtc = start, endUtc = end });
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        return await _client.PostAsync("/v1/bookings", content);
    }

    /// <summary>
    /// Asserts a 201 response, exact relative Location, locked JSON shape, parent values, and expected ordered upcoming slots.
    /// </summary>
    /// <param name="response">POST response to inspect.</param>
    /// <param name="roomId">Expected room ID.</param>
    /// <param name="start">Expected parent start.</param>
    /// <param name="end">Expected parent end.</param>
    /// <param name="expectedSlots">Expected ordered child ranges.</param>
    /// <returns>A parsed response document owned by the caller.</returns>
    private async Task<JsonDocument> ReadCreatedBookingAsync(
        HttpResponseMessage response,
        Guid roomId,
        DateTimeOffset start,
        DateTimeOffset end,
        params (DateTimeOffset Start, DateTimeOffset End)[] expectedSlots)
    {
        var document = await ReadBookingResponseAsync(
            response, HttpStatusCode.Created, roomId, start, end, expectedSlots);
        try
        {
            var bookingId = document.RootElement.GetProperty("bookingId").GetGuid();
            Assert.Equal($"/v1/bookings/{bookingId}", response.Headers.Location?.OriginalString);
            return document;
        }
        catch
        {
            document.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Asserts a 200 GET response with the same locked parent and ordered upcoming-slot contract used for POST.
    /// </summary>
    /// <param name="response">GET response to inspect.</param>
    /// <param name="bookingId">Expected parent booking ID.</param>
    /// <param name="roomId">Expected room ID.</param>
    /// <param name="start">Expected parent start.</param>
    /// <param name="end">Expected parent end.</param>
    /// <param name="expectedSlots">Expected ordered child ranges.</param>
    /// <returns>A parsed response document owned by the caller.</returns>
    private async Task<JsonDocument> ReadOkBookingAsync(
        HttpResponseMessage response,
        Guid bookingId,
        Guid roomId,
        DateTimeOffset start,
        DateTimeOffset end,
        params (DateTimeOffset Start, DateTimeOffset End)[] expectedSlots)
    {
        var document = await ReadBookingResponseAsync(
            response, HttpStatusCode.OK, roomId, start, end, expectedSlots);
        try
        {
            Assert.Equal(bookingId, document.RootElement.GetProperty("bookingId").GetGuid());
            return document;
        }
        catch
        {
            document.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Reads and validates the shared HTTP status, JSON content type, and BookingResponse payload contract.
    /// </summary>
    /// <param name="response">Completed booking HTTP response.</param>
    /// <param name="expectedStatus">Expected HTTP status code (201 or 200).</param>
    /// <param name="roomId">Expected room ID.</param>
    /// <param name="start">Expected parent start.</param>
    /// <param name="end">Expected parent end.</param>
    /// <param name="expectedSlots">Expected ordered child ranges.</param>
    /// <returns>A parsed JSON document owned by the caller.</returns>
    private async Task<JsonDocument> ReadBookingResponseAsync(
        HttpResponseMessage response,
        HttpStatusCode expectedStatus,
        Guid roomId,
        DateTimeOffset start,
        DateTimeOffset end,
        IReadOnlyList<(DateTimeOffset Start, DateTimeOffset End)> expectedSlots)
    {
        Assert.Equal(expectedStatus, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        var document = await ReadJsonAsync(response);
        try
        {
            AssertBookingRoot(document.RootElement, roomId, start, end, expectedSlots);
            return document;
        }
        catch
        {
            document.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Asserts every locked BookingResponse and BookingSlotResponse field, exact UTC strings, and upcoming lifecycle status.
    /// </summary>
    /// <param name="root">Booking JSON object.</param>
    /// <param name="roomId">Expected room ID.</param>
    /// <param name="start">Expected parent start.</param>
    /// <param name="end">Expected parent end.</param>
    /// <param name="expectedSlots">Expected ordered child ranges.</param>
    private void AssertBookingRoot(
        JsonElement root,
        Guid roomId,
        DateTimeOffset start,
        DateTimeOffset end,
        IReadOnlyList<(DateTimeOffset Start, DateTimeOffset End)> expectedSlots)
    {
        AssertExactProperties(
            root,
            "bookingId", "roomId", "roomName", "bookedByUserId", "bookedByUserName",
            "startUtc", "endUtc", "createdAtUtc", "status", "slots");
        Assert.NotEqual(Guid.Empty, root.GetProperty("bookingId").GetGuid());
        Assert.Equal(roomId, root.GetProperty("roomId").GetGuid());
        Assert.Equal(RoomName(roomId), root.GetProperty("roomName").GetString());
        Assert.Equal(SeedTestData.AliceId, root.GetProperty("bookedByUserId").GetGuid());
        Assert.Equal("Alice", root.GetProperty("bookedByUserName").GetString());
        Assert.Equal(FormatUtc(start), root.GetProperty("startUtc").GetString());
        Assert.Equal(FormatUtc(end), root.GetProperty("endUtc").GetString());
        Assert.Equal(
            FormatUtc(_fixture.Factory.FakeTime.GetUtcNow()),
            root.GetProperty("createdAtUtc").GetString());
        Assert.Equal("Upcoming", root.GetProperty("status").GetString());

        var slots = root.GetProperty("slots");
        Assert.Equal(JsonValueKind.Array, slots.ValueKind);
        Assert.Equal(expectedSlots.Count, slots.GetArrayLength());
        var slotIds = new HashSet<Guid>();
        for (var index = 0; index < expectedSlots.Count; index++)
        {
            var slot = slots[index];
            AssertExactProperties(slot, "bookingSlotId", "dateUtc", "startUtc", "endUtc", "status");
            var slotId = slot.GetProperty("bookingSlotId").GetGuid();
            Assert.NotEqual(Guid.Empty, slotId);
            Assert.True(slotIds.Add(slotId), "Slot IDs must be unique.");
            Assert.Equal(
                expectedSlots[index].Start.ToString("yyyy-MM-dd"),
                slot.GetProperty("dateUtc").GetString());
            Assert.Equal(FormatUtc(expectedSlots[index].Start), slot.GetProperty("startUtc").GetString());
            Assert.Equal(FormatUtc(expectedSlots[index].End), slot.GetProperty("endUtc").GetString());
            Assert.Equal("Upcoming", slot.GetProperty("status").GetString());
            if (index > 0)
            {
                Assert.True(expectedSlots[index - 1].Start < expectedSlots[index].Start);
            }
        }
    }

    /// <summary>
    /// Asserts the complete RFC 7807 conflict contract, ordered timestamp-only windows, and raw-body identity privacy.
    /// </summary>
    /// <param name="response">Conflict response to inspect.</param>
    /// <param name="expectedWindows">Expected occupied windows in deterministic order.</param>
    /// <returns>A task representing the asynchronous assertions.</returns>
    private static async Task AssertConflictAsync(
        HttpResponseMessage response,
        params (DateTimeOffset Start, DateTimeOffset End)[] expectedWindows)
    {
        var (document, body) = await ReadProblemAsync(
            response, HttpStatusCode.Conflict, "Conflict", "/v1/bookings");
        using (document)
        {
            var conflicts = document.RootElement.GetProperty("conflicts");
            Assert.Equal(JsonValueKind.Array, conflicts.ValueKind);
            Assert.Equal(expectedWindows.Length, conflicts.GetArrayLength());
            for (var index = 0; index < expectedWindows.Length; index++)
            {
                var conflict = conflicts[index];
                AssertExactProperties(conflict, "startUtc", "endUtc");
                Assert.Equal(FormatUtc(expectedWindows[index].Start), conflict.GetProperty("startUtc").GetString());
                Assert.Equal(FormatUtc(expectedWindows[index].End), conflict.GetProperty("endUtc").GetString());
            }

            Assert.DoesNotContain(SeedTestData.AliceId.ToString(), body, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("Alice", body, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("bookedByUserId", body, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("bookedByUserName", body, StringComparison.OrdinalIgnoreCase);
        }
    }

    /// <summary>
    /// Asserts a 400 ProblemDetails response and a required validation-message substring.
    /// </summary>
    /// <param name="response">Validation response to inspect.</param>
    /// <param name="expectedDetail">Required detail substring.</param>
    /// <returns>A task representing the asynchronous assertions.</returns>
    private static async Task AssertBadRequestWithDetailAsync(
        HttpResponseMessage response,
        string expectedDetail)
    {
        var (document, _) = await ReadProblemAsync(
            response, HttpStatusCode.BadRequest, "Bad Request", "/v1/bookings");
        using (document)
        {
            Assert.Contains(
                expectedDetail,
                document.RootElement.GetProperty("detail").GetString(),
                StringComparison.OrdinalIgnoreCase);
        }
    }

    /// <summary>
    /// Inserts one direct-SQL parent with one or more daily slots and verifies parent and child lifecycle mapping through GET.
    /// </summary>
    /// <param name="parentStart">Parent booking inclusive start.</param>
    /// <param name="parentEnd">Parent booking exclusive end.</param>
    /// <param name="parentCancelledAt">Optional parent cancellation timestamp.</param>
    /// <param name="expectedParentStatus">Expected parent enum string.</param>
    /// <param name="expectedSlots">Ordered child slot definitions and expected statuses.</param>
    /// <returns>A task representing the asynchronous setup and GET assertions.</returns>
    private async Task AssertLifecycleCaseAsync(
        DateTimeOffset parentStart,
        DateTimeOffset parentEnd,
        DateTimeOffset? parentCancelledAt,
        string expectedParentStatus,
        params (DateTimeOffset Start, DateTimeOffset End, DateTimeOffset? CancelledAt, string ExpectedStatus)[] expectedSlots)
    {
        var roomId = await CreateRoomAsync();
        var bookingId = Guid.NewGuid();
        var slotIds = expectedSlots.Select(_ => Guid.NewGuid()).ToArray();
        await using (var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync())
        {
            await connection.ExecuteAsync(
                """
                INSERT INTO bookings
                    (booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc,
                     created_at_utc, cancelled_at_utc)
                VALUES
                    (@BookingId, @RoomId, @UserId, @Start, @End, @CreatedAt, @ParentCancelledAt);
                """,
                new
                {
                    BookingId = bookingId,
                    RoomId = roomId,
                    UserId = SeedTestData.AliceId,
                    Start = parentStart,
                    End = parentEnd,
                    CreatedAt = BookingApiFactory.InitialUtc,
                    ParentCancelledAt = parentCancelledAt
                });

            for (var index = 0; index < expectedSlots.Length; index++)
            {
                var slot = expectedSlots[index];
                await connection.ExecuteAsync(
                    """
                    INSERT INTO booking_slots
                        (booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc,
                         slot_end_utc, cancelled_at_utc)
                    VALUES
                        (@SlotId, @BookingId, @RoomId, @SlotDate, @Start, @End, @SlotCancelledAt);
                    """,
                    new
                    {
                        SlotId = slotIds[index],
                        BookingId = bookingId,
                        RoomId = roomId,
                        SlotDate = DateOnly.FromDateTime(slot.Start.UtcDateTime),
                        slot.Start,
                        slot.End,
                        SlotCancelledAt = slot.CancelledAt
                    });
            }
        }

        using var response = await _client.GetAsync($"/v1/bookings/{bookingId}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = await ReadJsonAsync(response);
        var root = document.RootElement;
        Assert.Equal(expectedParentStatus, root.GetProperty("status").GetString());
        Assert.Equal(FormatUtc(parentStart), root.GetProperty("startUtc").GetString());
        Assert.Equal(FormatUtc(parentEnd), root.GetProperty("endUtc").GetString());

        var returnedSlots = root.GetProperty("slots").EnumerateArray().ToArray();
        Assert.Equal(expectedSlots.Length, returnedSlots.Length);
        for (var index = 0; index < expectedSlots.Length; index++)
        {
            Assert.Equal(slotIds[index], returnedSlots[index].GetProperty("bookingSlotId").GetGuid());
            Assert.Equal(expectedSlots[index].ExpectedStatus, returnedSlots[index].GetProperty("status").GetString());
            Assert.Equal(expectedSlots[index].Start.ToString("yyyy-MM-dd"), returnedSlots[index].GetProperty("dateUtc").GetString());
            Assert.Equal(FormatUtc(expectedSlots[index].Start), returnedSlots[index].GetProperty("startUtc").GetString());
            Assert.Equal(FormatUtc(expectedSlots[index].End), returnedSlots[index].GetProperty("endUtc").GetString());
        }
    }

    /// <summary>
    /// Counts persisted child slots for a booking on one specific UTC calendar date.
    /// </summary>
    /// <param name="bookingId">Parent booking ID.</param>
    /// <param name="slotDateUtc">UTC calendar date to check.</param>
    /// <returns>The persisted slot count on that UTC date.</returns>
    private async Task<long> GetSlotCountForDateAsync(Guid bookingId, DateOnly slotDateUtc)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        return await connection.ExecuteScalarAsync<long>(
            """
            SELECT COUNT(*)
            FROM booking_slots
            WHERE booking_id = @BookingId AND slot_date_utc = @SlotDateUtc;
            """,
            new { BookingId = bookingId, SlotDateUtc = slotDateUtc });
    }

    /// <summary>
    /// Reads scoped parent and child counts for reliable before/after assertions without assuming a globally empty database.
    /// </summary>
    /// <param name="roomIds">One or more test-owned room IDs.</param>
    /// <returns>The scoped parent and child row counts.</returns>
    private async Task<(long Parents, long Slots)> GetRowCountsAsync(params Guid[] roomIds)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var parameters = new { RoomIds = roomIds };
        var parents = await connection.ExecuteScalarAsync<long>(
            "SELECT COUNT(*) FROM bookings WHERE room_id = ANY(@RoomIds);", parameters);
        var slots = await connection.ExecuteScalarAsync<long>(
            "SELECT COUNT(*) FROM booking_slots WHERE room_id = ANY(@RoomIds);", parameters);
        return (parents, slots);
    }

    /// <summary>
    /// Loads one parent's child rows directly from PostgreSQL in the required deterministic start/end order.
    /// </summary>
    /// <param name="bookingId">Parent booking ID.</param>
    /// <returns>The persisted ordered child models.</returns>
    private async Task<BookingSlot[]> GetSlotsAsync(Guid bookingId)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var slots = await connection.QueryAsync<BookingSlot>(
            """
            SELECT booking_slot_id AS BookingSlotId,
                   booking_id AS BookingId,
                   room_id AS RoomId,
                   slot_date_utc AS SlotDateUtc,
                   slot_start_utc AS SlotStartUtc,
                   slot_end_utc AS SlotEndUtc,
                   cancelled_at_utc AS CancelledAtUtc
            FROM booking_slots
            WHERE booking_id = @BookingId
            ORDER BY slot_start_utc ASC, slot_end_utc ASC;
            """,
            new { BookingId = bookingId });
        return slots.ToArray();
    }

    /// <summary>
    /// Loads a parent directly from PostgreSQL for span and cancellation assertions.
    /// </summary>
    /// <param name="bookingId">Parent booking ID.</param>
    /// <returns>The persisted parent model, or null when absent.</returns>
    private async Task<Booking?> GetParentAsync(Guid bookingId)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<Booking>(
            """
            SELECT booking_id AS BookingId,
                   room_id AS RoomId,
                   booked_by_user_id AS BookedByUserId,
                   booking_start_utc AS BookingStartUtc,
                   booking_end_utc AS BookingEndUtc,
                   created_at_utc AS CreatedAtUtc,
                   cancelled_at_utc AS CancelledAtUtc
            FROM bookings
            WHERE booking_id = @BookingId;
            """,
            new { BookingId = bookingId });
    }

    /// <summary>
    /// Asserts persisted slot ranges, dates, ordering, contiguity, ownership, and null cancellation values.
    /// </summary>
    /// <param name="slots">Direct-SQL child rows.</param>
    /// <param name="expectedSlots">Expected ordered ranges.</param>
    private static void AssertSlots(
        IReadOnlyList<BookingSlot> slots,
        IReadOnlyList<(DateTimeOffset Start, DateTimeOffset End)> expectedSlots)
    {
        Assert.Equal(expectedSlots.Count, slots.Count);
        for (var index = 0; index < expectedSlots.Count; index++)
        {
            var slot = slots[index];
            Assert.Equal(expectedSlots[index].Start, slot.SlotStartUtc);
            Assert.Equal(expectedSlots[index].End, slot.SlotEndUtc);
            Assert.Equal(DateOnly.FromDateTime(expectedSlots[index].Start.UtcDateTime), slot.SlotDateUtc);
            Assert.Null(slot.CancelledAtUtc);
            if (index > 0)
            {
                Assert.Equal(slots[index - 1].SlotEndUtc, slot.SlotStartUtc);
                Assert.True(slots[index - 1].SlotStartUtc < slot.SlotStartUtc);
            }
        }
    }

    /// <summary>
    /// Formats an expected timestamp exactly as the locked compact trailing-Z JSON contract.
    /// </summary>
    /// <param name="value">UTC timestamp to format.</param>
    /// <returns>A timestamp string with seconds and uppercase Z.</returns>
    private static string FormatUtc(DateTimeOffset value) =>
        value.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'");

    /// <summary>
    /// Produces a unique persisted display name for a test-owned room.
    /// </summary>
    /// <param name="roomId">Test-owned room ID.</param>
    /// <returns>The expected joined room name.</returns>
    private static string RoomName(Guid roomId) => $"RIVA-4 Test Room {roomId:N}";
}
