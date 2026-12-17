// File: ConflictResponseAssertions.cs
// Shared RFC 7807 creation/cancellation conflict, occupied-window, and participant-privacy assertions.

using System.Globalization;
using System.Net;
using System.Text.Json;
using BookingServiceTest.Snapshots;
using Xunit;
using static BookingServiceTest.ApiResponseAssertions;

namespace BookingServiceTest;

/// <summary>
/// Centralizes strict conflict contracts so endpoint and race suites enforce identical privacy and media-type rules.
/// </summary>
internal static class ConflictResponseAssertions
{
    /// <summary>
    /// Validates a raced POST conflict, timestamp-only windows, participant privacy, and optional winner citation.
    /// </summary>
    /// <param name="response">Conflict response to inspect.</param>
    /// <param name="requestStartUtc">Rejected request's inclusive start.</param>
    /// <param name="requestEndUtc">Rejected request's exclusive end.</param>
    /// <param name="participants">Every participating or pre-existing identity forbidden in the raw body.</param>
    /// <param name="requireWinnerWindow">Whether a non-empty window matching the committed winner is mandatory.</param>
    /// <param name="winnerSlots">Actual committed winner response ranges used for correlation.</param>
    /// <returns>A task representing asynchronous body and header assertions.</returns>
    internal static async Task AssertPostConflictAsync(
        HttpResponseMessage response,
        DateTimeOffset requestStartUtc,
        DateTimeOffset requestEndUtc,
        IReadOnlyCollection<UserSnapshot> participants,
        bool requireWinnerWindow,
        params (DateTimeOffset Start, DateTimeOffset End)[] winnerSlots)
    {
        var (document, body) = await ReadProblemAsync(
            response, HttpStatusCode.Conflict, "Conflict", "/v1/bookings");
        using (document)
        {
            var conflicts = document.RootElement.GetProperty("conflicts").EnumerateArray().ToArray();
            if (requireWinnerWindow)
            {
                Assert.NotEmpty(conflicts);
            }

            var actualRanges = new List<(DateTimeOffset Start, DateTimeOffset End)>();
            foreach (var conflict in conflicts)
            {
                AssertExactProperties(conflict, "startUtc", "endUtc");
                var startText = conflict.GetProperty("startUtc").GetString();
                var endText = conflict.GetProperty("endUtc").GetString();
                var start = DateTimeOffset.Parse(
                    startText!, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal);
                var end = DateTimeOffset.Parse(
                    endText!, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal);
                Assert.Equal(FormatUtc(start), startText);
                Assert.Equal(FormatUtc(end), endText);
                Assert.True(start < end, "Conflict windows must be non-empty and forward-ranged.");
                Assert.True(
                    start < requestEndUtc && end > requestStartUtc,
                    "A supplied occupied window must overlap the rejected request.");
                actualRanges.Add((start, end));
            }

            if (requireWinnerWindow)
            {
                Assert.Contains(actualRanges, actual => winnerSlots.Any(expected => expected == actual));
            }

            AssertNoPostgreSqlFailureDetails(document.RootElement);
        }

        AssertPrivacy(body, participants);
    }

    /// <summary>
    /// Validates an exact ordered set of occupied windows and complete raw-body privacy for a sequential POST conflict.
    /// </summary>
    /// <param name="response">Conflict response to inspect.</param>
    /// <param name="participants">Every identity forbidden in the response body.</param>
    /// <param name="expectedWindows">Expected occupied windows in deterministic order.</param>
    /// <returns>A task representing asynchronous RFC 7807 assertions.</returns>
    internal static async Task AssertExactPostConflictAsync(
        HttpResponseMessage response,
        IReadOnlyCollection<UserSnapshot> participants,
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
                Assert.Equal(
                    FormatUtc(expectedWindows[index].Start), conflict.GetProperty("startUtc").GetString());
                Assert.Equal(
                    FormatUtc(expectedWindows[index].End), conflict.GetProperty("endUtc").GetString());
            }
        }

        AssertPrivacy(body, participants);
    }

    /// <summary>
    /// Validates a deterministic privacy-safe duplicate-cancellation conflict with an empty conflicts array.
    /// </summary>
    /// <param name="response">Cancellation conflict response.</param>
    /// <param name="path">Expected request-path instance.</param>
    /// <param name="participants">Booker identities forbidden in the response.</param>
    /// <returns>A task representing asynchronous RFC 7807 assertions.</returns>
    internal static async Task AssertCancellationConflictAsync(
        HttpResponseMessage response,
        string path,
        IReadOnlyCollection<UserSnapshot> participants)
    {
        var (document, body) = await ReadProblemAsync(
            response, HttpStatusCode.Conflict, "Conflict", path);
        using (document)
        {
            var conflicts = document.RootElement.GetProperty("conflicts");
            Assert.Equal(JsonValueKind.Array, conflicts.ValueKind);
            Assert.Empty(conflicts.EnumerateArray());
        }

        AssertPrivacy(body, participants);
    }

    /// <summary>
    /// Adapts one owned booker identity to the shared cancellation-conflict assertion.
    /// </summary>
    /// <param name="response">Cancellation conflict response.</param>
    /// <param name="path">Expected request-path instance.</param>
    /// <param name="userId">Booker identifier forbidden in the response.</param>
    /// <param name="userName">Booker display name forbidden in the response.</param>
    /// <returns>A task representing asynchronous RFC 7807 assertions.</returns>
    internal static Task AssertCancellationConflictAsync(
        HttpResponseMessage response,
        string path,
        Guid userId,
        string userName) =>
        AssertCancellationConflictAsync(response, path, new[] { new UserSnapshot(userId, userName, true) });

    /// <summary>
    /// Rejects exposed PostgreSQL deadlock/connection-limit SQLSTATEs without inspecting the random framework trace identifier.
    /// </summary>
    /// <param name="problem">Parsed RFC 7807 object whose semantic fields and extensions must remain infrastructure-safe.</param>
    private static void AssertNoPostgreSqlFailureDetails(JsonElement problem)
    {
        foreach (var property in problem.EnumerateObject())
        {
            if (property.NameEquals("traceId"))
            {
                continue;
            }

            var serializedValue = property.Value.GetRawText();
            Assert.DoesNotContain("40P01", serializedValue, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("53300", serializedValue, StringComparison.OrdinalIgnoreCase);
        }
    }

    /// <summary>
    /// Rejects identity property names and every participant ID/name from a raw conflict payload.
    /// </summary>
    /// <param name="body">Raw RFC 7807 response body.</param>
    /// <param name="participants">Complete identity set whose data must remain private.</param>
    private static void AssertPrivacy(string body, IReadOnlyCollection<UserSnapshot> participants)
    {
        Assert.DoesNotContain("bookedByUserId", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("bookedByUserName", body, StringComparison.OrdinalIgnoreCase);
        foreach (var participant in participants)
        {
            Assert.DoesNotContain(participant.UserId.ToString(), body, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain(participant.Name, body, StringComparison.OrdinalIgnoreCase);
        }
    }
}
