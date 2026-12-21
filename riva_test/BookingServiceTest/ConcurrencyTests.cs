// File: ConcurrencyTests.cs
// RIVA-7 full-pipeline race and load tests proving PostgreSQL-backed creation, cancellation, and read invariants.

using System.Net;
using System.Text;
using System.Text.Json;
using BookingServiceTest.Snapshots;
using Dapper;
using RivaBookingService.Models;
using Xunit;
using static BookingServiceTest.ApiResponseAssertions;
using static BookingServiceTest.BookingAuditAssertions;
using static BookingServiceTest.BookingPostTestHelper;
using static BookingServiceTest.ConflictResponseAssertions;
using static BookingServiceTest.CreatedBookingResponseAssertions;
using static BookingServiceTest.NoContentResponseAssertions;
using static BookingServiceTest.TestTimestamps;
using PostOperation = (System.Guid RoomId, System.Guid UserId, System.DateTimeOffset StartUtc, System.DateTimeOffset EndUtc, BookingServiceTest.BookingApiFactory Factory);
using TimedOperation = (string Path, System.DateTimeOffset OperationUtc, BookingServiceTest.BookingApiFactory Factory);

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class ConcurrencyTests : IAsyncLifetime
{
    private readonly BookingApiFixture _fixture;
    private readonly ListReadTestScope _scope;

    /// <summary>
    /// Creates each race against the shared real API/database while keeping all created rooms and users test-owned.
    /// </summary>
    /// <param name="fixture">Collection-owned API host and PostgreSQL fixture.</param>
    public ConcurrencyTests(BookingApiFixture fixture)
    {
        RivaBookingService.Infrastructure.DateOnlyTypeHandler.EnsureRegistered();
        _fixture = fixture;
        _scope = new ListReadTestScope(fixture.Postgres.DataSource);
    }

    /// <summary>
    /// Completes initialization without changing the shared fake UTC clock.
    /// </summary>
    /// <returns>A completed task.</returns>
    public Task InitializeAsync() => Task.CompletedTask;

    /// <summary>
    /// Releases exactly two overlapping single-day POSTs and proves only the actual winner persists.
    /// </summary>
    /// <returns>A task representing the HTTP and direct-PostgreSQL assertions.</returns>
    [Fact]
    public async Task Race_1_same_room_overlapping_single_day_posts_have_exactly_one_atomic_winner()
    {
        var roomId = await _scope.CreateRoomAsync();
        var first = new PostOperation(roomId, SeedTestData.UsersById[0].UserId,
            Utc(2026, 1, 10, 10, 0), Utc(2026, 1, 10, 11, 0), _fixture.Factory);
        var second = new PostOperation(roomId, SeedTestData.UsersById[1].UserId,
            Utc(2026, 1, 10, 10, 30), Utc(2026, 1, 10, 11, 30), _fixture.Factory);

        var results = await LaunchPostsAsync([first, second]);
        try
        {
            Assert.Equal(2, results.Length);
            Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.Created));
            Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.Conflict));
            Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));

            var winnerResult = results.Single(result => result.Response.StatusCode == HttpStatusCode.Created);
            var loserResult = results.Single(result => result.Response.StatusCode == HttpStatusCode.Conflict);
            var winner = await ReadCreatedAsync(winnerResult.Response, winnerResult.Operation);
            var winnerSlots = ResponseRanges(winner);
            await AssertPostConflictAsync(
                loserResult.Response, loserResult.Operation.StartUtc, loserResult.Operation.EndUtc, Participants(first, second), true, winnerSlots);

            await AssertRoomStateAsync([roomId], 1, 1, 1, 1);
            await AssertOnlyWinnersAsync([roomId], [winner]);
            await AssertWinnerAsync(winnerResult.Operation, winner);
        }
        finally
        {
            DisposeResponses(results);
        }
    }

    /// <summary>
    /// Races both required multi-day variants, allowing either request to win without leaving loser or partial rows.
    /// </summary>
    /// <param name="multiDayAgainstMultiDay">Selects multi-day versus multi-day instead of three-day versus 15 minutes.</param>
    /// <returns>A task representing the parameterized race and rollback assertions.</returns>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Race_2_multi_day_creation_races_are_atomic(bool multiDayAgainstMultiDay)
    {
        var roomId = await _scope.CreateRoomAsync();
        var first = new PostOperation(roomId, SeedTestData.UsersById[2].UserId,
            Utc(2026, 1, 11, 10, 0), Utc(2026, 1, 13, 14, 0), _fixture.Factory);
        var second = multiDayAgainstMultiDay
            ? new PostOperation(roomId, SeedTestData.UsersById[3].UserId,
                Utc(2026, 1, 12, 9, 0), Utc(2026, 1, 14, 9, 0), _fixture.Factory)
            : new PostOperation(roomId, SeedTestData.UsersById[3].UserId,
                Utc(2026, 1, 12, 12, 0), Utc(2026, 1, 12, 12, 15), _fixture.Factory);

        var results = await LaunchPostsAsync([first, second]);
        try
        {
            Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.Created));
            Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.Conflict));
            Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));

            var winnerResult = results.Single(result => result.Response.StatusCode == HttpStatusCode.Created);
            var loserResult = results.Single(result => result.Response.StatusCode == HttpStatusCode.Conflict);
            var winner = await ReadCreatedAsync(winnerResult.Response, winnerResult.Operation);
            var expectedSlots = ListReadTestScope.SplitDaily(winnerResult.Operation.StartUtc, winnerResult.Operation.EndUtc);
            await AssertPostConflictAsync(
                loserResult.Response, loserResult.Operation.StartUtc, loserResult.Operation.EndUtc, Participants(first, second), true, ResponseRanges(winner));

            await AssertRoomStateAsync([roomId], 1, 1, expectedSlots.Count, expectedSlots.Count);
            await AssertOnlyWinnersAsync([roomId], [winner]);
            await AssertWinnerAsync(winnerResult.Operation, winner);
        }
        finally
        {
            DisposeResponses(results);
        }
    }

    /// <summary>
    /// Releases identical windows in two owned rooms and proves unrelated rooms both commit independently.
    /// </summary>
    /// <returns>A task representing the two-room race and exact per-room persistence checks.</returns>
    [Fact]
    public async Task Race_3_different_rooms_identical_window_both_commit()
    {
        var firstRoom = await _scope.CreateRoomAsync();
        var secondRoom = await _scope.CreateRoomAsync();
        var start = Utc(2026, 1, 12, 10, 0);
        var end = start.AddHours(1);
        var first = new PostOperation(firstRoom, SeedTestData.UsersById[0].UserId, start, end, _fixture.Factory);
        var second = new PostOperation(secondRoom, SeedTestData.UsersById[1].UserId, start, end, _fixture.Factory);

        var results = await LaunchPostsAsync([first, second]);
        try
        {
            Assert.All(results, result => Assert.Equal(HttpStatusCode.Created, result.Response.StatusCode));
            var winners = new List<JsonElement>();
            foreach (var result in results)
            {
                var winner = await ReadCreatedAsync(result.Response, result.Operation);
                winners.Add(winner);
                await AssertWinnerAsync(result.Operation, winner);
            }

            await AssertRoomStateAsync([firstRoom, secondRoom], 2, 2, 2, 2);
            await AssertOnlyWinnersAsync([firstRoom, secondRoom], winners);
            Assert.Equal(2, winners.Select(Id).Distinct().Count());
        }
        finally
        {
            DisposeResponses(results);
        }
    }

    /// <summary>
    /// Releases same-room adjacent half-open ranges and proves their shared endpoint is not an overlap.
    /// </summary>
    /// <returns>A task representing the adjacency race and exact geometry assertions.</returns>
    [Fact]
    public async Task Race_4_same_room_adjacent_half_open_windows_both_commit()
    {
        var roomId = await _scope.CreateRoomAsync();
        var start = Utc(2026, 1, 13, 10, 0);
        var middle = start.AddHours(1);
        var end = middle.AddHours(1);
        var first = new PostOperation(roomId, SeedTestData.UsersById[4].UserId, start, middle, _fixture.Factory);
        var second = new PostOperation(roomId, SeedTestData.UsersById[5].UserId, middle, end, _fixture.Factory);

        var results = await LaunchPostsAsync([first, second]);
        try
        {
            Assert.All(results, result => Assert.Equal(HttpStatusCode.Created, result.Response.StatusCode));
            var winners = new List<JsonElement>();
            foreach (var result in results)
            {
                var winner = await ReadCreatedAsync(result.Response, result.Operation);
                winners.Add(winner);
                await AssertWinnerAsync(result.Operation, winner);
            }

            await AssertRoomStateAsync([roomId], 2, 2, 2, 2);
            await AssertOnlyWinnersAsync([roomId], winners);
            var persisted = (await Task.WhenAll(winners.Select(winner => _scope.GetPersistedSlotDetailsAsync(Id(winner)))))
                .SelectMany(slots => slots).OrderBy(slot => slot.SlotStartUtc).ToArray();
            Assert.Equal((start, middle), (persisted[0].SlotStartUtc, persisted[0].SlotEndUtc));
            Assert.Equal((middle, end), (persisted[1].SlotStartUtc, persisted[1].SlotEndUtc));
        }
        finally
        {
            DisposeResponses(results);
        }
    }

    /// <summary>
    /// Races duplicate full cancellations under distinct fixed caller clocks and proves later duplicates cannot overwrite the winner.
    /// </summary>
    /// <returns>A task representing timestamp-sensitive cancellation and retained-audit assertions.</returns>
    [Fact]
    public async Task Race_5_duplicate_full_cancellations_preserve_the_actual_winners_timestamp()
    {
        var roomId = await _scope.CreateRoomAsync();
        var user = await CreateOwnedUserAsync("RIVA-7 Race 5");
        var start = Utc(2026, 1, 14, 10, 0);
        var seeded = await _scope.SeedBookingAsync(roomId, user.UserId, start, start.AddHours(1), createdAtUtc: BookingApiFactory.InitialUtc);
        var beforeParent = await GetRequiredParentAsync(_scope, seeded.BookingId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var path = $"/v1/bookings/{seeded.BookingId}";
        var factories = new List<BookingApiFactory>();

        try
        {
            var firstTime = BookingApiFactory.InitialUtc.AddHours(1);
            var secondTime = BookingApiFactory.InitialUtc.AddHours(2);
            var firstFactory = CreateFactoryAt(firstTime, factories);
            var secondFactory = CreateFactoryAt(secondTime, factories);
            var results = await LaunchDeletesAsync([
                new TimedOperation(path, firstTime, firstFactory),
                new TimedOperation(path, secondTime, secondFactory)]);
            DateTimeOffset winnerTime;
            try
            {
                Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.NoContent));
                Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.Conflict));
                Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));
                var winner = results.Single(result => result.Response.StatusCode == HttpStatusCode.NoContent);
                var loser = results.Single(result => result.Response.StatusCode == HttpStatusCode.Conflict);
                winnerTime = winner.Operation.OperationUtc;
                await AssertNoContentAsync(winner.Response);
                await AssertCancellationConflictAsync(loser.Response, path, [user]);
                Assert.NotEqual(firstTime, secondTime);

                await AssertAuditAsync(_scope, beforeParent, beforeSlots, winnerTime, [winnerTime]);
                Assert.NotEqual(loser.Operation.OperationUtc, await _scope.GetParentCancellationAsync(seeded.BookingId));
                await AssertRoomStateAsync([roomId], 1, 0, 1, 0);
            }
            finally
            {
                DisposeResponses(results);
            }

            var laterFactory = CreateFactoryAt(BookingApiFactory.InitialUtc.AddHours(3), factories);
            using var laterClient = laterFactory.CreateClient();
            using var laterResponse = await laterClient.DeleteAsync(path);
            await AssertCancellationConflictAsync(laterResponse, path, [user]);
            await AssertAuditAsync(_scope, beforeParent, beforeSlots, winnerTime, [winnerTime]);
            await AssertRoomStateAsync([roomId], 1, 0, 1, 0);
        }
        finally
        {
            DisposeFactories(factories);
        }
    }

    /// <summary>
    /// Races duplicate last-active-slot cancellations and preserves both the winner's timestamps and an older child sentinel.
    /// </summary>
    /// <returns>A task representing cross-request slot cancellation and immutable-audit assertions.</returns>
    [Fact]
    public async Task Race_6_duplicate_last_active_slot_cancellations_rollup_once_and_preserve_old_timestamp()
    {
        var roomId = await _scope.CreateRoomAsync();
        var user = await CreateOwnedUserAsync("RIVA-7 Race 6");
        var start = Utc(2026, 1, 15, 10, 0);
        var createdAtUtc = BookingApiFactory.InitialUtc.AddHours(-3);
        var oldCancellation = BookingApiFactory.InitialUtc.AddHours(-1);
        var seeded = await _scope.SeedBookingAsync(roomId, user.UserId, start, start.AddDays(1).AddHours(7),
            createdAtUtc: createdAtUtc, slotCancellation: [oldCancellation, null]);
        var beforeParent = await GetRequiredParentAsync(_scope, seeded.BookingId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var path = $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[1]}";
        var factories = new List<BookingApiFactory>();

        try
        {
            var firstTime = BookingApiFactory.InitialUtc.AddHours(1);
            var secondTime = BookingApiFactory.InitialUtc.AddHours(2);
            var results = await LaunchDeletesAsync([
                new TimedOperation(path, firstTime, CreateFactoryAt(firstTime, factories)),
                new TimedOperation(path, secondTime, CreateFactoryAt(secondTime, factories))]);
            DateTimeOffset winnerTime;
            try
            {
                Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.NoContent));
                Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.Conflict));
                Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));
                var winner = results.Single(result => result.Response.StatusCode == HttpStatusCode.NoContent);
                var loser = results.Single(result => result.Response.StatusCode == HttpStatusCode.Conflict);
                winnerTime = winner.Operation.OperationUtc;
                await AssertNoContentAsync(winner.Response);
                await AssertCancellationConflictAsync(loser.Response, path, [user]);
                await AssertAuditAsync(_scope, beforeParent, beforeSlots, winnerTime, [oldCancellation, winnerTime]);
            }
            finally
            {
                DisposeResponses(results);
            }

            var laterFactory = CreateFactoryAt(BookingApiFactory.InitialUtc.AddHours(3), factories);
            using var laterClient = laterFactory.CreateClient();
            using var laterResponse = await laterClient.DeleteAsync(path);
            await AssertCancellationConflictAsync(laterResponse, path, [user]);
            await AssertAuditAsync(_scope, beforeParent, beforeSlots, winnerTime, [oldCancellation, winnerTime]);
            await AssertRoomStateAsync([roomId], 1, 0, 2, 0);
        }
        finally
        {
            DisposeFactories(factories);
        }
    }

    /// <summary>
    /// Releases exactly 100 mutually overlapping POSTs and requires one winner, 99 detailed private conflicts, and one persisted generation.
    /// </summary>
    /// <returns>A task representing the single-room load burst and pool/deadlock-sensitive assertions.</returns>
    [Fact]
    public async Task Race_7_one_hundred_request_single_room_burst_has_one_winner_and_99_conflicts()
    {
        var roomId = await _scope.CreateRoomAsync();
        var day = Utc(2026, 1, 17, 0, 0);
        var requests = Enumerable.Range(0, 100).Select(index => new PostOperation(
            roomId,
            SeedTestData.UsersById[index % SeedTestData.UsersById.Length].UserId,
            day.AddHours(10).AddMinutes(15 * (index % 4)),
            day.AddHours(11).AddMinutes(15 + 15 * (index % 3)),
            _fixture.Factory)).ToArray();

        var results = await LaunchPostsAsync(requests);
        try
        {
            Assert.Equal(100, results.Length);
            Assert.Equal(1, results.Count(result => result.Response.StatusCode == HttpStatusCode.Created));
            Assert.Equal(99, results.Count(result => result.Response.StatusCode == HttpStatusCode.Conflict));
            Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));
            var winnerResult = results.Single(result => result.Response.StatusCode == HttpStatusCode.Created);
            var winner = await ReadCreatedAsync(winnerResult.Response, winnerResult.Operation);
            var participants = SeedTestData.UsersById.ToArray();
            foreach (var loser in results.Where(result => result.Response.StatusCode == HttpStatusCode.Conflict))
            {
                await AssertPostConflictAsync(loser.Response, loser.Operation.StartUtc, loser.Operation.EndUtc, participants, true, ResponseRanges(winner));
            }

            await AssertRoomStateAsync([roomId], 1, 1, 1, 1);
            await AssertOnlyWinnersAsync([roomId], [winner]);
            await AssertWinnerAsync(winnerResult.Operation, winner);
        }
        finally
        {
            DisposeResponses(results);
        }
    }

    /// <summary>
    /// Releases exactly 20 identical-window POSTs into each of five seeded rooms and cleans only this scenario's unique window.
    /// </summary>
    /// <returns>A task representing five-room contention, per-room winner, privacy, and scoped cleanup assertions.</returns>
    [Fact]
    public async Task Race_8_one_hundred_request_five_room_burst_has_exactly_one_winner_per_room()
    {
        var start = Utc(2027, 3, 10, 10, 0);
        var end = start.AddHours(1);
        var roomIds = SeedTestData.RoomsById.Select(room => room.RoomId).ToArray();
        var baseline = await GetWindowCountsAsync(roomIds, start, end);
        Assert.Equal((0L, 0L, 0L, 0L), baseline);
        var requests = Enumerable.Range(0, 100).Select(index => new PostOperation(
            roomIds[index / 20],
            SeedTestData.UsersById[index % SeedTestData.UsersById.Length].UserId,
            start, end, _fixture.Factory)).ToArray();
        var createdBookingIds = new List<Guid>();

        try
        {
            var results = await LaunchPostsAsync(requests);
            try
            {
                Assert.Equal(100, results.Length);
                Assert.Equal(5, results.Count(result => result.Response.StatusCode == HttpStatusCode.Created));
                Assert.Equal(95, results.Count(result => result.Response.StatusCode == HttpStatusCode.Conflict));
                Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));
                var winnerResults = results.Where(result => result.Response.StatusCode == HttpStatusCode.Created).ToArray();
                var winners = new List<(PostOperation Operation, JsonElement Json)>();
                foreach (var winnerResult in winnerResults)
                {
                    var winner = await ReadCreatedAsync(winnerResult.Response, winnerResult.Operation);
                    createdBookingIds.Add(Id(winner));
                    winners.Add((winnerResult.Operation, winner));
                    await AssertWinnerAsync(winnerResult.Operation, winner);
                }

                Assert.Equal(roomIds.Order(), winners.Select(winner => winner.Operation.RoomId).Order());
                Assert.Equal(5, createdBookingIds.Distinct().Count());
                foreach (var loser in results.Where(result => result.Response.StatusCode == HttpStatusCode.Conflict))
                {
                    var roomWinner = winners.Single(winner => winner.Operation.RoomId == loser.Operation.RoomId);
                    await AssertPostConflictAsync(loser.Response, loser.Operation.StartUtc, loser.Operation.EndUtc, SeedTestData.UsersById, true,
                        ResponseRanges(roomWinner.Json));
                }

                Assert.Equal((5L, 5L, 5L, 5L), await GetWindowCountsAsync(roomIds, start, end));
                await AssertNoWindowOverlapOrOrphansAsync(roomIds, start, end);
            }
            finally
            {
                DisposeResponses(results);
            }
        }
        finally
        {
            await DeleteWindowAsync(roomIds, start, end);
        }

        Assert.Equal(baseline, await GetWindowCountsAsync(roomIds, start, end));
    }

    /// <summary>
    /// Releases 25 deterministic staggered multi-day shapes and derives every expected count and geometry from actual winners.
    /// </summary>
    /// <returns>A task representing deadlock-sensitive creation and complete final-state assertions.</returns>
    [Fact]
    public async Task Race_9_staggered_multi_day_chain_burst_commits_only_complete_nonoverlapping_winners()
    {
        var roomId = await _scope.CreateRoomAsync();
        var day1 = Utc(2026, 1, 20, 0, 0);
        (DateTimeOffset Start, DateTimeOffset End)[] shapes =
        [
            (day1.AddHours(10), day1.AddDays(2).AddHours(17)),
            (day1.AddDays(1).AddHours(9), day1.AddDays(3).AddHours(18)),
            (day1.AddHours(8), day1.AddDays(3).AddHours(19)),
            (day1.AddDays(1).AddHours(11), day1.AddDays(1).AddHours(12)),
            (day1.AddDays(2).AddHours(10), day1.AddDays(4).AddHours(16))
        ];
        var requests = Enumerable.Range(0, 25).Select(index => new PostOperation(
            roomId, SeedTestData.UsersById[index % SeedTestData.UsersById.Length].UserId,
            shapes[index % shapes.Length].Start, shapes[index % shapes.Length].End, _fixture.Factory)).ToArray();

        var results = await LaunchPostsAsync(requests);
        try
        {
            Assert.Equal(25, results.Length);
            Assert.All(results, result => Assert.True(
                result.Response.StatusCode is HttpStatusCode.Created or HttpStatusCode.Conflict,
                $"Unexpected {(int)result.Response.StatusCode} response."));
            var winnerResults = results.Where(result => result.Response.StatusCode == HttpStatusCode.Created).ToArray();
            Assert.NotEmpty(winnerResults);
            var winners = new List<JsonElement>();
            var expectedChildCount = 0;
            foreach (var winnerResult in winnerResults)
            {
                var winner = await ReadCreatedAsync(winnerResult.Response, winnerResult.Operation);
                winners.Add(winner);
                expectedChildCount += ListReadTestScope.SplitDaily(
                    winnerResult.Operation.StartUtc, winnerResult.Operation.EndUtc).Count;
                await AssertWinnerAsync(winnerResult.Operation, winner);
            }

            foreach (var loser in results.Where(result => result.Response.StatusCode == HttpStatusCode.Conflict))
            {
                await AssertPostConflictAsync(loser.Response, loser.Operation.StartUtc, loser.Operation.EndUtc, SeedTestData.UsersById, false);
            }

            await AssertRoomStateAsync([roomId], winners.Count, winners.Count, expectedChildCount, expectedChildCount);
            await AssertOnlyWinnersAsync([roomId], winners);
        }
        finally
        {
            DisposeResponses(results);
        }
    }

    /// <summary>
    /// Races full-parent and day-two cancellation, accepting only the two specified outcomes and validating timestamp ownership.
    /// </summary>
    /// <returns>A task representing cross-tier serialization and old-sentinel preservation checks.</returns>
    [Fact]
    public async Task Race_10_full_delete_versus_single_slot_delete_has_only_two_valid_atomic_outcomes()
    {
        var roomId = await _scope.CreateRoomAsync();
        var user = await CreateOwnedUserAsync("RIVA-7 Race 10");
        var start = Utc(2026, 1, 26, 10, 0);
        var createdAtUtc = BookingApiFactory.InitialUtc.AddHours(-3);
        var oldCancellation = BookingApiFactory.InitialUtc.AddHours(-2);
        var seeded = await _scope.SeedBookingAsync(roomId, user.UserId, start, start.AddDays(2).AddHours(7),
            createdAtUtc: createdAtUtc, slotCancellation: [oldCancellation, null, null]);
        var beforeParent = await GetRequiredParentAsync(_scope, seeded.BookingId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var fullPath = $"/v1/bookings/{seeded.BookingId}";
        var slotPath = $"/v1/bookings/{seeded.BookingId}/slots/{seeded.SlotIds[1]}";
        var factories = new List<BookingApiFactory>();

        try
        {
            var fullTime = BookingApiFactory.InitialUtc.AddHours(1);
            var slotTime = BookingApiFactory.InitialUtc.AddHours(2);
            var results = await LaunchDeletesAsync([
                new TimedOperation(fullPath, fullTime, CreateFactoryAt(fullTime, factories)),
                new TimedOperation(slotPath, slotTime, CreateFactoryAt(slotTime, factories))]);
            try
            {
                Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));
                var full = results[0];
                var slot = results[1];
                Assert.Equal(HttpStatusCode.NoContent, full.Response.StatusCode);
                await AssertNoContentAsync(full.Response);
                Assert.True(slot.Response.StatusCode is HttpStatusCode.NoContent or HttpStatusCode.Conflict,
                    $"Cross-tier slot DELETE returned {(int)slot.Response.StatusCode}.");
                if (slot.Response.StatusCode == HttpStatusCode.NoContent)
                {
                    await AssertNoContentAsync(slot.Response);
                    await AssertAuditAsync(_scope, beforeParent, beforeSlots, fullTime,
                        [oldCancellation, slotTime, fullTime]);
                }
                else
                {
                    await AssertCancellationConflictAsync(slot.Response, slotPath, [user]);
                    await AssertAuditAsync(_scope, beforeParent, beforeSlots, fullTime,
                        [oldCancellation, fullTime, fullTime]);
                }
            }
            finally
            {
                DisposeResponses(results);
            }

            await AssertRoomStateAsync([roomId], 1, 0, 3, 0);
        }
        finally
        {
            DisposeFactories(factories);
        }
    }

    /// <summary>
    /// Releases one full cancellation and exactly 20 same-window rebooking POSTs through one barrier.
    /// </summary>
    /// <returns>A task proving cancelled audit retention and at most one complete active replacement.</returns>
    [Fact]
    public async Task Race_11_full_cancellation_racing_20_rebooking_posts_leaves_at_most_one_active_booking()
    {
        var roomId = await _scope.CreateRoomAsync();
        var originalUser = await CreateOwnedUserAsync("RIVA-7 Race 11 Original");
        var start = Utc(2026, 1, 29, 10, 0);
        var end = start.AddHours(1);
        var seeded = await _scope.SeedBookingAsync(roomId, originalUser.UserId, start, end,
            createdAtUtc: BookingApiFactory.InitialUtc);
        var beforeParent = await GetRequiredParentAsync(_scope, seeded.BookingId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var posts = Enumerable.Range(0, 20).Select(index => new PostOperation(
            roomId, SeedTestData.UsersById[index % SeedTestData.UsersById.Length].UserId,
            start, end, _fixture.Factory)).ToArray();
        var factories = new List<BookingApiFactory>();
        var deleteTime = BookingApiFactory.InitialUtc.AddHours(1);
        var deleteFactory = CreateFactoryAt(deleteTime, factories);
        var deletePath = $"/v1/bookings/{seeded.BookingId}";
        var operations = new List<(int Operation, BookingApiFactory Factory, HttpMethod Method, string Path, string? Json)>
        {
            (0, deleteFactory, HttpMethod.Delete, deletePath, null)
        };
        operations.AddRange(posts.Select((post, index) =>
            (index + 1, post.Factory, HttpMethod.Post, "/v1/bookings", (string?)SerializeBookingRequest(post.RoomId, post.UserId, post.StartUtc, post.EndUtc))));

        try
        {
            var results = await LaunchAsync(operations);
            try
            {
                var delete = results.Single(result => result.Operation == 0);
                Assert.Equal(HttpStatusCode.NoContent, delete.Response.StatusCode);
                await AssertNoContentAsync(delete.Response);
                var postResults = results.Where(result => result.Operation > 0).ToArray();
                Assert.Equal(20, postResults.Length);
                Assert.True(postResults.Count(result => result.Response.StatusCode == HttpStatusCode.Created) <= 1);
                Assert.All(postResults, result => Assert.True(
                    result.Response.StatusCode is HttpStatusCode.Created or HttpStatusCode.Conflict));
                Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));

                var winners = new List<JsonElement>();
                foreach (var result in postResults)
                {
                    var post = posts[result.Operation - 1];
                    if (result.Response.StatusCode == HttpStatusCode.Created)
                    {
                        var winner = await ReadCreatedAsync(result.Response, post);
                        winners.Add(winner);
                        await AssertWinnerAsync(post, winner);
                    }
                    else
                    {
                        var participants = SeedTestData.UsersById.Concat([originalUser]).ToArray();
                        await AssertPostConflictAsync(result.Response, post.StartUtc, post.EndUtc, participants, false);
                    }
                }

                await AssertAuditAsync(_scope, beforeParent, beforeSlots, deleteTime, [deleteTime]);
                var expectedTotal = 1 + winners.Count;
                await AssertRoomStateAsync([roomId], expectedTotal, winners.Count, expectedTotal, winners.Count);
                await AssertOnlyWinnersAsync([roomId], new[] { beforeParent.BookingId }.Concat(winners.Select(Id)));
            }
            finally
            {
                DisposeResponses(results);
            }
        }
        finally
        {
            DisposeFactories(factories);
        }
    }

    /// <summary>
    /// Releases 25 timed duplicate full DELETEs and 30 day-scoped reads together, then proves stable snapshots and timestamp immutability.
    /// </summary>
    /// <returns>A task representing cancellation/read-storm status, snapshot, audit, and later-duplicate assertions.</returns>
    [Fact]
    public async Task Race_12_25_duplicate_cancellations_with_30_concurrent_reads_are_atomic_and_tear_free()
    {
        var roomId = await _scope.CreateRoomAsync();
        var user = await CreateOwnedUserAsync("RIVA-7 Race 12");
        var start = Utc(2026, 2, 2, 10, 0);
        var end = start.AddDays(2).AddHours(7);
        var seeded = await _scope.SeedBookingAsync(roomId, user.UserId, start, end,
            createdAtUtc: BookingApiFactory.InitialUtc);
        var beforeParent = await GetRequiredParentAsync(_scope, seeded.BookingId);
        var beforeSlots = await _scope.GetPersistedSlotDetailsAsync(seeded.BookingId);
        var expectedDaily = ListReadTestScope.SplitDaily(start, end);
        var readDates = expectedDaily.Select(range => DateOnly.FromDateTime(range.Start.UtcDateTime)).ToArray();
        var deletePath = $"/v1/bookings/{seeded.BookingId}";
        var factories = new List<BookingApiFactory>();
        var deleteTimes = Enumerable.Range(0, 25)
            .Select(index => BookingApiFactory.InitialUtc.AddMinutes(index + 1)).ToArray();
        var operations = new List<(int Operation, BookingApiFactory Factory, HttpMethod Method, string Path, string? Json)>();
        for (var index = 0; index < 25; index++)
        {
            operations.Add((index, CreateFactoryAt(deleteTimes[index], factories), HttpMethod.Delete, deletePath, null));
        }

        for (var index = 0; index < 30; index++)
        {
            var date = readDates[index % readDates.Length];
            operations.Add((25 + index, _fixture.Factory, HttpMethod.Get,
                $"/v1/bookings?date={date:yyyy-MM-dd}&roomId={roomId}", null));
        }

        DateTimeOffset winnerTime;
        try
        {
            var results = await LaunchAsync(operations);
            try
            {
                Assert.Equal(55, results.Length);
                var deletes = results.Where(result => result.Operation < 25).ToArray();
                Assert.Equal(25, deletes.Length);
                Assert.Equal(1, deletes.Count(result => result.Response.StatusCode == HttpStatusCode.NoContent));
                Assert.Equal(24, deletes.Count(result => result.Response.StatusCode == HttpStatusCode.Conflict));
                Assert.All(results, result => Assert.NotEqual(HttpStatusCode.InternalServerError, result.Response.StatusCode));
                var winner = deletes.Single(result => result.Response.StatusCode == HttpStatusCode.NoContent);
                winnerTime = deleteTimes[winner.Operation];
                await AssertNoContentAsync(winner.Response);
                foreach (var loser in deletes.Where(result => result.Response.StatusCode == HttpStatusCode.Conflict))
                {
                    await AssertCancellationConflictAsync(loser.Response, deletePath, [user]);
                }

                var reads = results.Where(result => result.Operation >= 25).ToArray();
                Assert.Equal(30, reads.Length);
                foreach (var read in reads)
                {
                    var date = readDates[(read.Operation - 25) % readDates.Length];
                    using var document = await ReadBookingListAsync(read.Response);
                    var items = document.RootElement.EnumerateArray().ToArray();
                    if (items.Length == 0)
                    {
                        continue;
                    }

                    var snapshot = Assert.Single(items);
                    AssertBooking(snapshot, seeded.BookingId, roomId, ListReadTestScope.RoomName(roomId),
                        user.UserId, user.Name, start, end, BookingApiFactory.InitialUtc, "Upcoming");
                    var expectedSlot = expectedDaily.Single(range =>
                        DateOnly.FromDateTime(range.Start.UtcDateTime) == date);
                    var snapshotSlot = Assert.Single(snapshot.GetProperty("slots").EnumerateArray());
                    AssertBookingSlot(snapshotSlot, seeded.SlotIds[Array.IndexOf(readDates, date)],
                        expectedSlot.Start, expectedSlot.End, "Upcoming");
                }
            }
            finally
            {
                DisposeResponses(results);
            }

            await AssertAuditAsync(_scope, beforeParent, beforeSlots, winnerTime, [winnerTime, winnerTime, winnerTime]);
            await AssertRoomStateAsync([roomId], 1, 0, 3, 0);

            var laterFactory = CreateFactoryAt(BookingApiFactory.InitialUtc.AddHours(2), factories);
            using var laterClient = laterFactory.CreateClient();
            using var laterResponse = await laterClient.DeleteAsync(deletePath);
            await AssertCancellationConflictAsync(laterResponse, deletePath, [user]);
            await AssertAuditAsync(_scope, beforeParent, beforeSlots, winnerTime, [winnerTime, winnerTime, winnerTime]);

            using var readClient = _fixture.Factory.CreateClient();
            foreach (var date in readDates)
            {
                using var response = await readClient.GetAsync($"/v1/bookings?date={date:yyyy-MM-dd}&roomId={roomId}");
                await AssertEmptyBookingListAsync(response);
            }
        }
        finally
        {
            DisposeFactories(factories);
        }
    }

    /// <summary>
    /// Releases 20 mutually non-overlapping POSTs and proves every one commits, with no false conflicts, deadlocks, or pool failures.
    /// The different-rooms case proves unrelated rooms proceed in parallel; the same-room case queues all 20 behind one room
    /// lock and checks each insert against the others' just-committed slots, including adjacent half-open windows and a
    /// midnight-crossing multi-day booking.
    /// </summary>
    /// <param name="sameRoom">True to put all 20 windows in one owned room; false to give each request its own room.</param>
    /// <returns>A task representing the all-success load burst and exact per-request persistence checks.</returns>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Race_13_twenty_non_overlapping_posts_all_commit(bool sameRoom)
    {
        const int requestCount = 20;
        var roomIds = new List<Guid>();
        for (var index = 0; index < (sameRoom ? 1 : requestCount); index++)
        {
            roomIds.Add(await _scope.CreateRoomAsync());
        }

        var windows = sameRoom ? SameRoomWindows() : DifferentRoomWindows();
        Assert.Equal(requestCount, windows.Length);
        var requests = windows.Select((window, index) => new PostOperation(
            roomIds[sameRoom ? 0 : index],
            SeedTestData.UsersById[index % SeedTestData.UsersById.Length].UserId,
            window.Start,
            window.End,
            _fixture.Factory)).ToArray();
        var expectedSlotCount = requests.Sum(request => ListReadTestScope.SplitDaily(request.StartUtc, request.EndUtc).Count);

        var results = await LaunchPostsAsync(requests);
        try
        {
            Assert.Equal(requestCount, results.Length);
            var statusCounts = results
                .GroupBy(result => (int)result.Response.StatusCode)
                .ToDictionary(group => group.Key, group => group.Count());
            Assert.Equal(new Dictionary<int, int> { [201] = requestCount }, statusCounts);

            var winners = new List<JsonElement>();
            foreach (var result in results)
            {
                var winner = await ReadCreatedAsync(result.Response, result.Operation);
                winners.Add(winner);
                await AssertWinnerAsync(result.Operation, winner);
            }

            Assert.Equal(requestCount, winners.Select(Id).Distinct().Count());
            await AssertRoomStateAsync(roomIds, requestCount, requestCount, expectedSlotCount, expectedSlotCount);
            await AssertOnlyWinnersAsync(roomIds, winners);
        }
        finally
        {
            DisposeResponses(results);
        }
    }

    /// <summary>
    /// Supplies 20 distinct one-hour windows (four days, five per day) for the one-room-per-request Race 13 case.
    /// </summary>
    /// <returns>Twenty windows; none share both a room and a time because each request gets its own room.</returns>
    private static (DateTimeOffset Start, DateTimeOffset End)[] DifferentRoomWindows() =>
        Enumerable.Range(0, 20).Select(index =>
        {
            var start = Utc(2026, 1, 20 + index / 5, 8 + 2 * (index % 5), 0);
            return (start, start.AddHours(1));
        }).ToArray();

    /// <summary>
    /// Supplies 20 pairwise non-overlapping windows for one room: 18 back-to-back 30-minute windows sharing endpoints,
    /// a midnight-crossing two-day window, and a window starting exactly where the multi-day one ends.
    /// </summary>
    /// <returns>Twenty windows that must all be accepted in the same room under half-open overlap rules.</returns>
    private static (DateTimeOffset Start, DateTimeOffset End)[] SameRoomWindows()
    {
        var dayStart = Utc(2026, 1, 25, 8, 0);
        var adjacent = Enumerable.Range(0, 18)
            .Select(index => (dayStart.AddMinutes(30 * index), dayStart.AddMinutes(30 * (index + 1))));
        var multiDayStart = Utc(2026, 1, 26, 22, 0);
        var multiDayEnd = Utc(2026, 1, 27, 2, 0);
        return
        [
            .. adjacent,
            (multiDayStart, multiDayEnd),
            (multiDayEnd, multiDayEnd.AddHours(1))
        ];
    }

    /// <summary>
    /// Removes only rows owned by this scenario after each test, leaving seeded reference data untouched.
    /// </summary>
    /// <returns>A task representing scoped asynchronous cleanup.</returns>
    public async Task DisposeAsync() => await _scope.DisposeAsync();

    /// <summary>
    /// Prepares independent clients, messages, and JSON content, synchronizes readiness on one asynchronous gate, and preserves operation association.
    /// </summary>
    /// <typeparam name="T">Scenario-specific request metadata retained beside its response.</typeparam>
    /// <param name="operations">Complete independent operation descriptors to release together.</param>
    /// <returns>All responses in operation order after Task.WhenAll observes every task.</returns>
    private static async Task<(T Operation, HttpResponseMessage Response)[]> LaunchAsync<T>(
        IReadOnlyList<(T Operation, BookingApiFactory Factory, HttpMethod Method, string Path, string? Json)> operations)
    {
        var prepared = new List<(T Operation, HttpClient Client, HttpRequestMessage Request)>();
        var gate = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            foreach (var operation in operations)
            {
                var client = operation.Factory.CreateClient();
                var request = new HttpRequestMessage(operation.Method, operation.Path);
                if (operation.Json is not null)
                {
                    request.Content = new StringContent(operation.Json, Encoding.UTF8, "application/json");
                }

                prepared.Add((operation.Operation, client, request));
            }

            var readyCount = 0;
            var tasks = prepared.Select(async item =>
            {
                Interlocked.Increment(ref readyCount);
                await gate.Task;
                var response = await item.Client.SendAsync(item.Request);
                return (item.Operation, Response: response);
            }).ToArray();

            Assert.Equal(prepared.Count, Volatile.Read(ref readyCount));
            gate.SetResult(true);
            return await Task.WhenAll(tasks);
        }
        finally
        {
            foreach (var item in prepared)
            {
                item.Request.Content?.Dispose();
                item.Request.Dispose();
                item.Client.Dispose();
            }
        }
    }

    /// <summary>
    /// Serializes and barrier-launches independent booking POST requests without reusing request content.
    /// </summary>
    /// <param name="requests">Room/user/window/factory metadata for every competing creation.</param>
    /// <returns>Responses retaining their originating request metadata.</returns>
    private static Task<(PostOperation Operation, HttpResponseMessage Response)[]> LaunchPostsAsync(
        IReadOnlyList<PostOperation> requests)
    {
        var operations = requests.Select(request =>
            (request, request.Factory, HttpMethod.Post, "/v1/bookings",
                (string?)SerializeBookingRequest(
                    request.RoomId, request.UserId, request.StartUtc, request.EndUtc))).ToArray();
        return LaunchAsync(operations);
    }

    /// <summary>
    /// Barrier-launches independently clocked DELETE requests while retaining each caller's operation timestamp.
    /// </summary>
    /// <param name="requests">Path, fixed caller time, and unshared factory for each cancellation.</param>
    /// <returns>Responses associated with their originating timed operation.</returns>
    private static Task<(TimedOperation Operation, HttpResponseMessage Response)[]> LaunchDeletesAsync(
        IReadOnlyList<TimedOperation> requests)
    {
        var operations = requests.Select(request =>
            (request, request.Factory, HttpMethod.Delete, request.Path, (string?)null)).ToArray();
        return LaunchAsync(operations);
    }

    /// <summary>
    /// Adapts race request metadata to the shared complete 201 response and daily-geometry assertion.
    /// </summary>
    /// <param name="response">Creation response to inspect.</param>
    /// <param name="request">Originating request whose values must all round-trip.</param>
    /// <returns>A cloned BookingResponse JSON element independent of the disposed document.</returns>
    private static async Task<JsonElement> ReadCreatedAsync(HttpResponseMessage response, PostOperation request)
    {
        var room = SeedTestData.RoomsById.SingleOrDefault(candidate => candidate.RoomId == request.RoomId);
        var roomName = room?.RoomName ?? ListReadTestScope.RoomName(request.RoomId);
        var user = SeedTestData.UsersById.Single(candidate => candidate.UserId == request.UserId);
        return await CreatedBookingResponseAssertions.ReadCreatedAsync(
            response, request.RoomId, roomName, request.UserId, user.Name,
            request.StartUtc, request.EndUtc, request.Factory.FakeTime.GetUtcNow(),
            ListReadTestScope.SplitDaily(request.StartUtc, request.EndUtc));
    }

    /// <summary>
    /// Verifies a created winner's persisted parent, child IDs, daily geometry, ownership, creation time, and active state.
    /// </summary>
    /// <param name="request">Winning request metadata.</param>
    /// <param name="created">Validated 201 BookingResponse JSON.</param>
    /// <returns>A task representing direct parameterized PostgreSQL assertions.</returns>
    private async Task AssertWinnerAsync(PostOperation request, JsonElement created)
    {
        var parent = await GetRequiredParentAsync(_scope, Id(created));
        Assert.Equal(request.RoomId, parent.RoomId);
        Assert.Equal(request.UserId, parent.BookedByUserId);
        Assert.Equal(request.StartUtc, parent.BookingStartUtc);
        Assert.Equal(request.EndUtc, parent.BookingEndUtc);
        Assert.Equal(request.Factory.FakeTime.GetUtcNow(), parent.CreatedAtUtc);
        Assert.Null(parent.CancelledAtUtc);

        var expectedRanges = ListReadTestScope.SplitDaily(request.StartUtc, request.EndUtc);
        var slots = await _scope.GetPersistedSlotDetailsAsync(parent.BookingId);
        Assert.Equal(expectedRanges.Count, slots.Length);
        Assert.Equal(SlotIds(created), slots.Select(slot => slot.BookingSlotId).ToArray());
        for (var index = 0; index < slots.Length; index++)
        {
            Assert.Equal(parent.BookingId, slots[index].BookingId);
            Assert.Equal(request.RoomId, slots[index].RoomId);
            Assert.Equal(DateOnly.FromDateTime(expectedRanges[index].Start.UtcDateTime), slots[index].SlotDateUtc);
            Assert.Equal(expectedRanges[index].Start, slots[index].SlotStartUtc);
            Assert.Equal(expectedRanges[index].End, slots[index].SlotEndUtc);
            Assert.Null(slots[index].CancelledAtUtc);
        }
    }

    /// <summary>
    /// Asserts exact scoped total/active row counts and universal no-overlap/no-active-zero-child invariants.
    /// </summary>
    /// <param name="roomIds">Owned or explicitly scoped room IDs.</param>
    /// <param name="totalParents">Expected total retained parent rows.</param>
    /// <param name="activeParents">Expected non-cancelled parent rows.</param>
    /// <param name="totalSlots">Expected total retained child rows.</param>
    /// <param name="activeSlots">Expected non-cancelled child rows.</param>
    /// <returns>A task representing direct PostgreSQL assertions.</returns>
    private async Task AssertRoomStateAsync(
        IReadOnlyCollection<Guid> roomIds,
        long totalParents,
        long activeParents,
        long totalSlots,
        long activeSlots)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var parameters = new { RoomIds = roomIds.ToArray() };
        var counts = await connection.QuerySingleAsync<(long Total, long Active)>(
            "SELECT COUNT(*) AS Total, COUNT(*) FILTER (WHERE cancelled_at_utc IS NULL) AS Active FROM bookings WHERE room_id = ANY(@RoomIds);",
            parameters);
        var slotCounts = await connection.QuerySingleAsync<(long Total, long Active)>(
            "SELECT COUNT(*) AS Total, COUNT(*) FILTER (WHERE cancelled_at_utc IS NULL) AS Active FROM booking_slots WHERE room_id = ANY(@RoomIds);",
            parameters);
        Assert.Equal((totalParents, activeParents), counts);
        Assert.Equal((totalSlots, activeSlots), slotCounts);
        await AssertNoOverlapOrOrphansAsync(roomIds);
    }

    /// <summary>
    /// Finds zero half-open active overlaps and zero active parents without active children within the supplied rooms.
    /// </summary>
    /// <param name="roomIds">Room scope for both invariant queries.</param>
    /// <returns>A task representing parameterized direct-SQL invariant checks.</returns>
    private async Task AssertNoOverlapOrOrphansAsync(IReadOnlyCollection<Guid> roomIds)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var parameters = new { RoomIds = roomIds.ToArray() };
        var overlaps = await connection.ExecuteScalarAsync<long>(
            """
            SELECT COUNT(*)
            FROM booking_slots AS a
            INNER JOIN booking_slots AS b
                ON a.room_id = b.room_id AND a.booking_slot_id < b.booking_slot_id
            WHERE a.room_id = ANY(@RoomIds)
              AND a.cancelled_at_utc IS NULL AND b.cancelled_at_utc IS NULL
              AND a.slot_start_utc < b.slot_end_utc AND a.slot_end_utc > b.slot_start_utc;
            """,
            parameters);
        var orphans = await connection.ExecuteScalarAsync<long>(
            """
            SELECT COUNT(*)
            FROM bookings AS b
            WHERE b.room_id = ANY(@RoomIds)
              AND b.cancelled_at_utc IS NULL
              AND NOT EXISTS (
                  SELECT 1 FROM booking_slots AS s
                  WHERE s.booking_id = b.booking_id AND s.cancelled_at_utc IS NULL);
            """,
            parameters);
        Assert.Equal(0L, overlaps);
        Assert.Equal(0L, orphans);
    }

    /// <summary>
    /// Applies the same half-open overlap and zero-active-child checks only to Race 8's unique seeded-room window.
    /// </summary>
    /// <param name="roomIds">Five seeded room IDs used by the scenario.</param>
    /// <param name="startUtc">Unique scenario parent start.</param>
    /// <param name="endUtc">Unique scenario parent end.</param>
    /// <returns>A task representing window-scoped direct-SQL invariant checks.</returns>
    private async Task AssertNoWindowOverlapOrOrphansAsync(
        IReadOnlyCollection<Guid> roomIds,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var parameters = new { RoomIds = roomIds.ToArray(), StartUtc = startUtc, EndUtc = endUtc };
        var overlaps = await connection.ExecuteScalarAsync<long>(
            """
            SELECT COUNT(*)
            FROM booking_slots AS a
            INNER JOIN booking_slots AS b
                ON a.room_id = b.room_id AND a.booking_slot_id < b.booking_slot_id
            INNER JOIN bookings AS ba ON ba.booking_id = a.booking_id
            INNER JOIN bookings AS bb ON bb.booking_id = b.booking_id
            WHERE a.room_id = ANY(@RoomIds)
              AND ba.booking_start_utc = @StartUtc AND ba.booking_end_utc = @EndUtc
              AND bb.booking_start_utc = @StartUtc AND bb.booking_end_utc = @EndUtc
              AND a.cancelled_at_utc IS NULL AND b.cancelled_at_utc IS NULL
              AND a.slot_start_utc < b.slot_end_utc AND a.slot_end_utc > b.slot_start_utc;
            """,
            parameters);
        var orphans = await connection.ExecuteScalarAsync<long>(
            """
            SELECT COUNT(*)
            FROM bookings AS b
            WHERE b.room_id = ANY(@RoomIds)
              AND b.booking_start_utc = @StartUtc AND b.booking_end_utc = @EndUtc
              AND b.cancelled_at_utc IS NULL
              AND NOT EXISTS (
                  SELECT 1 FROM booking_slots AS s
                  WHERE s.booking_id = b.booking_id AND s.cancelled_at_utc IS NULL);
            """,
            parameters);
        Assert.Equal(0L, overlaps);
        Assert.Equal(0L, orphans);
    }

    /// <summary>
    /// Ensures the scoped parent-ID set contains exactly retained originals and actual 201 winners, excluding every loser.
    /// </summary>
    /// <param name="roomIds">Owned room scope.</param>
    /// <param name="expectedIds">All parent IDs permitted to remain in scope.</param>
    /// <returns>A task representing the exact-set database assertion.</returns>
    private async Task AssertOnlyWinnersAsync(IReadOnlyCollection<Guid> roomIds, IEnumerable<Guid> expectedIds)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var actualIds = await connection.QueryAsync<Guid>(
            "SELECT booking_id FROM bookings WHERE room_id = ANY(@RoomIds);",
            new { RoomIds = roomIds.ToArray() });
        Assert.Equal(expectedIds.Order(), actualIds.Order());
    }

    /// <summary>
    /// Convenience overload deriving the permitted parent-ID set from validated 201 JSON objects.
    /// </summary>
    /// <param name="roomIds">Owned room scope.</param>
    /// <param name="winners">Actual created BookingResponse objects.</param>
    /// <returns>A task representing the exact-set database assertion.</returns>
    private Task AssertOnlyWinnersAsync(IReadOnlyCollection<Guid> roomIds, IEnumerable<JsonElement> winners) =>
        AssertOnlyWinnersAsync(roomIds, winners.Select(Id));

    /// <summary>
    /// Reads total/active parent and child counts for one unique window on seeded rooms using parent-span scoping.
    /// </summary>
    /// <param name="roomIds">Seeded room IDs used by Race 8.</param>
    /// <param name="startUtc">Unique scenario parent start.</param>
    /// <param name="endUtc">Unique scenario parent end.</param>
    /// <returns>Total parents, active parents, total children, and active children.</returns>
    private async Task<(long TotalParents, long ActiveParents, long TotalSlots, long ActiveSlots)> GetWindowCountsAsync(
        IReadOnlyCollection<Guid> roomIds,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var parameters = new { RoomIds = roomIds.ToArray(), StartUtc = startUtc, EndUtc = endUtc };
        var parents = await connection.QuerySingleAsync<(long Total, long Active)>(
            """
            SELECT COUNT(*) AS Total, COUNT(*) FILTER (WHERE cancelled_at_utc IS NULL) AS Active
            FROM bookings
            WHERE room_id = ANY(@RoomIds) AND booking_start_utc = @StartUtc AND booking_end_utc = @EndUtc;
            """,
            parameters);
        var slots = await connection.QuerySingleAsync<(long Total, long Active)>(
            """
            SELECT COUNT(*) AS Total, COUNT(*) FILTER (WHERE s.cancelled_at_utc IS NULL) AS Active
            FROM booking_slots AS s
            INNER JOIN bookings AS b ON b.booking_id = s.booking_id
            WHERE b.room_id = ANY(@RoomIds) AND b.booking_start_utc = @StartUtc AND b.booking_end_utc = @EndUtc;
            """,
            parameters);
        return (parents.Total, parents.Active, slots.Total, slots.Active);
    }

    /// <summary>
    /// Deletes only Race 8's unique scenario window, including any partially observed failure rows, without touching seed reference rows.
    /// </summary>
    /// <param name="roomIds">Five seeded room IDs.</param>
    /// <param name="startUtc">Unique scenario parent start.</param>
    /// <param name="endUtc">Unique scenario parent end.</param>
    /// <returns>A task representing parameterized scenario cleanup.</returns>
    private async Task DeleteWindowAsync(
        IReadOnlyCollection<Guid> roomIds,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var parameters = new { RoomIds = roomIds.ToArray(), StartUtc = startUtc, EndUtc = endUtc };
        await connection.ExecuteAsync(
            """
            DELETE FROM booking_slots
            WHERE booking_id IN (
                SELECT booking_id FROM bookings
                WHERE room_id = ANY(@RoomIds) AND booking_start_utc = @StartUtc AND booking_end_utc = @EndUtc);
            DELETE FROM bookings
            WHERE room_id = ANY(@RoomIds) AND booking_start_utc = @StartUtc AND booking_end_utc = @EndUtc;
            """,
            parameters);
    }

    /// <summary>
    /// Creates a scope-owned active user and returns the standard identity snapshot used by privacy assertions.
    /// </summary>
    /// <param name="name">Unique test display name.</param>
    /// <returns>The inserted ID and name as a user snapshot.</returns>
    private async Task<UserSnapshot> CreateOwnedUserAsync(string name)
    {
        var userId = await _scope.CreateUserAsync(name);
        return new UserSnapshot(userId, name, true);
    }

    /// <summary>
    /// Creates and tracks an unshared API factory at a distinct fixed time without mutating the shared clock.
    /// </summary>
    /// <param name="utcNow">Scenario-local fixed operation time.</param>
    /// <param name="factories">Reliable disposal list for the scenario.</param>
    /// <returns>A factory bound to the shared data source and its own fake clock.</returns>
    private BookingApiFactory CreateFactoryAt(DateTimeOffset utcNow, ICollection<BookingApiFactory> factories)
    {
        var factory = new BookingApiFactory(_fixture.Postgres);
        factory.FakeTime.SetUtcNow(utcNow);
        factories.Add(factory);
        return factory;
    }

    /// <summary>
    /// Extracts ordered response slot ranges for winner-correlated conflict assertions.
    /// </summary>
    /// <param name="created">Validated BookingResponse JSON.</param>
    /// <returns>Ordered inclusive-start/exclusive-end ranges.</returns>
    private static (DateTimeOffset Start, DateTimeOffset End)[] ResponseRanges(JsonElement created) =>
        created.GetProperty("slots").EnumerateArray().Select(slot =>
            (slot.GetProperty("startUtc").GetDateTimeOffset(), slot.GetProperty("endUtc").GetDateTimeOffset())).ToArray();

    /// <summary>
    /// Combines participant snapshots for small two-request races without dropping either identity.
    /// </summary>
    /// <param name="requests">Competing creation requests.</param>
    /// <returns>The complete corresponding seeded user set.</returns>
    private static UserSnapshot[] Participants(params PostOperation[] requests) =>
        requests.Select(request => SeedTestData.UsersById.Single(user => user.UserId == request.UserId)).ToArray();

    /// <summary>
    /// Disposes every collected response even when an assertion fails.
    /// </summary>
    /// <typeparam name="T">Associated operation metadata type.</typeparam>
    /// <param name="results">Completed race responses.</param>
    private static void DisposeResponses<T>(IEnumerable<(T Operation, HttpResponseMessage Response)> results)
    {
        foreach (var result in results)
        {
            result.Response.Dispose();
        }
    }

    /// <summary>
    /// Disposes every scenario-local factory while retaining the collection-owned PostgreSQL data source.
    /// </summary>
    /// <param name="factories">Unshared factories created for timestamp-sensitive callers.</param>
    private static void DisposeFactories(IEnumerable<BookingApiFactory> factories)
    {
        foreach (var factory in factories)
        {
            factory.Dispose();
        }
    }
}
