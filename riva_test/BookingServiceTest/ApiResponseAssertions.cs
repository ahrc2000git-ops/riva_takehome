// File: ApiResponseAssertions.cs
// Shared JSON assertions for the locked paginated-room envelope and RFC 7807 error contract.

using System.Net;
using System.Text.Json;
using Xunit;

namespace BookingServiceTest;

/// <summary>
/// Provides reusable, strict response-shape checks without test-only response DTOs hiding serialization errors.
/// </summary>
internal static class ApiResponseAssertions
{
    /// <summary>
    /// Reads an HTTP response body as a JSON document for independent contract assertions.
    /// </summary>
    /// <param name="response">Completed HTTP response whose content is JSON.</param>
    /// <returns>A parsed document that the caller must dispose.</returns>
    internal static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response) =>
        JsonDocument.Parse(await response.Content.ReadAsStringAsync());

    /// <summary>
    /// Asserts every room-page metadata field and each ordered room's exact camelCase contract and deterministic GUID.
    /// </summary>
    /// <param name="root">Root JSON object returned by GET /v1/rooms.</param>
    /// <param name="page">Originally requested one-based page.</param>
    /// <param name="pageSize">Effective requested page size.</param>
    /// <param name="totalCount">Expected total number of room rows.</param>
    /// <param name="totalPages">Expected ceiling page count.</param>
    /// <param name="expectedRooms">Expected ordered room identities and names for this page.</param>
    internal static void AssertRoomPage(
        JsonElement root,
        int page,
        int pageSize,
        int totalCount,
        int totalPages,
        params (Guid RoomId, string RoomName)[] expectedRooms)
    {
        AssertExactProperties(root, "items", "page", "pageSize", "totalCount", "totalPages");
        Assert.Equal(page, root.GetProperty("page").GetInt32());
        Assert.Equal(pageSize, root.GetProperty("pageSize").GetInt32());
        Assert.Equal(totalCount, root.GetProperty("totalCount").GetInt32());
        Assert.Equal(totalPages, root.GetProperty("totalPages").GetInt32());

        var items = root.GetProperty("items");
        Assert.Equal(JsonValueKind.Array, items.ValueKind);
        Assert.Equal(expectedRooms.Length, items.GetArrayLength());

        for (var index = 0; index < expectedRooms.Length; index++)
        {
            var item = items[index];
            AssertExactProperties(item, "roomId", "roomName");
            Assert.Equal(expectedRooms[index].RoomId, item.GetProperty("roomId").GetGuid());
            Assert.Equal(expectedRooms[index].RoomName, item.GetProperty("roomName").GetString());
        }
    }

    /// <summary>
    /// Asserts an RFC 7807 ProblemDetails response's status, media type, and five standard fields, returning the parsed document and raw body.
    /// </summary>
    /// <param name="response">HTTP error response to validate.</param>
    /// <param name="expectedStatus">Required HTTP status code.</param>
    /// <param name="expectedTitle">Required RFC 7807 title.</param>
    /// <param name="expectedInstance">Required path-only request instance.</param>
    /// <returns>The parsed JSON document (caller must dispose) and raw response body string.</returns>
    internal static async Task<(JsonDocument Document, string RawBody)> ReadProblemAsync(
        HttpResponseMessage response,
        HttpStatusCode expectedStatus,
        string expectedTitle,
        string expectedInstance)
    {
        Assert.Equal(expectedStatus, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);

        var body = await response.Content.ReadAsStringAsync();
        var document = JsonDocument.Parse(body);
        try
        {
            var root = document.RootElement;
            Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("type").GetString()));
            Assert.Equal(expectedTitle, root.GetProperty("title").GetString());
            Assert.Equal((int)expectedStatus, root.GetProperty("status").GetInt32());
            Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("detail").GetString()));
            Assert.Equal(expectedInstance, root.GetProperty("instance").GetString());
            return (document, body);
        }
        catch
        {
            document.Dispose();
            throw;
        }
    }

    /// <summary>
    /// Asserts the required 400 ProblemDetails response, including a caller-facing detail and path-only instance.
    /// </summary>
    /// <param name="response">HTTP response returned for invalid input.</param>
    /// <param name="expectedInstance">Expected request path without its query string.</param>
    /// <returns>A task representing the asynchronous assertion.</returns>
    internal static async Task AssertBadRequestProblemAsync(HttpResponseMessage response, string expectedInstance)
    {
        var (document, _) = await ReadProblemAsync(
            response, HttpStatusCode.BadRequest, "Bad Request", expectedInstance);
        document.Dispose();
    }

    /// <summary>
    /// Asserts the standard 404 RFC 7807 ProblemDetails response, including a caller-facing detail and request-path instance.
    /// </summary>
    /// <param name="response">Not-found HTTP response to validate.</param>
    /// <param name="expectedInstance">Expected request path without its query string.</param>
    /// <returns>A task representing the asynchronous assertion.</returns>
    internal static async Task AssertNotFoundProblemAsync(HttpResponseMessage response, string expectedInstance)
    {
        var (document, _) = await ReadProblemAsync(
            response, HttpStatusCode.NotFound, "Not Found", expectedInstance);
        document.Dispose();
    }

    /// <summary>
    /// Compares the complete JSON property-name set, rejecting both missing and additional fields regardless of ordering.
    /// </summary>
    /// <param name="element">JSON object to inspect.</param>
    /// <param name="expectedNames">Exact camelCase property names required by the contract.</param>
    internal static void AssertExactProperties(JsonElement element, params string[] expectedNames)
    {
        Assert.Equal(JsonValueKind.Object, element.ValueKind);
        Assert.Equal(
            expectedNames.Order(StringComparer.Ordinal),
            element.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal));
    }
}
