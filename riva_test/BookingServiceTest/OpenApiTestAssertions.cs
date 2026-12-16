// File: OpenApiTestAssertions.cs
// Shared OpenAPI schema lookup and contract assertions reused across Swagger discovery integration tests.

using System.Text.Json;
using Xunit;

namespace BookingServiceTest;

/// <summary>
/// Centralizes OpenAPI $ref resolution and object/ProblemDetails schema assertions for Swagger tests.
/// </summary>
internal static class OpenApiTestAssertions
{
    /// <summary>
    /// Resolves an operation response's schema for a required status code and media type.
    /// </summary>
    /// <param name="root">OpenAPI document root.</param>
    /// <param name="operation">OpenAPI operation object.</param>
    /// <param name="statusCode">Required HTTP status key such as "200" or "409".</param>
    /// <param name="mediaType">Required response media type (defaults to application/json).</param>
    /// <returns>The concrete resolved schema object.</returns>
    internal static JsonElement GetResponseSchema(
        JsonElement root,
        JsonElement operation,
        string statusCode,
        string mediaType = "application/json")
    {
        var schema = operation
            .GetProperty("responses")
            .GetProperty(statusCode)
            .GetProperty("content")
            .GetProperty(mediaType)
            .GetProperty("schema");
        return ResolveSchema(root, schema);
    }

    /// <summary>
    /// Resolves a local OpenAPI $ref pointer or returns an inline schema unchanged.
    /// </summary>
    /// <param name="root">OpenAPI document root.</param>
    /// <param name="schema">Inline schema or local $ref object.</param>
    /// <returns>The concrete OpenAPI schema object.</returns>
    internal static JsonElement ResolveSchema(JsonElement root, JsonElement schema)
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
    /// Asserts that an OpenAPI object schema exposes every required contract property.
    /// </summary>
    /// <param name="schema">Concrete resolved object schema.</param>
    /// <param name="propertyNames">Required camelCase property names.</param>
    internal static void AssertSchemaProperties(JsonElement schema, params string[] propertyNames)
    {
        var properties = schema.GetProperty("properties");
        foreach (var propertyName in propertyNames)
        {
            Assert.True(
                properties.TryGetProperty(propertyName, out _),
                $"Swagger schema is missing '{propertyName}'.");
        }
    }

    /// <summary>
    /// Asserts the standard RFC 7807 ProblemDetails properties exist on a resolved error schema.
    /// </summary>
    /// <param name="schema">Concrete ProblemDetails schema.</param>
    internal static void AssertProblemSchema(JsonElement schema) =>
        AssertSchemaProperties(schema, "type", "title", "status", "detail", "instance");
}
