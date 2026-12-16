# Spec — RIVA-2 Domain Contracts, Strict UTC JSON, Validation, Slot Splitting, and ProblemDetails

## 1. Goal

Implement the reusable domain and validation foundation for the Riva Meeting Room Booking API in the existing .NET 10 solution. This ticket supplies canonical models and DTOs, strict trailing-`Z` UTC JSON handling, deterministic booking validation, UTC calendar-day slot splitting, and global RFC 7807 domain-error handling.

The finalized answers and Shared Understanding Summary in `docs/Grilling-Session.md` take precedence over contradictory earlier proposals. Preserve the RIVA-1 schema, startup initialization, Npgsql/Dapper architecture, Swagger configuration, and existing tests.

## 2. Scope

Implement production code under `riva_BookingService/` and focused unit/component tests under `riva_test/BookingServiceTest/`.

This ticket does **not** implement booking endpoints, booking persistence, room/user lookup endpoints, conflict discovery, lifecycle-status calculation, cancellation, or the shared HTTP integration-test factory.

## 3. Public Types and File Layout

Use one public type per file. Production namespaces and type names are contractual.

### 3.1 Domain models — `RivaBookingService.Models`

Create these public types in `Models/`:

| Type | Required public shape |
|---|---|
| `Room` | Sealed class with `Guid RoomId`, `string RoomName` |
| `User` | Sealed class with `Guid UserId`, `string Name`, `bool Active` |
| `Booking` | Sealed class with `Guid BookingId`, `Guid RoomId`, `Guid BookedByUserId`, `DateTimeOffset BookingStartUtc`, `DateTimeOffset BookingEndUtc`, `DateTimeOffset CreatedAtUtc`, `DateTimeOffset? CancelledAtUtc` |
| `BookingSlot` | Sealed class with `Guid BookingSlotId`, `Guid BookingId`, `Guid RoomId`, `DateOnly SlotDateUtc`, `DateTimeOffset SlotStartUtc`, `DateTimeOffset SlotEndUtc`, `DateTimeOffset? CancelledAtUtc` |
| `BookingStatus` | Enum containing exactly `Upcoming`, `InProgress`, `Past`, `Cancelled` |

Model properties use PascalCase and public `get; init;` accessors. Non-nullable strings must be initialized safely, such as `string.Empty`. `CancelledAtUtc` defaults to `null`. Do not add persisted `Status` properties to `Booking` or `BookingSlot`; lifecycle status is derived later.

### 3.2 DTOs — `RivaBookingService.Models.Dtos`

Create these sealed classes in `Models/Dtos/`, with public `get; init;` properties:

| Type | C# properties | JSON contract |
|---|---|---|
| `CreateBookingRequest` | `Guid RoomId`, `Guid UserId`, `DateTimeOffset StartUtc`, `DateTimeOffset EndUtc` | `roomId`, `userId`, `startUtc`, `endUtc` |
| `BookingResponse` | `Guid BookingId`, `Guid RoomId`, `string RoomName`, `Guid BookedByUserId`, `string BookedByUserName`, `DateTimeOffset StartUtc`, `DateTimeOffset EndUtc`, `DateTimeOffset CreatedAtUtc`, `BookingStatus Status`, `IReadOnlyList<BookingSlotResponse> Slots` | `bookingId`, `roomId`, `roomName`, `bookedByUserId`, `bookedByUserName`, `startUtc`, `endUtc`, `createdAtUtc`, `status`, `slots` |
| `BookingSlotResponse` | `Guid BookingSlotId`, `DateOnly DateUtc`, `DateTimeOffset StartUtc`, `DateTimeOffset EndUtc`, `BookingStatus Status` | `bookingSlotId`, `dateUtc`, `startUtc`, `endUtc`, `status` |
| `RoomResponse` | `Guid RoomId`, `string RoomName` | `roomId`, `roomName` |
| `UserResponse` | `Guid UserId`, `string Name` | `userId`, `name` |
| `ConflictWindowDto` | `DateTimeOffset StartUtc`, `DateTimeOffset EndUtc` | `startUtc`, `endUtc` |

Initialize non-nullable DTO strings to `string.Empty` and `BookingResponse.Slots` to an empty collection so default construction does not introduce nullability warnings. `Slots` must serialize as an array, including when empty.

ASP.NET's normal camelCase policy supplies the JSON names. Configure enum serialization so statuses are emitted as exactly `"Upcoming"`, `"InProgress"`, `"Past"`, or `"Cancelled"`, never numeric values. `dateUtc` uses ISO `yyyy-MM-dd`. All DTO `DateTimeOffset` values use the custom UTC converter below.

`ConflictWindowDto` must not contain a booking ID, room ID, user ID, username, or any other booker identity.

## 4. Strict UTC JSON Converter

Create `public sealed class UtcZDateTimeOffsetConverter : JsonConverter<DateTimeOffset>` in `RivaBookingService.Infrastructure`.

### 4.1 Deserialization

The converter must inspect the raw JSON token and its complete string value rather than relying on permissive framework date parsing.

Accepted syntax is an extended ISO-8601 calendar date/time with uppercase `T` and uppercase trailing `Z`:

```text
yyyy-MM-ddTHH:mmZ
yyyy-MM-ddTHH:mm:ssZ
yyyy-MM-ddTHH:mm:ss.fffffffZ
```

The fractional part is optional and may contain 1–7 digits. The parsed date/time must be valid and its offset must be UTC. Use invariant, round-trip parsing after validating the complete syntax; do not apply local-time assumptions.

Consequently:

- Accept `"2026-12-17T10:00:00Z"` and return offset zero.
- Accept syntactically valid fractional-`Z` input at the JSON layer; booking validation subsequently rejects any nonzero subsecond ticks.
- Reject `"2026-12-17T10:00:00"` because it has no explicit trailing `Z`.
- Reject `"2026-12-17T10:00:00+00:00"` despite its zero offset.
- Reject nonzero offsets such as `-07:00` and `+02:00`.
- Reject lowercase `z`, leading/trailing whitespace inside the value, non-date strings, impossible dates, non-string JSON tokens, and additional trailing content.

Throw `JsonException` for every invalid token or value. Do not silently return a default timestamp or convert a non-UTC offset. When used by `[ApiController]` model binding, these failures must surface as HTTP 400; they occur before the domain-exception handler.

The converter is responsible only for UTC syntax and valid timestamp parsing. It does not enforce future time, 15-minute alignment, ordering, or duration.

### 4.2 Serialization

Writing must be symmetric and must never emit `+00:00`. Convert the value's instant to UTC and emit:

- `yyyy-MM-dd'T'HH:mm:ss'Z'` when there are no fractional ticks.
- The same form with 1–7 significant fractional-second digits when needed.

For example, a zero-fraction value serializes as `"2026-12-17T10:00:00Z"`. Round-tripping must preserve the instant and all significant ticks.

## 5. Booking Validation

Create the following public contracts in `RivaBookingService.Infrastructure`, each in its own file:

```csharp
public interface IBookingValidator
{
    void Validate(CreateBookingRequest request);
}

public sealed class BookingValidator : IBookingValidator
{
    public BookingValidator(TimeProvider timeProvider);
    public void Validate(CreateBookingRequest request);
}
```

`BookingValidator` obtains the clock only through constructor-injected `TimeProvider`; it must not call `DateTimeOffset.UtcNow`, `DateTime.UtcNow`, or `TimeProvider.System` directly. Capture `GetUtcNow()` once for a validation call so the future comparison is deterministic.

Every caller-input violation throws `BookingValidationException` with a useful message. Apply the rules in this order: null request, empty room ID, empty user ID, UTC offsets, timestamp precision/grid, time ordering, minimum duration, maximum duration, then future start. This makes failures deterministic when more than one rule is violated.

| Rule | Required behavior and message |
|---|---|
| Request | A null request is invalid: `Request body is required.` |
| Room ID | `Guid.Empty` is invalid: `roomId must be a non-empty GUID.` |
| User ID | `Guid.Empty` is invalid: `userId must be a non-empty GUID.` |
| UTC defense in depth | A directly constructed request with either nonzero `DateTimeOffset.Offset` is invalid: `startUtc and endUtc must be UTC timestamps.` Raw `+00:00` JSON has already been rejected by the converter. |
| Precision and grid | Both values must have minutes divisible by 15, zero seconds, and zero sub-minute ticks. Accept `:00`, `:15`, `:30`, `:45`; reject off-grid minutes, seconds, milliseconds, microseconds, and any other subsecond ticks. Message: `startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.` |
| Ordering | Require `EndUtc > StartUtc`; zero-length and reversed ranges fail with `endUtc must be later than startUtc.` |
| Minimum duration | Require `EndUtc - StartUtc >= 15 minutes`; exactly 15 minutes is valid. Shorter ranges fail with `A booking must be at least 15 minutes.` |
| Maximum duration | Require `EndUtc - StartUtc <= 14 days`; exactly 14 days is valid. Longer ranges fail with `A booking cannot exceed 14 days. Create a separate booking for the remaining time.` |
| Future-only start | Require `StartUtc > timeProvider.GetUtcNow()`. Both a past start and exact equality with the current instant fail with `startUtc must be strictly later than the current UTC time.` |

Do not check room/user existence or user activity here; those are later repository/service concerns producing 404.

## 6. UTC Day Splitting

Create these public contracts in `RivaBookingService.Infrastructure`:

```csharp
public interface IBookingSlotSplitter
{
    IReadOnlyList<BookingSlot> Split(
        Guid bookingId,
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc);
}

public sealed class BookingSlotSplitter : IBookingSlotSplitter
{
    public IReadOnlyList<BookingSlot> Split(
        Guid bookingId,
        Guid roomId,
        DateTimeOffset startUtc,
        DateTimeOffset endUtc);
}
```

The splitter is a pure UTC calendar operation and does not need a clock or database access. Its normal precondition is a validator-approved, UTC, half-open range with `endUtc > startUtc`; it may throw `ArgumentException` for direct programmer misuse rather than duplicating booking validation.

For each occupied UTC calendar day:

1. Start at the original `startUtc`.
2. End the slice at the earlier of the next UTC midnight (`00:00:00Z`) and the original `endUtc`.
3. Emit a `BookingSlot`, then continue from that slice's exclusive end.
4. Stop when the cursor equals `endUtc`; never emit an empty slot at a midnight end.

Every returned slot must have:

- The supplied `BookingId` and `RoomId`.
- A newly generated, nonempty, unique `BookingSlotId`.
- `SlotDateUtc = DateOnly.FromDateTime(SlotStartUtc.UtcDateTime)`.
- UTC `SlotStartUtc` and `SlotEndUtc` contained within that single UTC date, with the end permitted to equal the following midnight.
- `CancelledAtUtc = null`.

For validator-approved input, slots are ascending, nonempty, contiguous half-open intervals (`previous.SlotEndUtc == next.SlotStartUtc`), reconstruct exactly `[startUtc,endUtc)`, and are each at least 15 minutes.

Required boundary outcomes:

- Same day `10:00Z → 11:30Z`: one slot.
- Dec 16 `23:00Z → Dec 17 00:00Z`: exactly one Dec 16 slot and no Dec 17 slot.
- Dec 16 `23:45Z → Dec 17 00:15Z`: two slots, `[23:45,00:00)` and `[00:00,00:15)`.
- Dec 16 `10:00Z → Dec 18 14:00Z`: three ascending daily slots.
- An exact 14-day span is supported. If it begins mid-day it can touch 15 UTC dates and correctly produce 15 slots; a midnight-to-midnight 14-day span produces 14.

The splitter generates slot IDs but does not generate the parent booking ID.

## 7. Domain Exceptions and RFC 7807 Pipeline

Create the following in `RivaBookingService.Infrastructure`, one type per file:

- `BookingValidationException : Exception`, representing HTTP 400.
- `EntityNotFoundException : Exception`, representing HTTP 404.
- `BookingConflictException : Exception`, representing HTTP 409.
- `GlobalExceptionHandler : IExceptionHandler`.

Each exception exposes a message constructor. `BookingConflictException` additionally accepts an `IEnumerable<ConflictWindowDto>` and exposes a non-null `IReadOnlyList<ConflictWindowDto> Conflicts`; materialize the input so later caller mutation cannot change the exception. It must not expose user identity properties.

`GlobalExceptionHandler.TryHandleAsync` maps domain exceptions as follows:

| Exception | Status | `title` | `detail` | Additional contract |
|---|---:|---|---|---|
| `BookingValidationException` | 400 | `Bad Request` | Exception message | No stack trace or internal exception details |
| `EntityNotFoundException` | 404 | `Not Found` | Exception message | No stack trace or internal exception details |
| `BookingConflictException` | 409 | `Conflict` | Exception message | `ProblemDetails.Extensions["conflicts"]` contains the supplied windows |

Responses use `application/problem+json` and standard RFC 7807 fields. Set `instance` to the request path. The `conflicts` extension is always a JSON array for `BookingConflictException`, including for one item; each item contains only `startUtc` and `endUtc`, serialized with trailing `Z`. Do not add `conflicts` to 400 or 404 responses.

A 409 body must not contain `bookedByUserId`, `bookedByUserName`, a user ID, or a booker name in its extension data, message construction, or handler-added metadata. Preserve conflict-window ordering supplied to the exception.

After writing a handled domain response, return `true`. For unrelated exception types, return `false` and leave normal ASP.NET Core exception handling in control; do not misclassify arbitrary failures as 400, 404, or 409.

## 8. Program.cs and Dependency Injection

Extend `Program.cs` without replacing existing RIVA-1 registrations:

- Keep singleton `NpgsqlDataSource`, singleton `TimeProvider.System`, scoped database initializer, controllers, and Swagger.
- Register `AddScoped<IBookingValidator, BookingValidator>()`.
- Register `AddScoped<IBookingSlotSplitter, BookingSlotSplitter>()`.
- Register `AddExceptionHandler<GlobalExceptionHandler>()` using the framework's stateless handler lifetime.
- Call `builder.Services.AddProblemDetails()`.
- Configure controllers' `JsonSerializerOptions` with `UtcZDateTimeOffsetConverter` and string enum conversion. Do not register a competing general `DateTimeOffset` converter that bypasses strict parsing.
- Call `app.UseExceptionHandler()` before `app.MapControllers()` and before handling requests.
- Preserve the existing development Swagger document/UI.

Domain validation belongs in the validator, and domain exceptions are translated only by the global handler. Future controllers must not need manual `try/catch` or duplicated time-validation logic.

## 9. Tests and Verification

Add `Microsoft.Extensions.TimeProvider.Testing` to `riva_test/BookingServiceTest/BookingServiceTest.csproj` and use `FakeTimeProvider` for clock-dependent validation. Keep the existing test namespace and all RIVA-1 tests.

Add meaningful automated coverage for:

1. **Converter:** accepted trailing-`Z` input; offset-less, `-07:00`, `+02:00`, `+00:00`, lowercase-`z`, invalid-token, and impossible-date rejection via `JsonException`; fractional parsing; trailing-`Z` writing; and tick-preserving round-trip.
2. **JSON DTO contracts:** camelCase names, string `BookingStatus`, `yyyy-MM-dd` slot date, and trailing-`Z` DTO timestamps.
3. **Validation:** all four valid minute increments; off-grid start and end; seconds and multiple subsecond precisions; zero/reversed ranges; below-minimum and exact-minimum duration; exact 14 days and over-maximum duration; required message text; past, exact-now, and strictly future starts using `FakeTimeProvider`; empty room and user GUIDs; and nonzero offsets in directly constructed requests.
4. **Splitting:** same-day, midnight-exclusive end, cross-midnight, multi-day, and exact 14-day spans; ordering, dates, IDs, contiguity, full-range reconstruction, no empty terminal slot, and minimum slot duration for valid input. Include a mid-day 14-day case that yields 15 slots.
5. **Error handling:** independently exercise 400, 404, and 409 handling and inspect status, content type, title, detail, instance, and extensions. Verify 409 conflict timestamps and absence of user identity. Verify unrelated exceptions are not claimed by the domain handler.
6. **Registration:** confirm scoped validator/splitter resolve with the shared `TimeProvider`, and the controllers' JSON options contain the strict converter and string enum support.

Do not build the reusable `WebApplicationFactory` API harness in this ticket and do not add test-only production controllers. Direct converter, handler, options, and service-component tests are sufficient.

From the repository root, both commands must complete successfully:

```bash
dotnet build RivaBooking.sln
dotnet test RivaBooking.sln
```

Existing PostgreSQL/Testcontainers behavior must remain intact.

## 10. Explicit Exclusions

Do not add or modify:

- API controllers or `/v1` routes.
- Booking orchestration, SQL persistence, repositories for booking creation, or conflict queries.
- Room/user endpoints, CORS, or the shared `BookingApiFactory` (RIVA-3).
- Lifecycle-status calculation beyond defining `BookingStatus` and its DTO serialization.
- Room/user existence or active-user checks (RIVA-4 and later).
- Cancellation behavior, concurrency tests, database schema/constraints, seed data, or authentication.
- Angular/client work or final README/API walkthrough documentation.
