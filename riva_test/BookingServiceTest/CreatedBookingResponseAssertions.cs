// File: CreatedBookingResponseAssertions.cs
// Shared strict validation of 201 BookingResponse payloads, Location headers, identities, and daily slot geometry.

using System.Net;
using System.Text.Json;
using Xunit;
using static BookingServiceTest.ApiResponseAssertions;

namespace BookingServiceTest;

/// <summary>
/// Validates created and retrieved booking responses without maintaining divergent per-test-class JSON stacks.
/// </summary>
internal static class CreatedBookingResponseAssertions
{
    /// <summary>
    /// Validates a complete 201 response and returns its parsed document for further scenario-specific assertions.
    /// </summary>
    /// <param name="response">Creation response to inspect.</param>
    /// <param name="roomId">Expected room identifier.</param>
    /// <param name="roomName">Expected joined room display name.</param>
    /// <param name="userId">Expected booker identifier.</param>
    /// <param name="userName">Expected joined booker display name.</param>
    /// <param name="startUtc">Expected original parent start.</param>
    /// <param name="endUtc">Expected original parent end.</param>
    /// <param name="createdAtUtc">Expected persisted creation timestamp.</param>
    /// <param name="expectedSlots">Expected ascending daily child ranges.</param>
    /// <returns>A parsed JSON document owned by the caller.</returns>
    internal static async Task<JsonDocument> ReadCreatedDocumentAsync(
        HttpResponseMessage response,
        Guid roomId,
        string roomName,
        Guid userId,
        string userName,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        DateTimeOffset createdAtUtc,
        IReadOnlyList<(DateTimeOffset Start, DateTimeOffset End)> expectedSlots)
    {
        var document = await ReadBookingDocumentAsync(
            response, HttpStatusCode.Created, roomId, roomName, userId, userName,
            startUtc, endUtc, createdAtUtc, expectedSlots);
        try
        {
            var bookingId = Id(document.RootElement);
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
    /// Validates a complete 201 response and returns a cloned root that remains usable after document disposal.
    /// </summary>
    /// <param name="response">Creation response to inspect.</param>
    /// <param name="roomId">Expected room identifier.</param>
    /// <param name="roomName">Expected joined room display name.</param>
    /// <param name="userId">Expected booker identifier.</param>
    /// <param name="userName">Expected joined booker display name.</param>
    /// <param name="startUtc">Expected original parent start.</param>
    /// <param name="endUtc">Expected original parent end.</param>
    /// <param name="createdAtUtc">Expected persisted creation timestamp.</param>
    /// <param name="expectedSlots">Expected ascending daily child ranges.</param>
    /// <returns>A cloned BookingResponse JSON element independent of the parsed document.</returns>
    internal static async Task<JsonElement> ReadCreatedAsync(
        HttpResponseMessage response,
        Guid roomId,
        string roomName,
        Guid userId,
        string userName,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        DateTimeOffset createdAtUtc,
        IReadOnlyList<(DateTimeOffset Start, DateTimeOffset End)> expectedSlots)
    {
        using var document = await ReadCreatedDocumentAsync(
            response, roomId, roomName, userId, userName,
            startUtc, endUtc, createdAtUtc, expectedSlots);
        return document.RootElement.Clone();
    }

    /// <summary>
    /// Validates the creation status, JSON media type, generated identifiers, relative Location, and request identity.
    /// </summary>
    /// <param name="response">Creation response to inspect.</param>
    /// <param name="roomId">Expected room identifier.</param>
    /// <param name="userId">Expected booker identifier.</param>
    /// <returns>The generated parent identifier and non-empty ascending child identifiers.</returns>
    internal static async Task<(Guid BookingId, Guid[] SlotIds)> ReadCreatedIdsAsync(
        HttpResponseMessage response,
        Guid roomId,
        Guid userId)
    {
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        using var document = await ReadJsonAsync(response);
        var root = document.RootElement;
        var bookingId = root.GetProperty("bookingId").GetGuid();
        Assert.NotEqual(Guid.Empty, bookingId);
        Assert.Equal($"/v1/bookings/{bookingId}", response.Headers.Location?.OriginalString);
        Assert.Equal(roomId, root.GetProperty("roomId").GetGuid());
        Assert.Equal(userId, root.GetProperty("bookedByUserId").GetGuid());
        var slotIds = SlotIds(root);
        Assert.NotEmpty(slotIds);
        Assert.All(slotIds, slotId => Assert.NotEqual(Guid.Empty, slotId));
        return (bookingId, slotIds);
    }

    /// <summary>
    /// Validates the shared HTTP and upcoming BookingResponse contract used by creation and GET-by-ID tests.
    /// </summary>
    /// <param name="response">Booking response to inspect.</param>
    /// <param name="expectedStatus">Required HTTP status.</param>
    /// <param name="roomId">Expected room identifier.</param>
    /// <param name="roomName">Expected joined room display name.</param>
    /// <param name="userId">Expected booker identifier.</param>
    /// <param name="userName">Expected joined booker display name.</param>
    /// <param name="startUtc">Expected original parent start.</param>
    /// <param name="endUtc">Expected original parent end.</param>
    /// <param name="createdAtUtc">Expected persisted creation timestamp.</param>
    /// <param name="expectedSlots">Expected ascending daily child ranges.</param>
    /// <returns>A parsed JSON document owned by the caller.</returns>
    internal static async Task<JsonDocument> ReadBookingDocumentAsync(
        HttpResponseMessage response,
        HttpStatusCode expectedStatus,
        Guid roomId,
        string roomName,
        Guid userId,
        string userName,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        DateTimeOffset createdAtUtc,
        IReadOnlyList<(DateTimeOffset Start, DateTimeOffset End)> expectedSlots)
    {
        Assert.Equal(expectedStatus, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        var document = await ReadJsonAsync(response);
        try
        {
            AssertUpcomingBooking(
                document.RootElement, roomId, roomName, userId, userName,
                startUtc, endUtc, createdAtUtc, expectedSlots);
            return document;
        }
        catch
        {
            document.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Asserts every locked parent/child field, unique non-empty identifiers, exact UTC strings, and daily geometry.
    /// </summary>
    /// <param name="root">BookingResponse JSON object.</param>
    /// <param name="roomId">Expected room identifier.</param>
    /// <param name="roomName">Expected joined room display name.</param>
    /// <param name="userId">Expected booker identifier.</param>
    /// <param name="userName">Expected joined booker display name.</param>
    /// <param name="startUtc">Expected original parent start.</param>
    /// <param name="endUtc">Expected original parent end.</param>
    /// <param name="createdAtUtc">Expected persisted creation timestamp.</param>
    /// <param name="expectedSlots">Expected ascending daily child ranges.</param>
    private static void AssertUpcomingBooking(
        JsonElement root,
        Guid roomId,
        string roomName,
        Guid userId,
        string userName,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        DateTimeOffset createdAtUtc,
        IReadOnlyList<(DateTimeOffset Start, DateTimeOffset End)> expectedSlots)
    {
        var bookingId = Id(root);
        Assert.NotEqual(Guid.Empty, bookingId);
        AssertBooking(
            root, bookingId, roomId, roomName, userId, userName,
            startUtc, endUtc, createdAtUtc, "Upcoming");

        var actualSlots = root.GetProperty("slots").EnumerateArray().ToArray();
        Assert.Equal(expectedSlots.Count, actualSlots.Length);
        var slotIds = new HashSet<Guid>();
        for (var index = 0; index < expectedSlots.Count; index++)
        {
            var slotId = actualSlots[index].GetProperty("bookingSlotId").GetGuid();
            Assert.NotEqual(Guid.Empty, slotId);
            Assert.True(slotIds.Add(slotId), "Slot IDs must be unique within a booking response.");
            AssertBookingSlot(
                actualSlots[index], slotId, expectedSlots[index].Start, expectedSlots[index].End, "Upcoming");
            if (index > 0)
            {
                var previousStart = DateTimeOffset.Parse(actualSlots[index - 1].GetProperty("startUtc").GetString()!);
                var previousEnd = DateTimeOffset.Parse(actualSlots[index - 1].GetProperty("endUtc").GetString()!);
                var currentStart = DateTimeOffset.Parse(actualSlots[index].GetProperty("startUtc").GetString()!);
                Assert.Equal(previousEnd, currentStart);
                Assert.True(previousStart < currentStart);
            }
        }
    }
}
