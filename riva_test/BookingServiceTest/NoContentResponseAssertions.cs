// File: NoContentResponseAssertions.cs
// Shared assertion for successful cancellation responses with exactly 204 and an empty body.

using System.Net;
using Xunit;

namespace BookingServiceTest;

/// <summary>
/// Prevents endpoint and concurrency suites from diverging on the no-content cancellation contract.
/// </summary>
internal static class NoContentResponseAssertions
{
    /// <summary>
    /// Asserts that a successful DELETE response has status 204 and no response-body text.
    /// </summary>
    /// <param name="response">Completed DELETE response to inspect.</param>
    /// <returns>A task representing the asynchronous empty-body assertion.</returns>
    internal static async Task AssertNoContentAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(string.Empty, await response.Content.ReadAsStringAsync());
    }
}
