// File: CorsTests.cs
// HTTP integration tests for the configured Angular-development CORS preflight and rejection of untrusted allow-origin headers.

using System.Net;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class CorsTests : IDisposable
{
    private readonly BookingApiFixture _fixture;
    private readonly HttpClient _client;

    /// <summary>
    /// Creates an HTTP client against the API host with its normal CORS registration and middleware.
    /// </summary>
    /// <param name="fixture">Collection-owned API fixture.</param>
    public CorsTests(BookingApiFixture fixture)
    {
        _fixture = fixture;
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Verifies the exact OPTIONS preflight returns 204 and echoes only the configured trusted Angular origin.
    /// </summary>
    /// <returns>A task representing the asynchronous preflight test.</returns>
    [Fact]
    public async Task Allowed_angular_origin_receives_successful_cors_preflight()
    {
        using var request = CreatePreflightRequest("http://localhost:4200");

        using var response = await _client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.True(response.Headers.TryGetValues("Access-Control-Allow-Origin", out var origins));
        Assert.Equal("http://localhost:4200", Assert.Single(origins));
    }

    /// <summary>
    /// Verifies an untrusted origin receives no Access-Control-Allow-Origin header, without requiring CORS itself to return 403.
    /// </summary>
    /// <returns>A task representing the asynchronous preflight test.</returns>
    [Fact]
    public async Task Untrusted_origin_receives_no_allow_origin_header()
    {
        using var request = CreatePreflightRequest("https://untrusted.example");

        using var response = await _client.SendAsync(request);

        Assert.False(response.Headers.Contains("Access-Control-Allow-Origin"));
    }

    /// <summary>
    /// Verifies whitespace-only Cors:AllowedOrigins configuration falls back cleanly to http://localhost:4200.
    /// </summary>
    /// <returns>A task representing the asynchronous CORS fallback test.</returns>
    [Fact]
    public async Task Blank_cors_origins_configuration_falls_back_to_default_angular_origin()
    {
        using var factory = _fixture.Factory.WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, config) =>
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Cors:AllowedOrigins:0"] = "   ",
                    ["Cors:AllowedOrigins:1"] = null
                })));
        using var client = factory.CreateClient();
        using var request = CreatePreflightRequest("http://localhost:4200");

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.True(response.Headers.TryGetValues("Access-Control-Allow-Origin", out var origins));
        Assert.Equal("http://localhost:4200", Assert.Single(origins));
    }

    /// <summary>
    /// Verifies overriding Cors:AllowedOrigins honors the custom origin and rejects the unconfigured default origin.
    /// </summary>
    /// <returns>A task representing the asynchronous CORS override test.</returns>
    [Fact]
    public async Task Custom_cors_origin_override_replaces_default_origin()
    {
        using var factory = _fixture.Factory.WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, config) =>
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Cors:AllowedOrigins:0"] = "https://booking.example"
                })));
        using var client = factory.CreateClient();

        using var allowedRequest = CreatePreflightRequest("https://booking.example");
        using var allowedResponse = await client.SendAsync(allowedRequest);
        Assert.Equal(HttpStatusCode.NoContent, allowedResponse.StatusCode);
        Assert.True(allowedResponse.Headers.TryGetValues("Access-Control-Allow-Origin", out var origins));
        Assert.Equal("https://booking.example", Assert.Single(origins));

        using var disallowedRequest = CreatePreflightRequest("http://localhost:4200");
        using var disallowedResponse = await client.SendAsync(disallowedRequest);
        Assert.False(disallowedResponse.Headers.Contains("Access-Control-Allow-Origin"));
    }

    /// <summary>
    /// Builds the Spec's complete rooms preflight request with both required Origin and Access-Control-Request-Method headers.
    /// </summary>
    /// <param name="origin">Trusted or untrusted caller origin.</param>
    /// <returns>A disposable OPTIONS request for /v1/rooms.</returns>
    private static HttpRequestMessage CreatePreflightRequest(string origin)
    {
        var request = new HttpRequestMessage(HttpMethod.Options, "/v1/rooms");
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "GET");
        return request;
    }

    /// <summary>
    /// Disposes this test class's client without disposing the shared factory.
    /// </summary>
    public void Dispose() => _client.Dispose();
}
