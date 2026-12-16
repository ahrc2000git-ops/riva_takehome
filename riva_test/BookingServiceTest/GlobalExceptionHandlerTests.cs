// Tests domain-exception mapping directly through IExceptionHandler without an HTTP API harness.
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using RivaBookingService.Exceptions;
using RivaBookingService.Infrastructure;
using RivaBookingService.Models.Dtos;
using Xunit;
using static BookingServiceTest.TestTimestamps;

namespace BookingServiceTest;

public sealed class GlobalExceptionHandlerTests
{
    // Validation exceptions must be claimed and written as sanitized 400 ProblemDetails.
    [Fact]
    public async Task Validation_exception_maps_to_400_problem_details()
    {
        var context = CreateHttpContext("/v1/bookings");
        var handler = CreateHandler(context);
        var exception = new BookingValidationException("roomId must be a non-empty GUID.");

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        Assert.True(handled);
        AssertContentType(context);
        using var problem = await ReadProblemAsync(context);
        AssertProblem(problem.RootElement, 400, "Bad Request", exception.Message, "/v1/bookings");
        Assert.False(problem.RootElement.TryGetProperty("conflicts", out _));
        Assert.False(problem.RootElement.TryGetProperty("stackTrace", out _));
    }

    // Not-found exceptions must be claimed and written as sanitized 404 ProblemDetails.
    [Fact]
    public async Task Not_found_exception_maps_to_404_problem_details()
    {
        var context = CreateHttpContext("/v1/rooms/unknown");
        var handler = CreateHandler(context);
        var exception = new EntityNotFoundException("The requested room was not found.");

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        Assert.True(handled);
        AssertContentType(context);
        using var problem = await ReadProblemAsync(context);
        AssertProblem(problem.RootElement, 404, "Not Found", exception.Message, "/v1/rooms/unknown");
        Assert.False(problem.RootElement.TryGetProperty("conflicts", out _));
        Assert.False(problem.RootElement.TryGetProperty("stackTrace", out _));
    }

    // Conflict exceptions must return ordered, timestamp-only conflict windows with trailing Z values.
    [Fact]
    public async Task Conflict_exception_maps_to_409_with_ordered_identity_free_windows()
    {
        var context = CreateHttpContext("/v1/bookings");
        var handler = CreateHandler(context);
        ConflictWindowDto[] windows =
        [
            new()
            {
                StartUtc = Utc(2026, 12, 17, 10, 0),
                EndUtc = Utc(2026, 12, 17, 11, 0)
            },
            new()
            {
                StartUtc = Utc(2026, 12, 18, 14, 0),
                EndUtc = Utc(2026, 12, 18, 15, 30)
            }
        ];
        var exception = new BookingConflictException("The room is already booked for the requested time.", windows);

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        Assert.True(handled);
        AssertContentType(context);
        var body = await ReadBodyAsync(context);
        using var problem = JsonDocument.Parse(body);
        AssertProblem(problem.RootElement, 409, "Conflict", exception.Message, "/v1/bookings");

        var conflicts = problem.RootElement.GetProperty("conflicts");
        Assert.Equal(JsonValueKind.Array, conflicts.ValueKind);
        Assert.Equal(2, conflicts.GetArrayLength());
        Assert.Equal("2026-12-17T10:00:00Z", conflicts[0].GetProperty("startUtc").GetString());
        Assert.Equal("2026-12-17T11:00:00Z", conflicts[0].GetProperty("endUtc").GetString());
        Assert.Equal("2026-12-18T14:00:00Z", conflicts[1].GetProperty("startUtc").GetString());
        Assert.Equal("2026-12-18T15:30:00Z", conflicts[1].GetProperty("endUtc").GetString());
        foreach (var conflict in conflicts.EnumerateArray())
        {
            Assert.Equal(
                new[] { "endUtc", "startUtc" },
                conflict.EnumerateObject().Select(property => property.Name).Order());
        }

        Assert.DoesNotContain("bookedByUserId", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("bookedByUserName", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("userId", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Alice", body, StringComparison.OrdinalIgnoreCase);
    }

    // Even one supplied conflict must remain a JSON array rather than collapse to an object.
    [Fact]
    public async Task Single_conflict_is_still_an_array()
    {
        var context = CreateHttpContext("/v1/bookings");
        var exception = new BookingConflictException(
            "Conflict",
            [new ConflictWindowDto { StartUtc = Utc(2026, 12, 17, 10, 0), EndUtc = Utc(2026, 12, 17, 10, 15) }]);

        Assert.True(await CreateHandler(context).TryHandleAsync(context, exception, CancellationToken.None));
        AssertContentType(context);

        using var problem = await ReadProblemAsync(context);
        Assert.Equal(JsonValueKind.Array, problem.RootElement.GetProperty("conflicts").ValueKind);
        Assert.Single(problem.RootElement.GetProperty("conflicts").EnumerateArray());
    }

    // Unrelated failures must remain unclaimed for ASP.NET Core's normal exception pipeline.
    [Fact]
    public async Task Unrelated_exception_is_not_claimed()
    {
        var context = CreateHttpContext("/unrelated");

        var handled = await CreateHandler(context).TryHandleAsync(
            context,
            new InvalidOperationException("An internal failure."),
            CancellationToken.None);

        Assert.False(handled);
        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
        Assert.Null(context.Response.ContentType);
        Assert.Equal(0, context.Response.Body.Length);
    }

    // Conflict input must be snapshotted, ordered, non-null, and free of identity properties.
    [Fact]
    public void Conflict_exception_materializes_windows_and_exposes_no_identity()
    {
        var windows = new List<ConflictWindowDto>
        {
            new() { StartUtc = Utc(2026, 12, 17, 10, 0), EndUtc = Utc(2026, 12, 17, 11, 0) },
            new() { StartUtc = Utc(2026, 12, 18, 10, 0), EndUtc = Utc(2026, 12, 18, 11, 0) }
        };
        var exception = new BookingConflictException("Conflict", windows);
        var originalFirstStart = windows[0].StartUtc;

        windows.Clear();
        windows.Add(new ConflictWindowDto());

        Assert.Equal(2, exception.Conflicts.Count);
        Assert.Equal(originalFirstStart, exception.Conflicts[0].StartUtc);
        Assert.NotNull(new BookingConflictException("Conflict").Conflicts);
        Assert.Empty(new BookingConflictException("Conflict").Conflicts);
        Assert.DoesNotContain(
            typeof(BookingConflictException).GetProperties(),
            property => property.Name.Contains("User", StringComparison.OrdinalIgnoreCase));
    }

    // Create a direct HTTP context with real ASP.NET Core ProblemDetails and API JSON services.
    private static DefaultHttpContext CreateHttpContext(string path)
    {
        var services = new ServiceCollection();
        services.AddProblemDetails();
        services.ConfigureHttpJsonOptions(options => ApiJsonSerializerOptions.Configure(options.SerializerOptions));

        var context = new DefaultHttpContext
        {
            RequestServices = services.BuildServiceProvider()
        };
        context.Request.Path = path;
        context.Response.Body = new MemoryStream();
        return context;
    }

    // Create the handler wired with the context's real IProblemDetailsService and a no-op logger.
    private static GlobalExceptionHandler CreateHandler(HttpContext context) =>
        new(
            context.RequestServices.GetRequiredService<IProblemDetailsService>(),
            NullLogger<GlobalExceptionHandler>.Instance);

    // Read and parse a handler response after restoring the stream position.
    private static async Task<JsonDocument> ReadProblemAsync(HttpContext context) =>
        JsonDocument.Parse(await ReadBodyAsync(context));

    // Read the complete handler response as UTF-8 JSON text.
    private static async Task<string> ReadBodyAsync(HttpContext context)
    {
        context.Response.Body.Position = 0;
        using var reader = new StreamReader(context.Response.Body, leaveOpen: true);
        return await reader.ReadToEndAsync();
    }

    // Assert the standard RFC 7807 ProblemDetails fields including framework default type URI.
    private static void AssertProblem(
        JsonElement root,
        int status,
        string title,
        string detail,
        string instance)
    {
        Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("type").GetString()));
        Assert.Equal(status, root.GetProperty("status").GetInt32());
        Assert.Equal(title, root.GetProperty("title").GetString());
        Assert.Equal(detail, root.GetProperty("detail").GetString());
        Assert.Equal(instance, root.GetProperty("instance").GetString());
    }

    // Assert the content type separately from the deserialized payload.
    private static void AssertContentType(HttpContext context)
    {
        Assert.StartsWith("application/problem+json", context.Response.ContentType, StringComparison.OrdinalIgnoreCase);
    }
}
