// File: BookingCancellationEndpointTests.cs
// RIVA-6 real-PostgreSQL HTTP tests for soft cancellation, audit retention, cutoffs, rollup, rebooking, Q23, and races.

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
public sealed class BookingCancellationEndpointTests : IAsyncLifetime
{
    private static readonly DateTimeOffset Now = BookingApiFactory.InitialUtc;
    private static readonly DateTimeOffset Tuesday = Utc(2026, 1, 6, 10, 0);
    private static readonly DateTimeOffset MondayStart = Utc(2026, 1, 5, 13, 0);
    private static readonly DateTimeOffset ThursdayEnd = Utc(2026, 1, 8, 23, 0);
    private static readonly DateTimeOffset WednesdayMidnight = Utc(2026, 1, 7, 0, 0);

    private readonly BookingApiFactory _factory;
    private readonly HttpClient _client;
    private readonly ListReadTestScope _scope;
    private readonly PostgresFixture _postgres;

    /// <summary>
    /// Creates an isolated cancellation scenario using the shared fixed clock, real database, and scoped cleanup.
    /// </summary>
    /// <param name="fixture">Collection-owned API factory and PostgreSQL fixture.</param>
    public BookingCancellationEndpointTests(BookingApiFixture fixture)
    {
        _factory = fixture.Factory;
        _client = fixture.Factory.CreateClient();
        _scope = new ListReadTestScope(fixture.Postgres.DataSource);
        _postgres = fixture.Postgres;
    }

    /// <summary>
    /// Completes synchronous initialization without changing the shared fake clock.
    /// </summary>
    /// <returns>A completed task.</returns>
    public Task InitializeAsync() => Task.CompletedTask;

    /// <summary>
    /// Verifies upcoming single-day and multi-day full cancellation commits one fake timestamp while retaining every parent and child field.
    /// </summary>
    /// <param name="dayCount">Number of daily slots in the upcoming booking.</param>
    /// <returns>A task representing the asynchronous cancellation and audit test.</returns>
    [Theory]
    [InlineData(1)]
    [InlineData(3)]
    public async Task Full_cancellation_uses_one_fake_timestamp_and_preserves_the_complete_audit(int dayCount)
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync($"RIVA-6 Full {dayCount}");
        var start = Utc(2026, 1, 10, 9, 0);
        var end = dayCount == 1 ? start.AddHours(2) : start.AddDays(dayCount - 1).AddHours(8);
        var created = await CreateBookingAsync(_client, roomId, userId, start, end);
        var beforeParent = await GetRequiredParentAsync(created.BookingId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(created.BookingId);
        Assert.Equal(dayCount, beforeSlots.Length);

        using var response = await _client.DeleteAsync($"/v1/bookings/{created.BookingId}");

        await AssertNoContentAsync(response);
        var afterParent = await GetRequiredParentAsync(created.BookingId);
        var afterSlots = await _scope.GetPersistedSlotDetailsAsync(created.BookingId);
        AssertParentAudit(beforeParent, afterParent, Now);
        Assert.Equal(beforeSlots.Length, afterSlots.Length);
        for (var index = 0; index < beforeSlots.Length; index++)
        {
            AssertSlotAudit(beforeSlots[index], afterSlots[index], Now);
        }

        using var getResponse = await _client.GetAsync($"/v1/bookings/{created.BookingId}");
        using var document = await ReadJsonAsync(getResponse);
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        Assert.Equal("Cancelled", document.RootElement.GetProperty("status").GetString());
        Assert.Equal(created.SlotIds, SlotIds(document.RootElement));
        Assert.All(
            document.RootElement.GetProperty("slots").EnumerateArray(),
            slot => Assert.Equal("Cancelled", slot.GetProperty("status").GetString()));
    }

    /// <summary>
    /// Verifies full cancellation updates only still-active children and never overwrites an earlier slot-cancellation audit timestamp.
    /// </summary>
    /// <returns>A task representing the asynchronous partial-history test.</returns>
    [Fact]
    public async Task Full_cancellation_preserves_a_previously_cancelled_childs_original_timestamp()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Existing Child Audit");
        var start = Utc(2026, 1, 10, 9, 0);
        var end = Utc(2026, 1, 12, 17, 0);
        var olderCancellation = Now.AddHours(-1);
        DateTimeOffset?[] cancellation = [olderCancellation, null, null];
        var seeded = await _scope.SeedBookingAsync(
            roomId, userId, start, end, slotCancellation: cancellation);
        var beforeParent = await GetRequiredParentAsync(seeded.BookingId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);

        using var response = await _client.DeleteAsync($"/v1/bookings/{seeded.BookingId}");

        await AssertNoContentAsync(response);
        var afterParent = await GetRequiredParentAsync(seeded.BookingId);
        var afterSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        AssertParentAudit(beforeParent, afterParent, Now);
        AssertSlotAudit(beforeSlots[0], afterSlots[0], olderCancellation);
        AssertSlotAudit(beforeSlots[1], afterSlots[1], Now);
        AssertSlotAudit(beforeSlots[2], afterSlots[2], Now);
        Assert.Equal(3, afterSlots.Length);
    }

    /// <summary>
    /// Verifies repeated HTTP book/cancel/rebook cycles retain two cancelled generations and one final active generation in PostgreSQL.
    /// </summary>
    /// <returns>A task representing the asynchronous repeated cancel-and-rebook test.</returns>
    [Fact]
    public async Task Repeated_full_cancel_and_rebook_cycles_retain_all_generations_and_release_occupancy_immediately()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Rebook Cycles");
        var start = Utc(2026, 1, 10, 9, 0);
        var end = start.AddHours(1);

        var first = await CreateBookingAsync(_client, roomId, userId, start, end);
        using (var response = await _client.DeleteAsync($"/v1/bookings/{first.BookingId}"))
        {
            await AssertNoContentAsync(response);
        }

        var second = await CreateBookingAsync(_client, roomId, userId, start, end);
        using (var response = await _client.DeleteAsync($"/v1/bookings/{second.BookingId}"))
        {
            await AssertNoContentAsync(response);
        }

        var third = await CreateBookingAsync(_client, roomId, userId, start, end);
        Assert.Equal(3, new[] { first.BookingId, second.BookingId, third.BookingId }.Distinct().Count());
        Assert.Equal(3, first.SlotIds.Concat(second.SlotIds).Concat(third.SlotIds).Distinct().Count());

        foreach (var cancelled in new[] { first, second })
        {
            Assert.Equal(Now, await _scope.GetParentCancellationAsync(cancelled.BookingId));
            var slot = Assert.Single(await _scope.GetPersistedSlotsAsync(cancelled.BookingId));
            Assert.Equal(cancelled.SlotIds[0], slot.SlotId);
            Assert.Equal(Now, slot.CancelledAtUtc);
        }

        Assert.Null(await _scope.GetParentCancellationAsync(third.BookingId));
        var activeSlot = Assert.Single(await _scope.GetPersistedSlotsAsync(third.BookingId));
        Assert.Equal(third.SlotIds[0], activeSlot.SlotId);
        Assert.Null(activeSlot.CancelledAtUtc);

        await using var connection = await OpenConnectionAsync();
        var parameters = new { RoomId = roomId };
        var parents = await connection.ExecuteScalarAsync<long>(
            "SELECT COUNT(*) FROM bookings WHERE room_id = @RoomId;", parameters);
        var slots = await connection.ExecuteScalarAsync<long>(
            "SELECT COUNT(*) FROM booking_slots WHERE room_id = @RoomId;", parameters);
        Assert.Equal((3L, 3L), (parents, slots));
    }

    /// <summary>
    /// Verifies malformed and all-zero IDs on both routes are 400 before lookup, including invalid slot IDs beneath unknown parents.
    /// </summary>
    /// <returns>A task representing the asynchronous route-validation and atomicity matrix.</returns>
    [Fact]
    public async Task Invalid_route_ids_return_400_before_lookup_and_leave_all_persisted_state_unchanged()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Invalid IDs");
        var first = await SeedUpcomingAsync(roomId, userId, 10);
        var second = await SeedUpcomingAsync(roomId, userId, 11);
        var firstParent = await GetRequiredParentAsync(first.BookingId);
        var firstSlots = await _scope.GetPersistedSlotDetailsAsync(first.BookingId);
        var secondParent = await GetRequiredParentAsync(second.BookingId);
        var secondSlots = await _scope.GetPersistedSlotDetailsAsync(second.BookingId);
        const string empty = "00000000-0000-0000-0000-000000000000";
        var unknown = Guid.NewGuid();
        string[] paths =
        [
            "/v1/bookings/not-a-guid",
            $"/v1/bookings/{empty}",
            $"/v1/bookings/not-a-guid/slots/{first.SlotIds[0]}",
            $"/v1/bookings/{empty}/slots/{first.SlotIds[0]}",
            $"/v1/bookings/{first.BookingId}/slots/not-a-guid",
            $"/v1/bookings/{first.BookingId}/slots/{empty}",
            $"/v1/bookings/{unknown}/slots/{empty}",
            $"/v1/bookings/{unknown}/slots/not-a-guid"
        ];

        foreach (var path in paths)
        {
            using var response = await _client.DeleteAsync(path);
            await AssertBadRequestProblemAsync(response, path);
            await AssertUnchangedAsync(firstParent, firstSlots);
            await AssertUnchangedAsync(secondParent, secondSlots);
        }
    }

    /// <summary>
    /// Verifies unknown parents, unknown slots, and valid slots beneath the wrong existing parent are uniformly privacy-neutral 404 failures.
    /// </summary>
    /// <returns>A task representing the asynchronous lookup-precedence and atomicity matrix.</returns>
    [Fact]
    public async Task Unknown_and_mismatched_cancellation_targets_return_404_without_partial_writes()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Unknown IDs");
        var first = await SeedUpcomingAsync(roomId, userId, 10);
        var second = await SeedUpcomingAsync(roomId, userId, 11);
        var firstParent = await GetRequiredParentAsync(first.BookingId);
        var firstSlots = await _scope.GetPersistedSlotDetailsAsync(first.BookingId);
        var secondParent = await GetRequiredParentAsync(second.BookingId);
        var secondSlots = await _scope.GetPersistedSlotDetailsAsync(second.BookingId);
        var unknownParent = Guid.NewGuid();
        var unknownSlot = Guid.NewGuid();
        string[] paths =
        [
            $"/v1/bookings/{unknownParent}",
            $"/v1/bookings/{unknownParent}/slots/{unknownSlot}",
            $"/v1/bookings/{unknownParent}/slots/{first.SlotIds[0]}",
            $"/v1/bookings/{first.BookingId}/slots/{unknownSlot}",
            $"/v1/bookings/{second.BookingId}/slots/{first.SlotIds[0]}"
        ];

        foreach (var path in paths)
        {
            using var response = await _client.DeleteAsync(path);
            await AssertNotFoundProblemAsync(response, path);
            await AssertUnchangedAsync(firstParent, firstSlots);
            await AssertUnchangedAsync(secondParent, secondSlots);
        }
    }

    /// <summary>
    /// Verifies parent re-cancellation returns a privacy-safe 409 for both upcoming and already-started cancelled parents without overwriting earlier audit timestamps.
    /// </summary>
    /// <returns>A task representing the asynchronous duplicate-parent-cancellation test.</returns>
    [Fact]
    public async Task Re_cancelling_a_parent_returns_privacy_safe_409_without_overwriting_audit_timestamps()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Parent Duplicate");
        var priorCancellation = Now.AddHours(-3);
        var priorCreation = Now.AddDays(-2);

        // Upcoming already-cancelled parent: request runs at Now != priorCancellation so any overwrite is detected.
        var upcomingCancelled = await _scope.SeedBookingAsync(
            roomId, userId,
            Utc(2026, 1, 10, 9, 0),
            Utc(2026, 1, 11, 17, 0),
            createdAtUtc: priorCreation,
            parentCancelledAtUtc: priorCancellation);
        var upcomingParent = await GetRequiredParentAsync(upcomingCancelled.BookingId);
        var upcomingSlots = await _scope.GetPersistedSlotDetailsAsync(upcomingCancelled.BookingId);
        var upcomingPath = $"/v1/bookings/{upcomingCancelled.BookingId}";

        using (var duplicateResponse = await _client.DeleteAsync(upcomingPath))
        {
            await AssertCancellationConflictAsync(duplicateResponse, upcomingPath, userId, "RIVA-6 Parent Duplicate");
        }
        await AssertUnchangedAsync(upcomingParent, upcomingSlots);

        // Already-started cancelled parent: 409 Conflict must take precedence over 400 start cutoff without overwriting timestamps.
        var startedCancelled = await _scope.SeedBookingAsync(
            roomId, userId,
            Now.AddHours(-1),
            Now.AddHours(1),
            createdAtUtc: priorCreation,
            parentCancelledAtUtc: priorCancellation);
        var startedParent = await GetRequiredParentAsync(startedCancelled.BookingId);
        var startedSlots = await _scope.GetPersistedSlotDetailsAsync(startedCancelled.BookingId);
        var startedPath = $"/v1/bookings/{startedCancelled.BookingId}";

        using var startedResponse = await _client.DeleteAsync(startedPath);
        await AssertCancellationConflictAsync(startedResponse, startedPath, userId, "RIVA-6 Parent Duplicate");
        await AssertUnchangedAsync(startedParent, startedSlots);
    }

    /// <summary>
    /// Verifies slot re-cancellation is a privacy-safe 409 and does not overwrite an earlier child cancellation timestamp or active parent state.
    /// </summary>
    /// <returns>A task representing the asynchronous duplicate-slot-cancellation test.</returns>
    [Fact]
    public async Task Re_cancelling_a_slot_returns_privacy_safe_409_without_overwriting_parent_or_child_timestamps()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Slot Duplicate");
        var priorCancellation = Now.AddHours(-2);
        var seeded = await _scope.SeedBookingAsync(
            roomId, userId,
            Utc(2026, 1, 10, 9, 0),
            Utc(2026, 1, 11, 17, 0),
            createdAtUtc: Now.AddDays(-2),
            slotCancellation: [priorCancellation, null]);
        var parent = await GetRequiredParentAsync(seeded.BookingId);
        var slots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        Assert.Null(parent.CancelledAtUtc);
        Assert.Equal(priorCancellation, slots[0].CancelledAtUtc);
        Assert.Null(slots[1].CancelledAtUtc);

        var path = $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[0]}";
        using var duplicateResponse = await _client.DeleteAsync(path);

        await AssertCancellationConflictAsync(duplicateResponse, path, userId, "RIVA-6 Slot Duplicate");
        await AssertUnchangedAsync(parent, slots);
    }

    /// <summary>
    /// Verifies parent starts before now, exactly at now, in progress, and fully past all reject full cancellation with no writes.
    /// </summary>
    /// <param name="startHours">Parent start offset in hours from the fixed fake now.</param>
    /// <param name="endHours">Parent end offset in hours from the fixed fake now.</param>
    /// <returns>A task representing the asynchronous strict-cutoff test.</returns>
    [Theory]
    [InlineData(-1, 1)]
    [InlineData(0, 1)]
    [InlineData(-2, -1)]
    public async Task Full_cancellation_rejects_started_exact_start_and_fully_past_parents_without_mutation(
        int startHours,
        int endHours)
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync($"RIVA-6 Parent Cutoff {startHours}");
        var seeded = await _scope.SeedBookingAsync(
            roomId, userId, Now.AddHours(startHours), Now.AddHours(endHours));
        var parent = await GetRequiredParentAsync(seeded.BookingId);
        var slots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var path = $"/v1/bookings/{seeded.BookingId}";

        using var response = await _client.DeleteAsync(path);

        await AssertBadRequestProblemAsync(response, path);
        await AssertUnchangedAsync(parent, slots);
    }

    /// <summary>
    /// Verifies an in-progress four-day booking rejects parent/day-1/day-2 cancellation while unstarted day 3 soft-cancels on its own start.
    /// </summary>
    /// <returns>A task representing the asynchronous in-progress multi-day cutoff test.</returns>
    [Fact]
    public async Task In_progress_parent_and_started_slots_reject_but_unstarted_wednesday_cancels_using_its_own_start()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 In-progress Cutoffs");
        var seeded = await SeedInProgressFourDayAtNowAsync(roomId, userId);
        var parent = await GetRequiredParentAsync(seeded.BookingId);
        var slots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var rejectedPaths = new[]
        {
            $"/v1/bookings/{seeded.BookingId}",
            $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[0]}",
            $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[1]}"
        };

        foreach (var path in rejectedPaths)
        {
            using var response = await _client.DeleteAsync(path);
            await AssertBadRequestProblemAsync(response, path);
            await AssertUnchangedAsync(parent, slots);
        }

        var day3Path = $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[2]}";
        using var day3Response = await _client.DeleteAsync(day3Path);

        await AssertNoContentAsync(day3Response);
        var afterParent = await GetRequiredParentAsync(seeded.BookingId);
        var afterSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        AssertParentAudit(parent, afterParent, null);
        AssertSlotAudit(slots[0], afterSlots[0], null);
        AssertSlotAudit(slots[1], afterSlots[1], null);
        AssertSlotAudit(slots[2], afterSlots[2], Now);
        AssertSlotAudit(slots[3], afterSlots[3], null);
    }

    /// <summary>
    /// Verifies cancelled day-3 occupancy is immediately rebookable, absent from active bookings, retained by GET-by-ID, and other children stay active.
    /// </summary>
    /// <returns>A task representing the asynchronous release, read-exclusion, replacement, and audit test.</returns>
    [Fact]
    public async Task Cancelled_wednesday_is_immediately_rebookable_excluded_from_bookings_and_retained_by_unfiltered_get()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Wednesday Release");
        var seeded = await SeedInProgressFourDayAtNowAsync(roomId, userId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var day3Path = $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[2]}";
        using (var cancelResponse = await _client.DeleteAsync(day3Path))
        {
            await AssertNoContentAsync(cancelResponse);
        }

        var day3Date = Now.AddDays(1);
        var replacementStart = day3Date.AddHours(9);
        var replacement = await CreateBookingAsync(
            _client, roomId, userId, replacementStart, replacementStart.AddHours(1));

        foreach (var path in new[]
                 {
                     $"/v1/bookings?date={day3Date:yyyy-MM-dd}&roomId={roomId}",
                     $"/v1/rooms/{roomId}/bookings?date={day3Date:yyyy-MM-dd}"
                 })
        {
            using var response = await _client.GetAsync(path);
            using var document = await ReadBookingListAsync(response);
            var parent = Assert.Single(document.RootElement.EnumerateArray());
            Assert.Equal(replacement.BookingId, Id(parent));
            Assert.Equal(replacement.SlotIds, SlotIds(parent));
            Assert.NotEqual(seeded.BookingId, Id(parent));
        }

        using (var response = await _client.GetAsync($"/v1/users/{userId}/bookings"))
        using (var document = await ReadBookingListAsync(response))
        {
            var parents = document.RootElement.EnumerateArray().ToArray();
            var original = Assert.Single(parents, parent => Id(parent) == seeded.BookingId);
            Assert.Equal(new[] { seeded.SlotIds[1], seeded.SlotIds[3] }, SlotIds(original));
            Assert.DoesNotContain(seeded.SlotIds[2], SlotIds(original));
            Assert.Contains(parents, parent => Id(parent) == replacement.BookingId);
        }

        var persisted = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        AssertSlotAudit(beforeSlots[0], persisted[0], null);
        AssertSlotAudit(beforeSlots[1], persisted[1], null);
        AssertSlotAudit(beforeSlots[2], persisted[2], Now);
        AssertSlotAudit(beforeSlots[3], persisted[3], null);
        Assert.Null(await _scope.GetParentCancellationAsync(seeded.BookingId));

        using var getResponse = await _client.GetAsync($"/v1/bookings/{seeded.BookingId}");
        using var getDocument = await ReadJsonAsync(getResponse);
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        Assert.Equal(seeded.SlotIds, SlotIds(getDocument.RootElement));
        Assert.Equal(
            new[] { "Past", "InProgress", "Cancelled", "Upcoming" },
            getDocument.RootElement.GetProperty("slots").EnumerateArray()
                .Select(slot => slot.GetProperty("status").GetString())
                .ToArray());
    }

    /// <summary>
    /// Verifies exact-start 400 uses a fresh active Wednesday slot while the already-cancelled original remains 409 both at and after its start.
    /// </summary>
    /// <returns>A task representing the asynchronous precedence and fresh exact-start fixture test.</returns>
    [Fact]
    public async Task Exact_start_uses_fresh_active_slot_while_cancelled_slot_precedence_remains_409_at_and_after_start()
    {
        // Unshared factory required because FakeTimeProvider is monotonic and this scenario advances across 3 instants.
        using var factory = new BookingApiFactory(_postgres);
        factory.FakeTime.SetUtcNow(Tuesday);
        using var client = factory.CreateClient();
        var originalRoom = await _scope.CreateRoomAsync();
        var freshRoom = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Exact Start");
        var original = await SeedMondayThroughThursdayAsync(originalRoom, userId);
        var fresh = await _scope.SeedBookingAsync(
            freshRoom, userId, WednesdayMidnight, WednesdayMidnight.AddHours(1));
        var originalPath = $"/v1/bookings/{original.BookingId}/slots/{original.SlotIds[2]}";
        using (var response = await client.DeleteAsync(originalPath))
        {
            await AssertNoContentAsync(response);
        }
        var originalParent = await GetRequiredParentAsync(original.BookingId);
        var originalSlots = await _scope.GetPersistedSlotDetailsAsync(original.BookingId);
        Assert.Equal(Tuesday, originalSlots[2].CancelledAtUtc);
        var freshParent = await GetRequiredParentAsync(fresh.BookingId);
        var freshSlots = await _scope.GetPersistedSlotDetailsAsync(fresh.BookingId);

        factory.FakeTime.SetUtcNow(WednesdayMidnight);
        var freshPath = $"/v1/bookings/{fresh.BookingId}/slots/{fresh.SlotIds[0]}";
        using (var response = await client.DeleteAsync(freshPath))
        {
            await AssertBadRequestProblemAsync(response, freshPath);
        }
        await AssertUnchangedAsync(freshParent, freshSlots);

        using (var response = await client.DeleteAsync(originalPath))
        {
            await AssertCancellationConflictAsync(response, originalPath, userId, "RIVA-6 Exact Start");
        }
        await AssertUnchangedAsync(originalParent, originalSlots);

        factory.FakeTime.SetUtcNow(WednesdayMidnight.AddHours(1));
        using var afterStartResponse = await client.DeleteAsync(originalPath);
        await AssertCancellationConflictAsync(afterStartResponse, originalPath, userId, "RIVA-6 Exact Start");
        await AssertUnchangedAsync(originalParent, originalSlots);
    }

    /// <summary>
    /// Verifies cancelling the penultimate slot leaves the parent active, the final slot rolls it up atomically, and a sole slot also rolls up.
    /// </summary>
    /// <returns>A task representing the asynchronous last-slot and subsequent-parent-conflict test.</returns>
    [Fact]
    public async Task Last_slot_cancellation_atomically_rolls_up_parent_and_rollup_timestamp_cannot_be_overwritten()
    {
        // Unshared factory required because FakeTimeProvider is monotonic and this test advances across 4 distinct instants.
        using var factory = new BookingApiFactory(_postgres);
        var firstCancelTime = Tuesday;
        var rollupTime = Tuesday.AddMinutes(30);
        var duplicateAttemptTime = Tuesday.AddHours(1);
        var soleCancelTime = Tuesday.AddHours(2);
        factory.FakeTime.SetUtcNow(firstCancelTime);
        using var client = factory.CreateClient();
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Last Slot");
        var twoDay = await _scope.SeedBookingAsync(
            roomId, userId,
            Utc(2026, 1, 7, 9, 0),
            Utc(2026, 1, 8, 17, 0));

        using (var response = await client.DeleteAsync(
                   $"/v1/bookings/{twoDay.BookingId}/slots/{twoDay.SlotIds[0]}"))
        {
            await AssertNoContentAsync(response);
        }
        Assert.Null(await _scope.GetParentCancellationAsync(twoDay.BookingId));
        var afterFirst = await _scope.GetPersistedSlotsAsync(twoDay.BookingId);
        Assert.Equal(firstCancelTime, afterFirst[0].CancelledAtUtc);
        Assert.Null(afterFirst[1].CancelledAtUtc);

        factory.FakeTime.SetUtcNow(rollupTime);
        using (var response = await client.DeleteAsync(
                   $"/v1/bookings/{twoDay.BookingId}/slots/{twoDay.SlotIds[1]}"))
        {
            await AssertNoContentAsync(response);
        }
        Assert.Equal(rollupTime, await _scope.GetParentCancellationAsync(twoDay.BookingId));
        var rolledUpParent = await GetRequiredParentAsync(twoDay.BookingId);
        var rolledUpSlots = await _scope.GetPersistedSlotDetailsAsync(twoDay.BookingId);
        Assert.Equal(firstCancelTime, rolledUpSlots[0].CancelledAtUtc);
        Assert.Equal(rollupTime, rolledUpSlots[1].CancelledAtUtc);

        factory.FakeTime.SetUtcNow(duplicateAttemptTime);
        var parentPath = $"/v1/bookings/{twoDay.BookingId}";
        using (var response = await client.DeleteAsync(parentPath))
        {
            await AssertCancellationConflictAsync(response, parentPath, userId, "RIVA-6 Last Slot");
        }
        await AssertUnchangedAsync(rolledUpParent, rolledUpSlots);

        factory.FakeTime.SetUtcNow(soleCancelTime);
        var sole = await _scope.SeedBookingAsync(
            roomId, userId,
            Utc(2026, 1, 9, 10, 0),
            Utc(2026, 1, 9, 11, 0));
        using var soleResponse = await client.DeleteAsync(
            $"/v1/bookings/{sole.BookingId}/slots/{sole.SlotIds[0]}");
        await AssertNoContentAsync(soleResponse);
        Assert.Equal(soleCancelTime, await _scope.GetParentCancellationAsync(sole.BookingId));
        Assert.Equal(soleCancelTime, Assert.Single(await _scope.GetPersistedSlotsAsync(sole.BookingId)).CancelledAtUtc);
    }

    /// <summary>
    /// Verifies rollup counts all non-cancelled children without a temporal predicate, so elapsed Past children keep the parent non-cancelled.
    /// </summary>
    /// <returns>A task representing the asynchronous non-temporal rollup count test.</returns>
    [Fact]
    public async Task Cancelling_last_upcoming_slot_keeps_parent_active_when_only_elapsed_non_cancelled_slots_remain()
    {
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Non-temporal Rollup");
        // Day 1 ends at Now (elapsed Past, non-cancelled); Day 2 was already cancelled; Day 3 is Upcoming.
        var seeded = await _scope.SeedBookingAsync(
            roomId, userId,
            Now.AddHours(-10),
            Now.AddDays(1).AddHours(14),
            createdAtUtc: Now.AddDays(-2),
            slotCancellation: [null, Now.AddHours(-5), null]);
        var beforeParent = await GetRequiredParentAsync(seeded.BookingId);

        using var response = await _client.DeleteAsync(
            $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[2]}");

        await AssertNoContentAsync(response);
        var afterParent = await GetRequiredParentAsync(seeded.BookingId);
        AssertParentAudit(beforeParent, afterParent, null);
        var afterSlots = await _scope.GetPersistedSlotsAsync(seeded.BookingId);
        Assert.Null(afterSlots[0].CancelledAtUtc);
        Assert.Equal(Now.AddHours(-5), afterSlots[1].CancelledAtUtc);
        Assert.Equal(Now, afterSlots[2].CancelledAtUtc);

        using var pastResponse = await _client.GetAsync($"/v1/bookings/past?roomId={roomId}");
        using var pastDocument = await ReadBookingListAsync(pastResponse);
        var pastParent = Assert.Single(pastDocument.RootElement.EnumerateArray());
        Assert.Equal(seeded.BookingId, Id(pastParent));
        Assert.Equal(new[] { seeded.SlotIds[0] }, SlotIds(pastParent));
    }

    /// <summary>
    /// Verifies DELETE-driven Q23: cancelled trailing days disappear, elapsed remaining days move to past, and the original parent stays active.
    /// </summary>
    /// <returns>A task representing the asynchronous unshared-clock active-to-past transition test.</returns>
    [Fact]
    public async Task Cancelling_trailing_slots_then_advancing_time_moves_original_parent_to_past_with_only_elapsed_active_children()
    {
        // Unshared factory required because FakeTimeProvider is monotonic and this test advances past Tuesday midnight.
        using var factory = new BookingApiFactory(_postgres);
        factory.FakeTime.SetUtcNow(Tuesday);
        using var client = factory.CreateClient();
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Q23 Transition");
        var seeded = await SeedMondayThroughThursdayAsync(roomId, userId);
        var parent = await GetRequiredParentAsync(seeded.BookingId);

        foreach (var slotId in seeded.SlotIds.Skip(2))
        {
            using var response = await client.DeleteAsync(
                $"/v1/bookings/{seeded.BookingId}/slots/{slotId}");
            await AssertNoContentAsync(response);
        }

        factory.FakeTime.SetUtcNow(WednesdayMidnight.AddHours(1));
        foreach (var path in new[]
                 {
                     $"/v1/bookings?roomId={roomId}",
                     $"/v1/rooms/{roomId}/bookings",
                     $"/v1/users/{userId}/bookings"
                 })
        {
            using var response = await client.GetAsync(path);
            using var document = await ReadBookingListAsync(response);
            Assert.DoesNotContain(
                document.RootElement.EnumerateArray(),
                item => Id(item) == seeded.BookingId);
        }

        using var pastResponse = await client.GetAsync(
            $"/v1/bookings/past?roomId={roomId}&userId={userId}");
        using var pastDocument = await ReadBookingListAsync(pastResponse);
        var pastParent = Assert.Single(pastDocument.RootElement.EnumerateArray());
        Assert.Equal(seeded.BookingId, Id(pastParent));
        Assert.Equal(new[] { seeded.SlotIds[1], seeded.SlotIds[0] }, SlotIds(pastParent));
        Assert.DoesNotContain(seeded.SlotIds[2], SlotIds(pastParent));
        Assert.DoesNotContain(seeded.SlotIds[3], SlotIds(pastParent));
        Assert.All(
            pastParent.GetProperty("slots").EnumerateArray(),
            slot => Assert.Equal("Past", slot.GetProperty("status").GetString()));

        var afterParent = await GetRequiredParentAsync(seeded.BookingId);
        AssertParentAudit(parent, afterParent, null);
        var afterSlots = await _scope.GetPersistedSlotsAsync(seeded.BookingId);
        Assert.Null(afterSlots[0].CancelledAtUtc);
        Assert.Null(afterSlots[1].CancelledAtUtc);
        Assert.Equal(Tuesday, afterSlots[2].CancelledAtUtc);
        Assert.Equal(Tuesday, afterSlots[3].CancelledAtUtc);
    }

    /// <summary>
    /// Verifies concurrent cancellation of different final active slots cannot leave an active parent with zero non-cancelled children or emit a 500.
    /// </summary>
    /// <returns>A task representing the asynchronous distinct-final-slot serialization race.</returns>
    [Fact]
    public async Task Concurrent_distinct_final_slot_cancellations_commit_parent_rollup_without_zero_orphan_or_500()
    {
        using var firstClient = _factory.CreateClient();
        using var secondClient = _factory.CreateClient();
        var roomId = await _scope.CreateRoomAsync();
        var userId = await _scope.CreateUserAsync("RIVA-6 Final Slot Race");
        var seeded = await _scope.SeedBookingAsync(
            roomId, userId,
            Utc(2026, 1, 7, 9, 0),
            Utc(2026, 1, 8, 17, 0));

        var responses = await Task.WhenAll(
            firstClient.DeleteAsync($"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[0]}"),
            secondClient.DeleteAsync($"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[1]}"));

        using var firstResponse = responses[0];
        using var secondResponse = responses[1];
        Assert.All(responses, response => Assert.NotEqual(HttpStatusCode.InternalServerError, response.StatusCode));
        await AssertNoContentAsync(firstResponse);
        await AssertNoContentAsync(secondResponse);

        Assert.Equal(Now, await _scope.GetParentCancellationAsync(seeded.BookingId));
        var slots = await _scope.GetPersistedSlotsAsync(seeded.BookingId);
        Assert.Equal(2, slots.Length);
        Assert.All(slots, slot => Assert.Equal(Now, slot.CancelledAtUtc));

        await using var connection = await OpenConnectionAsync();
        var activeOrphans = await connection.ExecuteScalarAsync<long>(
            """
            SELECT COUNT(*)
            FROM bookings AS b
            WHERE b.booking_id = @BookingId
              AND b.cancelled_at_utc IS NULL
              AND NOT EXISTS (
                  SELECT 1
                  FROM booking_slots AS s
                  WHERE s.booking_id = b.booking_id
                    AND s.cancelled_at_utc IS NULL);
            """,
            new { seeded.BookingId });
        Assert.Equal(0L, activeOrphans);
    }

    /// <summary>
    /// Disposes the shared-host client and removes only rooms, users, parents, and slots owned by this test instance.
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
    /// Opens a real PostgreSQL connection on the collection-owned data source for focused scoped assertions.
    /// </summary>
    /// <returns>An open connection owned by the caller.</returns>
    private async Task<Npgsql.NpgsqlConnection> OpenConnectionAsync() =>
        await _postgres.DataSource.OpenConnectionAsync();

    /// <summary>
    /// Seeds a four-day booking anchored at the shared InitialUtc clock so Day 1 is Past, Day 2 is InProgress, and Days 3–4 are Upcoming.
    /// </summary>
    /// <param name="roomId">Existing test-owned room.</param>
    /// <param name="userId">Existing test-owned active user.</param>
    /// <returns>The generated parent and ascending child identifiers.</returns>
    private Task<(Guid BookingId, Guid[] SlotIds)> SeedInProgressFourDayAtNowAsync(Guid roomId, Guid userId) =>
        _scope.SeedBookingAsync(
            roomId,
            userId,
            Now.AddHours(-11),
            Now.AddDays(2).AddHours(23),
            createdAtUtc: Now.AddDays(-2));

    /// <summary>
    /// Seeds a Monday 13:00Z through Thursday 23:00Z four-slot booking for the Tuesday 10:00Z time-advancing scenarios.
    /// </summary>
    /// <param name="roomId">Existing test-owned room.</param>
    /// <param name="userId">Existing test-owned active user.</param>
    /// <returns>The generated parent and ascending child identifiers.</returns>
    private Task<(Guid BookingId, Guid[] SlotIds)> SeedMondayThroughThursdayAsync(Guid roomId, Guid userId) =>
        _scope.SeedBookingAsync(roomId, userId, MondayStart, ThursdayEnd, createdAtUtc: Now);

    /// <summary>
    /// Seeds an upcoming one-hour booking on a January day using direct SQL for cutoff and lookup fixtures.
    /// </summary>
    /// <param name="roomId">Existing test-owned room.</param>
    /// <param name="userId">Existing test-owned active user.</param>
    /// <param name="day">January 2026 UTC day.</param>
    /// <returns>The generated parent and sole child identifiers.</returns>
    private Task<(Guid BookingId, Guid[] SlotIds)> SeedUpcomingAsync(Guid roomId, Guid userId, int day)
    {
        var start = Utc(2026, 1, day, 9, 0);
        return _scope.SeedBookingAsync(roomId, userId, start, start.AddHours(1));
    }

    /// <summary>
    /// Creates a genuine upcoming booking through POST and validates its 201 identity and generated ascending slot IDs.
    /// </summary>
    /// <param name="client">HTTP client bound to the scenario's factory and fake clock.</param>
    /// <param name="roomId">Existing test-owned room.</param>
    /// <param name="userId">Existing active test user.</param>
    /// <param name="startUtc">Inclusive upcoming UTC start.</param>
    /// <param name="endUtc">Exclusive upcoming UTC end.</param>
    /// <returns>The generated parent ID and ascending child IDs.</returns>
    private static async Task<(Guid BookingId, Guid[] SlotIds)> CreateBookingAsync(
        HttpClient client,
        Guid roomId,
        Guid userId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc)
    {
        var json = JsonSerializer.Serialize(new
        {
            roomId,
            userId,
            startUtc = FormatUtc(startUtc),
            endUtc = FormatUtc(endUtc)
        });
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        using var response = await client.PostAsync("/v1/bookings", content);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var document = await ReadJsonAsync(response);
        var bookingId = document.RootElement.GetProperty("bookingId").GetGuid();
        Assert.NotEqual(Guid.Empty, bookingId);
        Assert.Equal($"/v1/bookings/{bookingId}", response.Headers.Location?.OriginalString);
        Assert.Equal(roomId, document.RootElement.GetProperty("roomId").GetGuid());
        Assert.Equal(userId, document.RootElement.GetProperty("bookedByUserId").GetGuid());
        var slotIds = SlotIds(document.RootElement);
        Assert.NotEmpty(slotIds);
        Assert.All(slotIds, slotId => Assert.NotEqual(Guid.Empty, slotId));
        return (bookingId, slotIds);
    }

    /// <summary>
    /// Asserts a successful DELETE is exactly 204 with no response body.
    /// </summary>
    /// <param name="response">Completed DELETE response.</param>
    /// <returns>A task representing the asynchronous no-content assertion.</returns>
    private static async Task AssertNoContentAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(string.Empty, await response.Content.ReadAsStringAsync());
    }

    /// <summary>
    /// Asserts cancellation-state conflicts use RFC 7807, expose only an acceptable empty conflicts extension, and contain no booker identity.
    /// </summary>
    /// <param name="response">Completed duplicate-cancellation response.</param>
    /// <param name="path">Expected request-path instance.</param>
    /// <param name="userId">Booker ID that must not leak.</param>
    /// <param name="userName">Booker display name that must not leak.</param>
    /// <returns>A task representing the asynchronous conflict assertions.</returns>
    private static async Task AssertCancellationConflictAsync(
        HttpResponseMessage response,
        string path,
        Guid userId,
        string userName)
    {
        var (document, body) = await ReadProblemAsync(
            response, HttpStatusCode.Conflict, "Conflict", path);
        using (document)
        {
            var conflicts = document.RootElement.GetProperty("conflicts");
            Assert.Equal(JsonValueKind.Array, conflicts.ValueKind);
            Assert.Empty(conflicts.EnumerateArray());
        }

        Assert.DoesNotContain(userId.ToString(), body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(userName, body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("bookedByUserId", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("bookedByUserName", body, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Loads a required parent and fails substantively if cancellation physically deleted it.
    /// </summary>
    /// <param name="bookingId">Expected retained parent ID.</param>
    /// <returns>The complete persisted parent.</returns>
    private async Task<Booking> GetRequiredParentAsync(Guid bookingId)
    {
        var parent = await _scope.GetParentAsync(bookingId);
        Assert.NotNull(parent);
        return parent;
    }

    /// <summary>
    /// Verifies a rejected operation changed no parent identity, ownership, span, creation, cancellation, or child audit fields.
    /// </summary>
    /// <param name="beforeParent">Parent snapshot before the rejected request.</param>
    /// <param name="beforeSlots">Ordered child snapshots before the rejected request.</param>
    /// <returns>A task representing the asynchronous direct-PostgreSQL comparison.</returns>
    private async Task AssertUnchangedAsync(Booking beforeParent, BookingSlot[] beforeSlots)
    {
        var afterParent = await GetRequiredParentAsync(beforeParent.BookingId);
        AssertParentEqual(beforeParent, afterParent);
        var afterSlots = await _scope.GetPersistedSlotDetailsAsync(beforeParent.BookingId);
        Assert.Equal(beforeSlots.Length, afterSlots.Length);
        for (var index = 0; index < beforeSlots.Length; index++)
        {
            AssertSlotEqual(beforeSlots[index], afterSlots[index]);
        }
    }

    /// <summary>
    /// Compares all immutable parent fields while requiring the expected post-operation cancellation timestamp.
    /// </summary>
    /// <param name="before">Parent snapshot before cancellation.</param>
    /// <param name="after">Retained parent after the operation.</param>
    /// <param name="expectedCancellation">Expected parent cancellation value.</param>
    private static void AssertParentAudit(
        Booking before,
        Booking after,
        DateTimeOffset? expectedCancellation)
    {
        Assert.Equal(before.BookingId, after.BookingId);
        Assert.Equal(before.RoomId, after.RoomId);
        Assert.Equal(before.BookedByUserId, after.BookedByUserId);
        Assert.Equal(before.BookingStartUtc, after.BookingStartUtc);
        Assert.Equal(before.BookingEndUtc, after.BookingEndUtc);
        Assert.Equal(before.CreatedAtUtc, after.CreatedAtUtc);
        Assert.Equal(expectedCancellation, after.CancelledAtUtc);
    }

    /// <summary>
    /// Compares every persisted parent field, including cancellation when validating failed-write atomicity.
    /// </summary>
    /// <param name="expected">Expected parent snapshot.</param>
    /// <param name="actual">Actual retained parent.</param>
    private static void AssertParentEqual(Booking expected, Booking actual) =>
        AssertParentAudit(expected, actual, expected.CancelledAtUtc);

    /// <summary>
    /// Compares all immutable child fields while requiring the expected post-operation cancellation timestamp.
    /// </summary>
    /// <param name="before">Child snapshot before cancellation.</param>
    /// <param name="after">Retained child after the operation.</param>
    /// <param name="expectedCancellation">Expected child cancellation value.</param>
    private static void AssertSlotAudit(
        BookingSlot before,
        BookingSlot after,
        DateTimeOffset? expectedCancellation)
    {
        Assert.Equal(before.BookingSlotId, after.BookingSlotId);
        Assert.Equal(before.BookingId, after.BookingId);
        Assert.Equal(before.RoomId, after.RoomId);
        Assert.Equal(before.SlotDateUtc, after.SlotDateUtc);
        Assert.Equal(before.SlotStartUtc, after.SlotStartUtc);
        Assert.Equal(before.SlotEndUtc, after.SlotEndUtc);
        Assert.Equal(expectedCancellation, after.CancelledAtUtc);
    }

    /// <summary>
    /// Compares every persisted child field, including cancellation when validating failed-write atomicity.
    /// </summary>
    /// <param name="expected">Expected child snapshot.</param>
    /// <param name="actual">Actual retained child.</param>
    private static void AssertSlotEqual(BookingSlot expected, BookingSlot actual) =>
        AssertSlotAudit(expected, actual, expected.CancelledAtUtc);
}
