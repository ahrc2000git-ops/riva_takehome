// File: BookingSwaggerDiscoveryTests.cs
// Verifies Development Swagger exposes the RIVA-4 routes, request/success schemas, and RFC 7807 error responses.

using System.Net;
using System.Text.Json;
using Xunit;
using static BookingServiceTest.OpenApiTestAssertions;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class BookingSwaggerDiscoveryTests : IDisposable
{
    private readonly HttpClient _client;

    /// <summary>
    /// Creates a client against the shared Development host with Swagger middleware enabled.
    /// </summary>
    /// <param name="fixture">Collection-owned real-PostgreSQL API fixture.</param>
    public BookingSwaggerDiscoveryTests(BookingApiFixture fixture)
    {
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Verifies POST and GET-by-ID are discoverable with their locked request, response, slot, and error contracts.
    /// </summary>
    /// <returns>A task representing the asynchronous OpenAPI document test.</returns>
    [Fact]
    public async Task Swagger_discovers_booking_routes_and_request_success_and_error_contracts()
    {
        using var response = await _client.GetAsync("/swagger/v1/swagger.json");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        var root = document.RootElement;
        var paths = root.GetProperty("paths");
        var post = paths.GetProperty("/v1/bookings").GetProperty("post");
        var get = paths.GetProperty("/v1/bookings/{id}").GetProperty("get");

        var requestSchema = ResolveSchema(
            root,
            post.GetProperty("requestBody")
                .GetProperty("content")
                .GetProperty("application/json")
                .GetProperty("schema"));
        AssertSchemaProperties(requestSchema, "roomId", "userId", "startUtc", "endUtc");

        var createdSchema = GetResponseSchema(root, post, "201");
        AssertBookingResponseSchema(root, createdSchema);
        var okSchema = GetResponseSchema(root, get, "200");
        AssertBookingResponseSchema(root, okSchema);

        foreach (var status in new[] { "400", "404", "409" })
        {
            AssertProblemSchema(GetResponseSchema(root, post, status, "application/problem+json"));
        }

        foreach (var status in new[] { "400", "404" })
        {
            AssertProblemSchema(GetResponseSchema(root, get, status, "application/problem+json"));
        }

        var idParameter = Assert.Single(
            get.GetProperty("parameters").EnumerateArray(),
            parameter => parameter.GetProperty("name").GetString() == "id");
        Assert.Equal("path", idParameter.GetProperty("in").GetString());
        Assert.Equal("string", idParameter.GetProperty("schema").GetProperty("type").GetString());
        Assert.Equal("uuid", idParameter.GetProperty("schema").GetProperty("format").GetString());
    }

    /// <summary>
    /// Disposes this test's client without disposing the collection-shared host.
    /// </summary>
    public void Dispose() => _client.Dispose();

    /// <summary>
    /// Asserts the complete BookingResponse schema and its nested ordered-slot item contract.
    /// </summary>
    /// <param name="root">OpenAPI document root.</param>
    /// <param name="schema">Concrete BookingResponse schema.</param>
    private static void AssertBookingResponseSchema(JsonElement root, JsonElement schema)
    {
        AssertSchemaProperties(
            schema,
            "bookingId", "roomId", "roomName", "bookedByUserId", "bookedByUserName",
            "startUtc", "endUtc", "createdAtUtc", "status", "slots");
        var slots = schema.GetProperty("properties").GetProperty("slots");
        Assert.Equal("array", slots.GetProperty("type").GetString());
        var slotSchema = ResolveSchema(root, slots.GetProperty("items"));
        AssertSchemaProperties(slotSchema, "bookingSlotId", "dateUtc", "startUtc", "endUtc", "status");
    }
}
