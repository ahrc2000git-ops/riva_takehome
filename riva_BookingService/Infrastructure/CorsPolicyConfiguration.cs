// File: CorsPolicyConfiguration.cs
// Centralizes CORS allowed-origin resolution, fallback defaults, and policy registration for the Angular frontend.

using Microsoft.AspNetCore.Cors.Infrastructure;

namespace RivaBookingService.Infrastructure;

public static class CorsPolicyConfiguration
{
    public const string PolicyName = "AngularClient";
    public const string DefaultAngularOrigin = "http://localhost:4200";

    /// <summary>
    /// Resolves trimmed, distinct allowed origins from Cors:AllowedOrigins, falling back to the default Angular origin.
    /// </summary>
    /// <param name="configuration">Application configuration containing the optional Cors:AllowedOrigins array.</param>
    /// <returns>Non-empty array of explicitly permitted browser origins.</returns>
    public static string[] ResolveAllowedOrigins(IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);

        var configuredOrigins = configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        var allowedOrigins = configuredOrigins
            .Where(origin => !string.IsNullOrWhiteSpace(origin))
            .Select(origin => origin.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        return allowedOrigins.Length > 0 ? allowedOrigins : [DefaultAngularOrigin];
    }

    /// <summary>
    /// Registers the named AngularClient CORS policy with explicit origins, headers, and methods (no wildcard/credentials).
    /// </summary>
    /// <param name="options">ASP.NET Core CORS options to configure.</param>
    /// <param name="configuration">Application configuration supplying Cors:AllowedOrigins.</param>
    public static void Configure(CorsOptions options, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(options);
        var allowedOrigins = ResolveAllowedOrigins(configuration);

        options.AddPolicy(PolicyName, policy =>
            policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod());
    }
}
