// File: GlobalExceptionHandler.cs
// The single place request failures are logged: domain exceptions as warnings, unexpected ones as errors.
// Translates known domain exceptions into RFC 7807 ProblemDetails via IProblemDetailsService.

using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using RivaBookingService.Exceptions;

namespace RivaBookingService.Infrastructure;

public sealed class GlobalExceptionHandler : IExceptionHandler
{
    private readonly IProblemDetailsService _problemDetailsService;
    private readonly ILogger<GlobalExceptionHandler> _logger;

    /// <summary>
    /// Creates a global exception handler backed by ASP.NET Core's RFC 7807 IProblemDetailsService pipeline and logger.
    /// </summary>
    /// <param name="problemDetailsService">Framework ProblemDetails writer configured via AddProblemDetails.</param>
    /// <param name="logger">Structured logger for handled domain errors and unhandled exceptions.</param>
    public GlobalExceptionHandler(
        IProblemDetailsService problemDetailsService,
        ILogger<GlobalExceptionHandler> logger)
    {
        _problemDetailsService = problemDetailsService ?? throw new ArgumentNullException(nameof(problemDetailsService));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>
    /// Handles 400, 404, and 409 domain exceptions as sanitized RFC 7807 ProblemDetails; logs and delegates unrelated exceptions.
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

        var request = httpContext.Request;

        if (statusCode == 0)
        {
            _logger.LogError(
                exception,
                "Unhandled exception on {Method} {Path}{Query}.",
                request.Method,
                request.Path.Value,
                request.QueryString.Value);
            return false;
        }

        _logger.LogWarning(
            "Domain exception mapped to HTTP {StatusCode} on {Method} {Path}{Query}: {Message}",
            statusCode,
            request.Method,
            request.Path.Value,
            request.QueryString.Value,
            exception.Message);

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
