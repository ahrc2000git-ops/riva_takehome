// File: GlobalExceptionHandler.cs
// Translates known domain exceptions into RFC 7807 ProblemDetails responses via IProblemDetailsService.

using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Exceptions;

namespace RivaBookingService.Infrastructure;

public sealed class GlobalExceptionHandler : IExceptionHandler
{
    private readonly IProblemDetailsService _problemDetailsService;

    /// <summary>
    /// Creates a global exception handler backed by ASP.NET Core's RFC 7807 IProblemDetailsService pipeline.
    /// </summary>
    /// <param name="problemDetailsService">Framework ProblemDetails writer configured via AddProblemDetails.</param>
    public GlobalExceptionHandler(IProblemDetailsService problemDetailsService)
    {
        _problemDetailsService = problemDetailsService ?? throw new ArgumentNullException(nameof(problemDetailsService));
    }

    /// <summary>
    /// Handles 400, 404, and 409 domain exceptions as sanitized RFC 7807 ProblemDetails; leaves unrelated exceptions unhandled.
    /// </summary>
    /// <param name="httpContext">Active HTTP context for the failed request.</param>
    /// <param name="exception">Unhandled exception raised during request execution.</param>
    /// <param name="cancellationToken">Token used to cancel writing the response.</param>
    /// <returns>True when a domain exception was written as ProblemDetails; false for unrelated exceptions.</returns>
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
        return await _problemDetailsService.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = httpContext,
            Exception = exception,
            ProblemDetails = problem
        });
    }
}
