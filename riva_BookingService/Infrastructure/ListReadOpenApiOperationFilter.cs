// File: ListReadOpenApiOperationFilter.cs
// Documents raw-bound list route/query values with their public UUID and calendar-date OpenAPI formats.
using Microsoft.OpenApi;
using Swashbuckle.AspNetCore.SwaggerGen;

namespace RivaBookingService.Infrastructure;

public sealed class ListReadOpenApiOperationFilter : IOperationFilter
{
    private static readonly IReadOnlyDictionary<string, string> ParameterFormats =
        new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["date"] = "date",
            ["id"] = "uuid",
            ["roomId"] = "uuid",
            ["userId"] = "uuid"
        };

    /// <summary>
    /// Applies string UUID/date schema formats to matching raw-bound API parameters without changing runtime binding.
    /// </summary>
    /// <param name="operation">OpenAPI operation currently being generated.</param>
    /// <param name="context">Swagger generation context for the operation.</param>
    public void Apply(OpenApiOperation operation, OperationFilterContext context)
    {
        ArgumentNullException.ThrowIfNull(operation);
        ArgumentNullException.ThrowIfNull(context);

        if (operation.Parameters is null)
        {
            return;
        }

        var stringParameterNames = context.ApiDescription.ParameterDescriptions
            .Where(description => description.Type == typeof(string) && description.Name is not null)
            .Select(description => description.Name!)
            .ToHashSet(StringComparer.Ordinal);

        foreach (var parameter in operation.Parameters.OfType<OpenApiParameter>())
        {
            if (parameter.Name is not null
                && stringParameterNames.Contains(parameter.Name)
                && ParameterFormats.TryGetValue(parameter.Name, out var format))
            {
                parameter.Schema ??= new OpenApiSchema();
                if (parameter.Schema is OpenApiSchema schema)
                {
                    schema.Type = JsonSchemaType.String;
                    schema.Format = format;
                }
            }
        }
    }
}
