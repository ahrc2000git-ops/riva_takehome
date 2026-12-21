// Configures the API's persistence, strict JSON contracts, domain services, error pipeline, CORS, and Swagger.
using Microsoft.AspNetCore.Mvc;
using Microsoft.OpenApi;
using Npgsql;
using RivaBookingService.Infrastructure;
using RivaBookingService.Repositories;
using RivaBookingService.Services;

DateOnlyTypeHandler.EnsureRegistered();

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("BookingDatabase");
if (string.IsNullOrWhiteSpace(connectionString))
{
    throw new InvalidOperationException(
        "The ConnectionStrings:BookingDatabase configuration value is required and cannot be blank. " +
        "Set it in appsettings.json or with the ConnectionStrings__BookingDatabase environment variable.");
}

builder.Services.AddCors(options => CorsPolicyConfiguration.Configure(options, builder.Configuration));

builder.Services.AddControllers()
    .AddJsonOptions(options => ApiJsonSerializerOptions.Configure(options.JsonSerializerOptions));
builder.Services.Configure<ApiBehaviorOptions>(ApiBehaviorConfiguration.ConfigureInvalidModelState);
builder.Services.ConfigureHttpJsonOptions(options => ApiJsonSerializerOptions.Configure(options.SerializerOptions));

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "Riva Meeting Room Booking API",
        Version = "v1",
        Description = "Meeting room booking service with multi-day daily-slot splitting and PostgreSQL GiST overlap prevention."
    });
    options.OperationFilter<ListReadOpenApiOperationFilter>();
});

builder.Services.AddSingleton<NpgsqlDataSource>(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<IDatabaseInitializer, DatabaseInitializer>();
builder.Services.AddScoped<IRoomRepository, RoomRepository>();
builder.Services.AddScoped<IUserRepository, UserRepository>();
builder.Services.AddScoped<IBookingRepository, BookingRepository>();
builder.Services.AddScoped<IRoomService, RoomService>();
builder.Services.AddScoped<IUserService, UserService>();
builder.Services.AddScoped<IBookingService, BookingService>();
builder.Services.AddScoped<IBookingValidator, BookingValidator>();
builder.Services.AddScoped<IBookingSlotSplitter, BookingSlotSplitter>();
builder.Services.AddProblemDetails(ApiBehaviorConfiguration.ConfigureProblemDetails);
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
app.UseCors(CorsPolicyConfiguration.PolicyName);
app.MapControllers();

await using (var scope = app.Services.CreateAsyncScope())
{
    var initializer = scope.ServiceProvider.GetRequiredService<IDatabaseInitializer>();
    var startupLogger = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();

    // PostgreSQL may still be starting (e.g. Compose launched without --wait); retry transient failures.
    await DatabaseStartupRetry.RunAsync(
        initializer.InitializeAsync,
        startupLogger,
        app.Lifetime.ApplicationStopping);
}

await app.RunAsync();

public partial class Program;
