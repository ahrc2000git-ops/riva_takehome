// File: SwaggerSmokeTests.cs
// Verifies the Development Swagger JSON endpoint responds with 200 OK without runtime schema-generation errors.

using System.Net;
using Xunit;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class SwaggerSmokeTests : IDisposable
{
    private readonly HttpClient _client;

    /// <summary>
    /// Creates a client against the shared Development host where Swagger middleware is enabled.
    /// </summary>
    /// <param name="fixture">Collection-owned API fixture.</param>
    public SwaggerSmokeTests(BookingApiFixture fixture)
    {
        _client = fixture.Factory.CreateClient();
    }

    /// <summary>
    /// Confirms GET /swagger/v1/swagger.json returns 200 OK.
    /// </summary>
    /// <returns>A task representing the asynchronous Swagger smoke test.</returns>
    [Fact]
    public async Task Swagger_json_endpoint_returns_200_ok()
    {
        using var response = await _client.GetAsync("/swagger/v1/swagger.json");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>
    /// Disposes this test class's client without disposing the shared API factory.
    /// </summary>
    public void Dispose() => _client.Dispose();
}
