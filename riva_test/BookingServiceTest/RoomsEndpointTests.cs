// File: RoomsEndpointTests.cs
// HTTP integration tests for deterministic room pagination, exact JSON contracts, and validation ProblemDetails.

using System.Net;
using System.Text.Json;
using Xunit;
using static BookingServiceTest.ApiResponseAssertions;
using static BookingServiceTest.SeedTestData;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class RoomsEndpointTests : IDisposable
{
    private readonly HttpClient _client;

    /// <summary>
    /// Creates an HTTP client against the shared real-PostgreSQL API host.
    /// </summary>
    /// <param name="fixture">Collection-owned API and PostgreSQL fixture.</param>
    public RoomsEndpointTests(BookingApiFixture fixture)
    {
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Verifies that omitted parameters independently default to page 1 and page size 2 with the exact envelope and ordered first two rooms.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Fact]
    public async Task Default_request_returns_exact_first_page_envelope_and_ordered_rooms()
    {
        using var response = await _client.GetAsync("/v1/rooms");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        using var json = await ReadJsonAsync(response);
        AssertRoomPage(json.RootElement, 1, 2, 5, 3,
            (BatmanId, "Batman"),
            (IronManId, "Iron Man"));
    }

    /// <summary>
    /// Verifies default-size pages 2 and 3 and an unclamped page beyond the end with an empty items array and accurate totals.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Fact]
    public async Task Remaining_and_beyond_end_pages_preserve_requested_page_and_totals()
    {
        using (var secondResponse = await _client.GetAsync("/v1/rooms?page=2&pageSize=2"))
        using (var secondJson = await ReadSuccessfulPageAsync(secondResponse))
        {
            AssertRoomPage(secondJson.RootElement, 2, 2, 5, 3,
                (SpiderManId, "Spider-Man"),
                (SupermanId, "Superman"));
        }

        using (var thirdResponse = await _client.GetAsync("/v1/rooms?page=3&pageSize=2"))
        using (var thirdJson = await ReadSuccessfulPageAsync(thirdResponse))
        {
            AssertRoomPage(thirdJson.RootElement, 3, 2, 5, 3,
                (WonderWomanId, "Wonder Woman"));
        }

        using (var beyondResponse = await _client.GetAsync("/v1/rooms?page=4&pageSize=2"))
        using (var beyondJson = await ReadSuccessfulPageAsync(beyondResponse))
        {
            AssertRoomPage(beyondJson.RootElement, 4, 2, 5, 3);
        }
    }

    /// <summary>
    /// Verifies valid custom limits and offsets, independent parameter defaults, maximum page size 50, and ceiling total-page calculation.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Fact]
    public async Task Custom_valid_page_sizes_calculate_parameterized_pages_and_metadata()
    {
        using (var customResponse = await _client.GetAsync("/v1/rooms?page=2&pageSize=3"))
        using (var customJson = await ReadSuccessfulPageAsync(customResponse))
        {
            AssertRoomPage(customJson.RootElement, 2, 3, 5, 2,
                (SupermanId, "Superman"),
                (WonderWomanId, "Wonder Woman"));
        }

        using (var omittedPageResponse = await _client.GetAsync("/v1/rooms?pageSize=1"))
        using (var omittedPageJson = await ReadSuccessfulPageAsync(omittedPageResponse))
        {
            AssertRoomPage(omittedPageJson.RootElement, 1, 1, 5, 5,
                (BatmanId, "Batman"));
        }

        using (var maximumResponse = await _client.GetAsync("/v1/rooms?page=1&pageSize=50"))
        using (var maximumJson = await ReadSuccessfulPageAsync(maximumResponse))
        {
            AssertRoomPage(maximumJson.RootElement, 1, 50, 5, 1,
                (BatmanId, "Batman"),
                (IronManId, "Iron Man"),
                (SpiderManId, "Spider-Man"),
                (SupermanId, "Superman"),
                (WonderWomanId, "Wonder Woman"));
        }
    }

    /// <summary>
    /// Verifies a very large valid page uses overflow-safe offset arithmetic and remains an empty 200 response rather than wrapping onto an earlier page.
    /// </summary>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Fact]
    public async Task Very_large_valid_page_uses_overflow_safe_offset_without_clamping()
    {
        using var response = await _client.GetAsync($"/v1/rooms?page={int.MaxValue}&pageSize=50");

        using var json = await ReadSuccessfulPageAsync(response);
        AssertRoomPage(json.RootElement, int.MaxValue, 50, 5, 1);
    }

    /// <summary>
    /// Verifies every numeric pagination boundary violation is handled by the global RFC 7807 pipeline rather than clamped or redirected.
    /// </summary>
    /// <param name="query">Invalid page and page-size query string.</param>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Theory]
    [InlineData("?page=0&pageSize=2")]
    [InlineData("?page=-1&pageSize=2")]
    [InlineData("?page=1&pageSize=0")]
    [InlineData("?page=1&pageSize=-1")]
    [InlineData("?page=1&pageSize=51")]
    public async Task Invalid_numeric_pagination_returns_bad_request_problem_details(string query)
    {
        using var response = await _client.GetAsync($"/v1/rooms{query}");

        await AssertBadRequestProblemAsync(response, "/v1/rooms");
    }

    /// <summary>
    /// Verifies normal ApiController model-binding failures remain 400 ProblemDetails responses for non-integer query values.
    /// </summary>
    /// <param name="query">Query containing a non-integer pagination value.</param>
    /// <returns>A task representing the asynchronous HTTP test.</returns>
    [Theory]
    [InlineData("?page=not-an-integer")]
    [InlineData("?pageSize=not-an-integer")]
    public async Task Non_integer_pagination_returns_model_binding_problem_details(string query)
    {
        using var response = await _client.GetAsync($"/v1/rooms{query}");

        await AssertBadRequestProblemAsync(response, "/v1/rooms");
    }

    /// <summary>
    /// Disposes this test class's client without disposing the collection-shared API host or database.
    /// </summary>
    public void Dispose() => _client.Dispose();

    /// <summary>
    /// Asserts a successful JSON response and parses its document.
    /// </summary>
    /// <param name="response">Room-page HTTP response.</param>
    /// <returns>A parsed successful page document.</returns>
    private static async Task<JsonDocument> ReadSuccessfulPageAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        return await ReadJsonAsync(response);
    }
}
