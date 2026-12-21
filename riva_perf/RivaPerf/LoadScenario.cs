// File: LoadScenario.cs
// One named HTTP workload: how to build each request and which status code counts as success.
using System.Net;

namespace RivaPerf;

public sealed record LoadScenario(
    string Name,
    HttpStatusCode ExpectedStatus,
    Func<HttpRequestMessage> CreateRequest);
