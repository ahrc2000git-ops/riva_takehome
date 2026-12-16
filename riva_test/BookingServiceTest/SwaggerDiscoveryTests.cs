// File: SwaggerDiscoveryTests.cs
// Verifies the existing Swagger setup discovers both reference controllers, room query parameters, and the paginated response schema.

using System.Net;
using System.Text.Json;
using Xunit;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class SwaggerDiscoveryTests : IDisposable
{
    private readonly HttpClient _client;

    /// <summary>
    /// Creates a client against the Development host where the existing Swagger middleware is enabled.
    /// </summary>
    /// <param name="fixture">Collection-owned API fixture.</param>
    public SwaggerDiscoveryTests(BookingApiFixture fixture)
    {
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Verifies rooms and users are documented and that rooms expose integer query parameters and the complete paginated 200 response schema.
    /// </summary>
    /// <returns>A task representing the asynchronous Swagger-document test.</returns>
    [Fact]
    public async Task Swagger_discovers_reference_endpoints_and_paginated_room_contract()
    {
        using var response = await _client.GetAsync("/swagger/v1/swagger.json");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        var root = document.RootElement;
        var paths = root.GetProperty("paths");

        var roomsGet = paths.GetProperty("/v1/rooms").GetProperty("get");
        Assert.True(paths.GetProperty("/v1/users").TryGetProperty("get", out _));

        var parameters = roomsGet.GetProperty("parameters").EnumerateArray().ToArray();
        AssertRoomQueryParameter(parameters, "page");
        AssertRoomQueryParameter(parameters, "pageSize");

        var responseSchema = GetJsonResponseSchema(roomsGet, "200");
        var pageSchema = ResolveSchema(root, responseSchema);
        AssertSchemaProperties(pageSchema, "items", "page", "pageSize", "totalCount", "totalPages");
        Assert.Equal("array", pageSchema.GetProperty("properties").GetProperty("items").GetProperty("type").GetString());
    }

    /// <summary>
    /// Disposes this test class's client without disposing the shared API factory.
    /// </summary>
    public void Dispose() => _client.Dispose();

    /// <summary>
    /// Extracts the application/json OpenAPI schema for a specific HTTP status code on an operation.
    /// </summary>
    /// <param name="operation">OpenAPI operation element (e.g., GET /v1/rooms).</param>
    /// <param name="statusCode">HTTP status code key such as "200".</param>
    /// <returns>The raw OpenAPI schema element (inline or $ref).</returns>
    private static JsonElement GetJsonResponseSchema(JsonElement operation, string statusCode) =>
        operation
            .GetProperty("responses")
            .GetProperty(statusCode)
            .GetProperty("content")
            .GetProperty("application/json")
            .GetProperty("schema");

    /// <summary>
    /// Finds a named room query parameter and asserts its OpenAPI location and integer schema.
    /// </summary>
    /// <param name="parameters">All parameters generated for GET /v1/rooms.</param>
    /// <param name="name">Required query-parameter name.</param>
    private static void AssertRoomQueryParameter(JsonElement[] parameters, string name)
    {
        var parameter = Assert.Single(parameters, item => item.GetProperty("name").GetString() == name);
        Assert.Equal("query", parameter.GetProperty("in").GetString());
        Assert.Equal("integer", parameter.GetProperty("schema").GetProperty("type").GetString());
    }

    /// <summary>
    /// Resolves a local OpenAPI schema reference or returns an inline schema unchanged.
    /// </summary>
    /// <param name="root">Swagger document root.</param>
    /// <param name="schema">Possibly referenced schema.</param>
    /// <returns>The concrete schema object.</returns>
    private static JsonElement ResolveSchema(JsonElement root, JsonElement schema)
    {
        if (!schema.TryGetProperty("$ref", out var reference))
        {
            return schema;
        }

        var referencePath = reference.GetString();
        Assert.NotNull(referencePath);
        Assert.StartsWith("#/", referencePath, StringComparison.Ordinal);

        var current = root;
        foreach (var segment in referencePath[2..].Split('/'))
        {
            current = current.GetProperty(segment.Replace("~1", "/").Replace("~0", "~"));
        }

        return current;
    }

    /// <summary>
    /// Asserts that an OpenAPI object schema contains each required paginated-envelope property.
    /// </summary>
    /// <param name="schema">Resolved paginated response schema.</param>
    /// <param name="propertyNames">Required contract property names.</param>
    private static void AssertSchemaProperties(JsonElement schema, params string[] propertyNames)
    {
        var properties = schema.GetProperty("properties");
        foreach (var propertyName in propertyNames)
        {
            Assert.True(properties.TryGetProperty(propertyName, out _), $"Swagger schema is missing '{propertyName}'.");
        }
    }
}
