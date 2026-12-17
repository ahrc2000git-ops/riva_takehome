// File: BookingListSwaggerDiscoveryTests.cs
// Verifies Development OpenAPI documents every RIVA-5 list route, parameter, array schema, nested DTO, and ProblemDetails response.

using System.Net;
using System.Text.Json;
using Xunit;
using static BookingServiceTest.OpenApiTestAssertions;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class BookingListSwaggerDiscoveryTests : IDisposable
{
    private readonly HttpClient _client;

    /// <summary>
    /// Creates a client against the existing shared Development host without creating another factory or clock.
    /// </summary>
    /// <param name="fixture">Collection-owned PostgreSQL/API fixture.</param>
    public BookingListSwaggerDiscoveryTests(BookingApiFixture fixture)
    {
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Verifies all four list operations expose exact parameter locations/formats, unpaginated BookingResponse arrays, and 400/404 contracts.
    /// </summary>
    /// <returns>A task representing the asynchronous OpenAPI contract test.</returns>
    [Fact]
    public async Task Swagger_documents_all_list_routes_parameters_array_responses_and_problem_details()
    {
        using var response = await _client.GetAsync("/swagger/v1/swagger.json");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        var root = document.RootElement;
        var paths = root.GetProperty("paths");

        AssertListOperation(
            root,
            paths.GetProperty("/v1/bookings"),
            [("date", "query", "date"), ("roomId", "query", "uuid")]);
        AssertListOperation(
            root,
            paths.GetProperty("/v1/rooms/{id}/bookings"),
            [("id", "path", "uuid"), ("date", "query", "date")]);
        AssertListOperation(
            root,
            paths.GetProperty("/v1/users/{userId}/bookings"),
            [("userId", "path", "uuid")]);
        AssertListOperation(
            root,
            paths.GetProperty("/v1/bookings/past"),
            [("roomId", "query", "uuid"), ("userId", "query", "uuid"), ("date", "query", "date")]);
    }

    /// <summary>
    /// Disposes only this test's client and leaves the shared host and fixed clock intact.
    /// </summary>
    public void Dispose() => _client.Dispose();

    /// <summary>
    /// Asserts one list operation's complete parameter and response contract without pagination or cancellation semantics.
    /// </summary>
    /// <param name="root">OpenAPI document root.</param>
    /// <param name="pathItem">OpenAPI PathItem object containing the GET operation.</param>
    /// <param name="expectedParameters">Exact parameter names, locations, and schema formats.</param>
    private static void AssertListOperation(
        JsonElement root,
        JsonElement pathItem,
        (string Name, string Location, string Format)[] expectedParameters)
    {
        Assert.False(pathItem.TryGetProperty("delete", out _));
        var operation = pathItem.GetProperty("get");

        var parameters = operation.GetProperty("parameters").EnumerateArray().ToArray();
        Assert.Equal(expectedParameters.Length, parameters.Length);
        foreach (var expected in expectedParameters)
        {
            var parameter = Assert.Single(parameters, item => item.GetProperty("name").GetString() == expected.Name);
            Assert.Equal(expected.Location, parameter.GetProperty("in").GetString());
            var schema = parameter.GetProperty("schema");
            Assert.Equal("string", schema.GetProperty("type").GetString());
            Assert.Equal(expected.Format, schema.GetProperty("format").GetString());
            if (expected.Location == "path")
            {
                Assert.True(parameter.GetProperty("required").GetBoolean());
            }
            else
            {
                Assert.False(parameter.TryGetProperty("required", out var required) && required.GetBoolean());
            }
        }

        var successSchema = GetResponseSchema(root, operation, "200");
        Assert.Equal("array", successSchema.GetProperty("type").GetString());
        AssertBookingResponseSchema(root, ResolveSchema(root, successSchema.GetProperty("items")));

        var responses = operation.GetProperty("responses");
        foreach (var status in new[] { "400", "404" })
        {
            AssertProblemSchema(GetResponseSchema(root, operation, status, "application/problem+json"));
        }

        Assert.False(responses.TryGetProperty("204", out _));
        Assert.False(responses.TryGetProperty("409", out _));
    }
}
