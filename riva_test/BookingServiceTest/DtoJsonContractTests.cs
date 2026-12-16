// Verifies DTO camelCase JSON, string statuses, ISO slot dates, and strict UTC timestamps.
using System.Text.Json;
using System.Text.Json.Serialization;
using RivaBookingService.Infrastructure;
using RivaBookingService.Models;
using RivaBookingService.Models.Dtos;
using Xunit;

namespace BookingServiceTest;

public sealed class DtoJsonContractTests
{
    private static readonly JsonSerializerOptions Options = CreateOptions();

    // A populated booking response must use the finalized camelCase names and value formats.
    [Fact]
    public void Booking_response_serializes_the_locked_json_contract()
    {
        var response = new BookingResponse
        {
            BookingId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"),
            RoomId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
            RoomName = "Batman",
            BookedByUserId = Guid.Parse("cccccccc-cccc-cccc-cccc-cccccccccccc"),
            BookedByUserName = "Alice",
            StartUtc = Utc(2026, 12, 17, 10, 0),
            EndUtc = Utc(2026, 12, 17, 11, 30),
            CreatedAtUtc = Utc(2026, 12, 16, 9, 0),
            Status = BookingStatus.InProgress,
            Slots =
            [
                new BookingSlotResponse
                {
                    BookingSlotId = Guid.Parse("dddddddd-dddd-dddd-dddd-dddddddddddd"),
                    DateUtc = new DateOnly(2026, 12, 17),
                    StartUtc = Utc(2026, 12, 17, 10, 0),
                    EndUtc = Utc(2026, 12, 17, 11, 30),
                    Status = BookingStatus.Upcoming
                }
            ]
        };

        using var json = JsonDocument.Parse(JsonSerializer.Serialize(response, Options));
        var root = json.RootElement;

        Assert.Equal(
            new[]
            {
                "bookingId", "roomId", "roomName", "bookedByUserId", "bookedByUserName",
                "startUtc", "endUtc", "createdAtUtc", "status", "slots"
            }.Order(),
            root.EnumerateObject().Select(property => property.Name).Order());
        Assert.Equal("InProgress", root.GetProperty("status").GetString());
        Assert.Equal("2026-12-17T10:00:00Z", root.GetProperty("startUtc").GetString());
        Assert.Equal("2026-12-17T11:30:00Z", root.GetProperty("endUtc").GetString());
        Assert.Equal("2026-12-16T09:00:00Z", root.GetProperty("createdAtUtc").GetString());

        var slot = root.GetProperty("slots")[0];
        Assert.Equal("2026-12-17", slot.GetProperty("dateUtc").GetString());
        Assert.Equal("Upcoming", slot.GetProperty("status").GetString());
        Assert.Equal("2026-12-17T10:00:00Z", slot.GetProperty("startUtc").GetString());
        Assert.Equal("2026-12-17T11:30:00Z", slot.GetProperty("endUtc").GetString());
    }

    // Every lifecycle value must be emitted as its exact name, never its numeric representation.
    [Theory]
    [InlineData(BookingStatus.Upcoming, "\"Upcoming\"")]
    [InlineData(BookingStatus.InProgress, "\"InProgress\"")]
    [InlineData(BookingStatus.Past, "\"Past\"")]
    [InlineData(BookingStatus.Cancelled, "\"Cancelled\"")]
    public void Booking_status_serializes_as_an_exact_string(BookingStatus status, string expected)
    {
        Assert.Equal(expected, JsonSerializer.Serialize(status, Options));
    }

    // The default slot collection must still appear as a JSON array.
    [Fact]
    public void Default_booking_response_serializes_slots_as_an_empty_array()
    {
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(new BookingResponse(), Options));

        Assert.Equal(JsonValueKind.Array, json.RootElement.GetProperty("slots").ValueKind);
        Assert.Empty(json.RootElement.GetProperty("slots").EnumerateArray());
    }

    // The remaining DTOs must follow camelCase, including identity-free conflict windows.
    [Fact]
    public void Request_room_user_and_conflict_dtos_use_camel_case()
    {
        var request = new CreateBookingRequest
        {
            RoomId = Guid.NewGuid(),
            UserId = Guid.NewGuid(),
            StartUtc = Utc(2026, 12, 17, 10, 0),
            EndUtc = Utc(2026, 12, 17, 10, 15)
        };
        var room = new RoomResponse { RoomId = request.RoomId, RoomName = "Iron Man" };
        var user = new UserResponse { UserId = request.UserId, Name = "Alice" };
        var conflict = new ConflictWindowDto { StartUtc = request.StartUtc, EndUtc = request.EndUtc };

        AssertPropertyNames(request, "roomId", "userId", "startUtc", "endUtc");
        AssertPropertyNames(room, "roomId", "roomName");
        AssertPropertyNames(user, "userId", "name");
        AssertPropertyNames(conflict, "startUtc", "endUtc");

        using var conflictJson = JsonDocument.Parse(JsonSerializer.Serialize(conflict, Options));
        Assert.Equal("2026-12-17T10:00:00Z", conflictJson.RootElement.GetProperty("startUtc").GetString());
        Assert.Equal("2026-12-17T10:15:00Z", conflictJson.RootElement.GetProperty("endUtc").GetString());
    }

    // Strict timestamp parsing also applies when the converter is used with a request DTO.
    [Fact]
    public void Create_booking_request_rejects_plus_zero_offset_json()
    {
        const string json = """
            {
              "roomId": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
              "userId": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
              "startUtc": "2026-12-17T10:00:00+00:00",
              "endUtc": "2026-12-17T10:15:00Z"
            }
            """;

        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<CreateBookingRequest>(json, Options));
    }

    // Serialize a value and compare its complete property-name set.
    private static void AssertPropertyNames<T>(T value, params string[] expectedNames)
    {
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(value, Options));
        Assert.Equal(
            expectedNames.Order(),
            json.RootElement.EnumerateObject().Select(property => property.Name).Order());
    }

    // Build a UTC timestamp without relying on local time.
    private static DateTimeOffset Utc(int year, int month, int day, int hour, int minute) =>
        new(year, month, day, hour, minute, 0, TimeSpan.Zero);

    // Mirror the required ASP.NET web naming, enum, and strict timestamp policies.
    private static JsonSerializerOptions CreateOptions()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        options.Converters.Add(new UtcZDateTimeOffsetConverter());
        options.Converters.Add(new JsonStringEnumConverter());
        return options;
    }
}
