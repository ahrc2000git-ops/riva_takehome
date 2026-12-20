# Eval Rubric — RIVA-2

## Evaluation Standard

Evaluate the finished workspace independently against RIVA-2 and the finalized Q22/Q25 contract. Inspect actual public types, serializer behavior, middleware output, validation decisions, and generated slots; do not infer correctness from file names, test names, or a green suite alone. Use small independent probes where useful, especially for raw JSON tokens, subsecond ticks, exact time boundaries, middleware privacy, and midnight splitting.

**Approval requires at least 90/100 and satisfaction of every critical gate.** A critical failure cannot be offset by points elsewhere. Later-ticket endpoints are not required and do not compensate for missing foundation behavior.

## Critical Gates

1. `RivaBooking.sln` builds and its complete automated suite passes without removing, skipping, or weakening the RIVA-1 PostgreSQL checks.
2. JSON timestamps are genuinely raw-token strict: missing offsets, nonzero offsets, and `+00:00` are rejected, while valid uppercase trailing-`Z` input and trailing-`Z` response serialization work. A converter that merely parses and normalizes offsets fails this gate.
3. Validator behavior uses injectable `TimeProvider` and correctly enforces strict future start, the full 15-minute grid including all subsecond ticks, ordering, inclusive 15-minute/14-day limits, and nonempty GUIDs.
4. Splitting produces exact ascending contiguous half-open UTC-day slices, including no empty terminal slot at midnight and correct exact-14-day behavior.
5. The real registered exception pipeline emits the required 400/404/409 ProblemDetails shapes; every 409 contains structured time-only conflicts and no booker identity anywhere in the body.
6. Validator, splitter, converter, enum handling, and exception handling are wired into application DI/JSON/middleware without displacing RIVA-1 startup or introducing premature endpoint/persistence scope.

## Scored Criteria — 100 Points

### 1. Domain Model and DTO Fidelity — 12 points

- **4 points:** `Room`, `User`, `Booking`, `BookingSlot`, and `BookingStatus` exist in `RivaBookingService.Models` with the schema-aligned property names/types, nullable cancellation timestamps, `DateOnly` slot date, and all four exact enum members.
- **5 points:** Every required DTO exists in `RivaBookingService.Models.Dtos` with the exact C# and camelCase JSON fields. `BookingResponse` has all parent/booker/room fields and a slots collection; `ConflictWindowDto` contains only start/end.
- **3 points:** Slot dates use `yyyy-MM-dd`, statuses serialize as strings including `InProgress`, timestamp DTOs use trailing `Z`, and non-nullable reference properties do not create avoidable nullability hazards.

### 2. Strict and Symmetric UTC Conversion — 18 points

- **7 points:** Only complete valid ISO-8601 uppercase-`T`/uppercase-`Z` forms are accepted. Offset-less input, `+00:00`, positive/negative offsets, lowercase `z`, non-string tokens, malformed values, impossible dates, whitespace, and trailing content fail through `JsonException` rather than defaulting or local-time conversion.
- **4 points:** The converter inspects the raw token before parsing, uses invariant round-trip semantics, returns UTC offset zero, and leaves alignment/business rules to the validator.
- **4 points:** Writing always emits UTC with trailing `Z`, never `+00:00`; zero-fraction values have the clean seconds form and significant fractional ticks survive a round-trip.
- **3 points:** The converter is registered specifically in controllers' JSON options so `[ApiController]` binding failures become 400, with no competing permissive `DateTimeOffset` path.

### 3. BookingValidator Contract and Boundaries — 20 points

- **4 points:** `IBookingValidator.Validate(CreateBookingRequest)` and its sealed implementation are public, interface-backed, and constructor-inject `TimeProvider`. No static/system clock bypass exists, and `GetUtcNow()` is sampled consistently.
- **5 points:** Both timestamps require `:00/:15/:30/:45`, zero seconds, and zero sub-minute ticks. Independent probes cannot sneak through milliseconds, microseconds, residual ticks, or an off-grid end timestamp. Direct nonzero-offset requests are also rejected.
- **4 points:** Zero and reversed ranges fail; 15 minutes exactly succeeds while anything shorter fails; 14 days exactly succeeds while anything longer fails.
- **3 points:** Minimum and maximum messages contain the required UX meaning: at least 15 minutes, and creation of a separate booking when over 14 days. Other messages identify the violated rule.
- **2 points:** Past and exact-current starts fail, while a strictly future aligned start succeeds under a controlled fake clock.
- **2 points:** Empty room and user GUIDs independently fail as validation errors; existence/activity lookup is not prematurely embedded in this component.

### 4. BookingSlotSplitter Semantics — 17 points

- **3 points:** The prescribed interface and sealed implementation return populated domain `BookingSlot` objects, retain the supplied parent/room IDs, assign unique nonempty slot IDs, derive `SlotDateUtc` from each UTC start, and leave cancellation null.
- **5 points:** Slices are strictly within one UTC date, ascending, nonempty, contiguous, and reconstruct the original half-open interval without gaps or overlaps. Valid inputs yield no slot below 15 minutes.
- **4 points:** Same-day, midnight-end, and cross-midnight behavior is exact, particularly one slot for `23:00Z → 00:00Z` and two correct slots for `23:45Z → 00:15Z`.
- **3 points:** Multi-day and exact-14-day spans split correctly; a mid-day 14-day interval is not wrongly forced into 14 slots and may produce 15.
- **2 points:** The implementation is a focused pure calendar algorithm with no database, clock, local-timezone, or status/orchestration responsibility.

### 5. ProblemDetails and Privacy-Safe Error Pipeline — 20 points

- **4 points:** The three domain exceptions and `GlobalExceptionHandler : IExceptionHandler` are separate, focused types. `BookingConflictException.Conflicts` is a stable non-null read-only collection of time-only DTOs.
- **6 points:** Actual handled responses have status/title pairs 400/`Bad Request`, 404/`Not Found`, 409/`Conflict`; detail is the domain message, instance is the request path, content type is `application/problem+json`, and stack/internal details are absent.
- **5 points:** A 409 extension named `conflicts` is always an array with only `startUtc` and `endUtc`, trailing-`Z` timestamps, preserved ordering, and no `conflicts` extension on 400/404.
- **3 points:** The complete serialized 409 body is free of user IDs, usernames, `bookedByUserId`, and `bookedByUserName`, including handler metadata and exception text supplied by normal use.
- **2 points:** Handled exceptions are claimed exactly once; unrelated exceptions are not swallowed or mislabeled as domain errors.

### 6. DI, Architecture, and Scope Discipline — 8 points

- **3 points:** Validator and splitter are scoped; the existing `TimeProvider` remains singleton; the exception handler, ProblemDetails services, JSON converters, and `UseExceptionHandler()` are registered in the correct order before controller mapping.
- **2 points:** One production type per file, clear namespaces, thin reusable components, and no duplicated static time/validation helpers. Existing Npgsql, initializer, and Swagger registrations remain operational.
- **3 points:** No premature controllers, booking SQL/orchestration, lifecycle calculator, conflict lookup, cancellation, CORS, shared HTTP factory, schema changes, or client work was introduced.

### 7. Build Health and Meaningful Verification — 5 points

- **2 points:** .NET 10 build and the full suite complete cleanly, with `Microsoft.Extensions.TimeProvider.Testing` added appropriately and existing database tests retained.
- **3 points:** Submitted verification genuinely distinguishes valid and invalid boundaries, inspects serialized/error bodies rather than only status codes, and covers splitter state invariants. Assertions are specific; empty test discovery, swallowed exceptions, broad arbitrary-exception checks, tautologies, and disabled tests receive no credit.

## Independent Verification Guidance

Run `dotnet build RivaBooking.sln` and `dotnet test RivaBooking.sln` from the repository root. Inspect `Program.cs` and resolved JSON options rather than assuming attributes alone configure the pipeline.

Probe serialization separately from booking validation: a fractional-`Z` value may be a valid JSON timestamp yet must fail booking validation. Check ticks finer than milliseconds and exact `startUtc == nowUtc`. For errors, inspect the raw response body and content type, not only the exception object's properties.

For splitting, compare every emitted start/end/date and adjacent boundary, sum/reconstruct the occupied range, and explicitly inspect an interval ending at midnight. Do not penalize the absence of RIVA-3 through RIVA-8 endpoints, persistence services, status calculators, HTTP factories, concurrency suites, or final documentation.
