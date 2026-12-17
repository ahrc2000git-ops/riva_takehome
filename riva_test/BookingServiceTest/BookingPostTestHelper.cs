// File: BookingPostTestHelper.cs
// Shared construction and full-pipeline submission of independent booking POST request bodies.

using System.Text;
using System.Text.Json;
using static BookingServiceTest.ApiResponseAssertions;

namespace BookingServiceTest;

/// <summary>
/// Centralizes strict UTC booking-request serialization and raw POST submission for endpoint and concurrency tests.
/// </summary>
internal static class BookingPostTestHelper
{
    /// <summary>
    /// Serializes one strongly typed booking request using the locked trailing-Z UTC representation.
    /// </summary>
    /// <param name="roomId">Room identifier to place in the request body.</param>
    /// <param name="userId">Active user identifier to place in the request body.</param>
    /// <param name="startUtc">Inclusive booking start.</param>
    /// <param name="endUtc">Exclusive booking end.</param>
    /// <returns>A new camelCase JSON string suitable for one request-content instance.</returns>
    internal static string SerializeBookingRequest(
        Guid roomId,
        Guid userId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc) =>
        SerializeRawBookingRequest(
            roomId.ToString(), userId.ToString(), FormatUtc(startUtc), FormatUtc(endUtc));

    /// <summary>
    /// Serializes raw identifiers and timestamp strings so malformed model-binding cases retain their exact input.
    /// </summary>
    /// <param name="roomId">Raw room identifier string.</param>
    /// <param name="userId">Raw user identifier string.</param>
    /// <param name="startUtc">Raw inclusive-start timestamp string.</param>
    /// <param name="endUtc">Raw exclusive-end timestamp string.</param>
    /// <returns>A new camelCase JSON string suitable for one request-content instance.</returns>
    internal static string SerializeRawBookingRequest(
        string roomId,
        string userId,
        string startUtc,
        string endUtc) =>
        JsonSerializer.Serialize(new { roomId, userId, startUtc, endUtc });

    /// <summary>
    /// Posts a strongly typed UTC booking request through the supplied client, defaulting to seeded Alice.
    /// </summary>
    /// <param name="client">HTTP client bound to the scenario's API factory.</param>
    /// <param name="roomId">Existing or deliberately unknown room identifier.</param>
    /// <param name="startUtc">Inclusive booking start.</param>
    /// <param name="endUtc">Exclusive booking end.</param>
    /// <param name="userId">Optional request user identifier; Alice is used when omitted.</param>
    /// <returns>The completed HTTP response owned by the caller.</returns>
    internal static Task<HttpResponseMessage> PostBookingAsync(
        HttpClient client,
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc,
        Guid? userId = null) =>
        PostRawBookingAsync(
            client,
            roomId.ToString(),
            (userId ?? SeedTestData.AliceId).ToString(),
            FormatUtc(startUtc),
            FormatUtc(endUtc));

    /// <summary>
    /// Posts raw booking JSON with newly allocated content that is disposed after the HTTP send completes.
    /// </summary>
    /// <param name="client">HTTP client bound to the scenario's API factory.</param>
    /// <param name="roomId">Raw room identifier string.</param>
    /// <param name="userId">Raw user identifier string.</param>
    /// <param name="startUtc">Raw inclusive-start timestamp string.</param>
    /// <param name="endUtc">Raw exclusive-end timestamp string.</param>
    /// <returns>The completed HTTP response owned by the caller.</returns>
    internal static async Task<HttpResponseMessage> PostRawBookingAsync(
        HttpClient client,
        string roomId,
        string userId,
        string startUtc,
        string endUtc)
    {
        var json = SerializeRawBookingRequest(roomId, userId, startUtc, endUtc);
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        return await client.PostAsync("/v1/bookings", content);
    }
}
