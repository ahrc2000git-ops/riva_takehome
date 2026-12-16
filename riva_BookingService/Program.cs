// Configures the API's persistence, strict JSON contracts, domain services, error pipeline, and Swagger.
using System.Text.Json.Serialization;
using Microsoft.OpenApi;
using Npgsql;
using RivaBookingService.Infrastructure;
using RivaBookingService.Repositories;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("BookingDatabase");
if (string.IsNullOrWhiteSpace(connectionString))
{
    throw new InvalidOperationException(
        "The ConnectionStrings:BookingDatabase configuration value is required and cannot be blank. " +
        "Set it in appsettings.json or with the ConnectionStrings__BookingDatabase environment variable.");
}

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.Converters.Add(new UtcZDateTimeOffsetConverter());
        options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
    });
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "Riva Meeting Room Booking API",
        Version = "v1",
        Description = "Meeting room booking service with multi-day daily-slot splitting and PostgreSQL GiST overlap prevention."
    });
});

builder.Services.AddSingleton<NpgsqlDataSource>(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<IDatabaseInitializer, DatabaseInitializer>();
builder.Services.AddScoped<IBookingValidator, BookingValidator>();
builder.Services.AddScoped<IBookingSlotSplitter, BookingSlotSplitter>();
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI(options =>
    {
        options.SwaggerEndpoint("/swagger/v1/swagger.json", "Riva Meeting Room Booking API v1");
    });
}

app.UseExceptionHandler();
app.MapControllers();

await using (var scope = app.Services.CreateAsyncScope())
{
    var initializer = scope.ServiceProvider.GetRequiredService<IDatabaseInitializer>();
    await initializer.InitializeAsync(app.Lifetime.ApplicationStopping);
}

await app.RunAsync();

public partial class Program;
