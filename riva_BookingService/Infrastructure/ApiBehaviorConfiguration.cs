// File: ApiBehaviorConfiguration.cs
// Centralizes RFC 7807 ProblemDetails customization for model-binding 400s and sanitized frontend-safe 500 responses.

using Microsoft.AspNetCore.Mvc;

namespace RivaBookingService.Infrastructure;

public static class ApiBehaviorConfiguration
{
    public const string GenericServerErrorDetail =
        "An unexpected error occurred while processing your request. Please try again later.";

    /// <summary>
    /// Normalizes ApiController model-binding failures into RFC 7807 application/problem+json 400 responses.
    /// </summary>
    /// <param name="options">ASP.NET Core ApiBehaviorOptions to configure.</param>
    public static void ConfigureInvalidModelState(ApiBehaviorOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        options.InvalidModelStateResponseFactory = context =>
        {
            var problem = new ValidationProblemDetails(context.ModelState)
            {
                Type = "https://datatracker.ietf.org/doc/html/rfc9110#section-15.5.1",
                Title = "Bad Request",
                Status = StatusCodes.Status400BadRequest,
                Detail = "One or more request parameters are invalid.",
                Instance = context.HttpContext.Request.Path.Value
            };

            return new BadRequestObjectResult(problem)
            {
                ContentTypes = { "application/problem+json" }
            };
        };
    }

    /// <summary>
    /// Ensures unhandled 500 ProblemDetails responses always include a safe, frontend-displayable detail message and request path.
    /// </summary>
    /// <param name="options">ASP.NET Core ProblemDetailsOptions to configure.</param>
    public static void ConfigureProblemDetails(ProblemDetailsOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        options.CustomizeProblemDetails = context =>
        {
            context.ProblemDetails.Instance ??= context.HttpContext.Request.Path.Value;

            if (context.ProblemDetails.Status == StatusCodes.Status500InternalServerError
                && string.IsNullOrWhiteSpace(context.ProblemDetails.Detail))
            {
                context.ProblemDetails.Title = "Internal Server Error";
                context.ProblemDetails.Detail = GenericServerErrorDetail;
            }
        };
    }
}
