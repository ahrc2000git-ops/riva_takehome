// Translates only known domain exceptions into sanitized RFC 7807 ProblemDetails responses.
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Exceptions;
using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Infrastructure;

public sealed class GlobalExceptionHandler : IExceptionHandler
{
    private const string ProblemContentType = "application/problem+json";
    private static readonly JsonSerializerOptions ProblemJsonOptions = CreateJsonOptions();

    // Writes 400, 404, or 409 ProblemDetails for domain exceptions and leaves all other exceptions unhandled.
    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        var (statusCode, title, conflicts) = exception switch
        {
            BookingValidationException => (StatusCodes.Status400BadRequest, "Bad Request", null),
            EntityNotFoundException => (StatusCodes.Status404NotFound, "Not Found", null),
            BookingConflictException conflict =>
                (StatusCodes.Status409Conflict, "Conflict", conflict.Conflicts),
            _ => (0, string.Empty, null)
        };

        if (statusCode == 0)
        {
            return false;
        }

        var problem = new ProblemDetails
        {
            Status = statusCode,
            Title = title,
            Detail = exception.Message,
            Instance = httpContext.Request.Path.Value
        };

        if (conflicts is not null)
        {
            problem.Extensions["conflicts"] = conflicts;
        }

        httpContext.Response.StatusCode = statusCode;
        await httpContext.Response.WriteAsJsonAsync(
            problem,
            ProblemJsonOptions,
            ProblemContentType,
            cancellationToken);

        return true;
    }

    // Creates deterministic camelCase problem JSON with string enums and strict trailing-Z UTC timestamps.
    private static JsonSerializerOptions CreateJsonOptions()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        options.Converters.Add(new UtcZDateTimeOffsetConverter());
        options.Converters.Add(new JsonStringEnumConverter());
        return options;
    }
}
