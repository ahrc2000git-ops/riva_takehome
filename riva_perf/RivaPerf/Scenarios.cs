// File: Scenarios.cs
// Defines the HTTP workloads: every endpoint riva_client uses, plus successful and conflicting booking creation.
using System.Globalization;
using System.Net;
using System.Text;

namespace RivaPerf;

public static class Scenarios
{
    private static int _writeCounter = -1;

    /// <summary>
    /// Builds the workload list. Reads hit random generated rooms/users/bookings; writes use unique free windows.
    /// </summary>
    /// <param name="options">Dataset sizes used to pick valid random IDs.</param>
    /// <param name="bookingIds">Existing booking IDs for GET-by-ID.</param>
    /// <returns>Scenarios in the order they are run.</returns>
    public static IReadOnlyList<LoadScenario> Create(PerfOptions options, Guid[] bookingIds)
    {
        var inSevenDays = DateTime.UtcNow.Date.AddDays(7).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        Guid RandomRoom() => PerfDatabase.HistoryRoomId(Random.Shared.Next(1, options.Rooms + 1));
        Guid RandomUser() => PerfDatabase.UserId(Random.Shared.Next(1, options.Users + 1));

        return
        [
            new("GET /v1/rooms?page=1&pageSize=50", HttpStatusCode.OK,
                () => Get("/v1/rooms?page=1&pageSize=50")),
            new("GET /v1/bookings (all active; client timeline load)", HttpStatusCode.OK,
                () => Get("/v1/bookings")),
            new("GET /v1/bookings?date=", HttpStatusCode.OK,
                () => Get($"/v1/bookings?date={inSevenDays}")),
            new("GET /v1/rooms/{id}/bookings", HttpStatusCode.OK,
                () => Get($"/v1/rooms/{RandomRoom()}/bookings")),
            new("GET /v1/users/{id}/bookings", HttpStatusCode.OK,
                () => Get($"/v1/users/{RandomUser()}/bookings")),
            new("GET /v1/bookings/past?userId=", HttpStatusCode.OK,
                () => Get($"/v1/bookings/past?userId={RandomUser()}")),
            new("GET /v1/bookings/{id}", HttpStatusCode.OK,
                () => Get($"/v1/bookings/{bookingIds[Random.Shared.Next(bookingIds.Length)]}")),
            new("POST /v1/bookings (free window → 201)", HttpStatusCode.Created,
                () => PostUniqueFreeWindow(RandomUser())),
            new("POST /v1/bookings (occupied window → 409)", HttpStatusCode.Conflict,
                () => Post(PerfDatabase.ConflictRoomId, RandomUser(),
                    PerfDatabase.ConflictWindowStartUtc, PerfDatabase.ConflictWindowStartUtc.AddHours(1)))
        ];
    }

    /// <summary>
    /// Creates a GET request.
    /// </summary>
    /// <param name="path">Relative path and query.</param>
    /// <returns>A new request message.</returns>
    private static HttpRequestMessage Get(string path) => new(HttpMethod.Get, path);

    /// <summary>
    /// Hands out a never-reused 15-minute window, spread round-robin over the empty write rooms starting tomorrow,
    /// so every POST is valid and conflict-free. The counter is shared across phases so windows are never repeated.
    /// </summary>
    /// <param name="userId">Active booker.</param>
    /// <returns>A POST request expected to return 201.</returns>
    private static HttpRequestMessage PostUniqueFreeWindow(Guid userId)
    {
        var sequence = Interlocked.Increment(ref _writeCounter);
        var room = PerfDatabase.WriteRoomId(sequence % PerfDatabase.WriteRoomCount + 1);
        var start = new DateTimeOffset(DateTime.UtcNow.Date.AddDays(1), TimeSpan.Zero)
            .AddMinutes(15 * (sequence / PerfDatabase.WriteRoomCount));
        return Post(room, userId, start, start.AddMinutes(15));
    }

    /// <summary>
    /// Creates a POST /v1/bookings request with the API's strict trailing-Z UTC timestamps.
    /// </summary>
    /// <param name="roomId">Room to book.</param>
    /// <param name="userId">Booker.</param>
    /// <param name="start">Inclusive UTC start.</param>
    /// <param name="end">Exclusive UTC end.</param>
    /// <returns>A new request message with a JSON body.</returns>
    private static HttpRequestMessage Post(Guid roomId, Guid userId, DateTimeOffset start, DateTimeOffset end)
    {
        var json = $$"""
            {"roomId":"{{roomId}}","userId":"{{userId}}","startUtc":"{{Utc(start)}}","endUtc":"{{Utc(end)}}"}
            """;
        return new HttpRequestMessage(HttpMethod.Post, "/v1/bookings")
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
        };
    }

    /// <summary>
    /// Formats an instant as yyyy-MM-ddTHH:mm:ssZ.
    /// </summary>
    /// <param name="value">Instant to format.</param>
    /// <returns>UTC text with a trailing Z.</returns>
    private static string Utc(DateTimeOffset value) =>
        value.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
}
