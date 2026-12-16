# Spec

## RIVA-4 — Create Booking and Get Booking by ID

### Goal

Implement `POST /v1/bookings` and `GET /v1/bookings/{id}` using the existing .NET 10, Dapper, PostgreSQL, validation, splitting, error-handling, and test infrastructure. Creation must atomically persist one parent `Booking` and all UTC daily `BookingSlot` rows. PostgreSQL's existing partial GiST exclusion constraint must remain the authority for overlap detection, with all conflicts reported through privacy-safe RFC 7807 `409 Conflict` responses.

### Scope

In scope:
- Single-day and multi-day booking creation from 15 minutes through exactly 14 days.
- Retrieval of one booking by its parent booking ID, including display data and child slots.
- Room existence and active-user verification.
- Atomic parent/slot insertion, deterministic slot insertion order, conflict rollback, and occupied-window lookup.
- SQLSTATE `23P01` to `409 Conflict` and SQLSTATE `23503` to `404 Not Found` mappings.
- Lifecycle status mapping for parent bookings and slots.
- Development Swagger exposure and comprehensive real-PostgreSQL HTTP/database tests.

Out of scope:
- Schedule, room-schedule, user-booking, and past-booking list endpoints from RIVA-5.
- Cancellation endpoints and cancellation visibility/filtering policy from RIVA-6.
- The dedicated simultaneous-request race suite from RIVA-7. The database-backed implementation must nevertheless be race-safe.
- Authentication, frontend work, schema redesign, or a parent-table overlap constraint.

Preserve the existing schema, DTO public shapes/accessors, JSON contracts, validation messages, and all RIVA-1 through RIVA-3 behavior.

## API Contracts

### `POST /v1/bookings`

Request JSON uses the existing `CreateBookingRequest` contract:
- `roomId`: non-empty GUID.
- `userId`: non-empty GUID.
- `startUtc`: inclusive UTC timestamp, strictly uppercase trailing `Z`.
- `endUtc`: exclusive UTC timestamp, strictly uppercase trailing `Z`.

On success:
- Return `201 Created`, not `200 OK`.
- Return the exact relative header `Location: /v1/bookings/{bookingId}` using the newly generated parent ID.
- Return a complete `BookingResponse` with the existing fields only: `bookingId`, `roomId`, `roomName`, `bookedByUserId`, `bookedByUserName`, `startUtc`, `endUtc`, `createdAtUtc`, `status`, and `slots`.
- `startUtc` and `endUtc` preserve the requested parent span; `createdAtUtc` comes from injected `TimeProvider.GetUtcNow()`.
- `roomName` and `bookedByUserName` come from the persisted/joined room and user records.
- `slots` is an array ordered by ascending `startUtc`; each item contains only `bookingSlotId`, `dateUtc`, `startUtc`, `endUtc`, and `status`.
- Newly created parents and slots have `cancelled_at_utc = NULL` and normally serialize with status `Upcoming` because creation requires a future start.
- Timestamps serialize in UTC with trailing `Z`, slot dates as `YYYY-MM-DD`, and statuses as exact enum strings such as `Upcoming` and `InProgress`.

The POST response and a subsequent GET of the `Location` URI must represent the same persisted parent, display data, timestamps, statuses, and slot IDs/ranges.

### `GET /v1/bookings/{id}`

- Return `200 OK` with the same complete `BookingResponse` shape when the parent booking exists.
- Load the parent, joined room/user display data, and child slots in ascending `slot_start_utc` order.
- Do not add date, active-schedule, or past-schedule filtering to this endpoint.
- Do not introduce cancellation-endpoint or RIVA-6 read-visibility behavior. Status mapping must still respect cancellation timestamps if present.
- Return `400 Bad Request` for `Guid.Empty` and malformed route GUIDs.
- Return `404 Not Found` for a well-formed, non-empty ID with no parent booking row.

## Lifecycle Mapping

Centralize status derivation and DTO mapping so POST and GET cannot disagree. Apply the following rules independently to each parent or slot, using its own timestamps and cancellation value and the injected clock:
1. If `cancelledAtUtc` is non-null, status is `Cancelled`.
2. Otherwise, if `startUtc > nowUtc`, status is `Upcoming`.
3. Otherwise, if `endUtc <= nowUtc`, status is `Past`.
4. Otherwise, status is `InProgress`.

Do not add a persisted `Status` property to the domain models or alter the locked DTOs.

## Components and Dependency Injection

Add separate, one-class-per-file components following existing room/user patterns:
- `Controllers/BookingsController.cs`: `[ApiController]`, route binding, response creation, contextual logging, and delegation only.
- `Services/IBookingService.cs` and `Services/BookingService.cs`: validation, reference checks, ID/time creation, splitting orchestration, repository coordination, status calculation, and DTO mapping.
- `Repositories/IBookingRepository.cs` and `Repositories/BookingRepository.cs`: explicit parameterized PostgreSQL persistence and reads, transaction handling, SQLSTATE translation, and conflict-window queries.
- Focused reusable internal read/mapping/status helpers if needed, each in its own file.

Register booking service and repository as scoped interfaces/implementations in `Program.cs`. Keep `NpgsqlDataSource` and `TimeProvider` singleton. Reuse `IBookingValidator`, `IBookingSlotSplitter`, `IRoomRepository.RoomExistsAsync`, and `IUserRepository.GetActiveUserAsync`; do not duplicate their rules or reference lookups.

All controller actions and service methods must follow existing logging conventions: contextual `try/catch`, domain errors logged with `LogWarning`, unexpected failures with `LogError`, cancellation allowed to propagate, and `throw;` used so `GlobalExceptionHandler` remains the single HTTP error translator.

## Creation Workflow

1. The service calls `IBookingValidator.Validate` before persistence. Existing deterministic validation behavior and wording remain unchanged.
2. Verify the room exists. A missing room produces `EntityNotFoundException` and HTTP `404`.
3. Verify `GetActiveUserAsync` returns a user. Unknown and inactive users both produce `EntityNotFoundException` and HTTP `404`.
4. Generate a new parent booking ID, set `createdAtUtc` from `TimeProvider`, retain null cancellation, and use `IBookingSlotSplitter` to create the complete ascending daily slot list.
5. Call `BookingRepository.CreateBookingAsync` with the parent and slots.
6. In one PostgreSQL transaction:
   - Insert exactly one `bookings` parent row.
   - Insert every `booking_slots` row in ascending `slot_start_utc` order; do not depend on accidental input ordering.
   - Commit only after all inserts succeed.
   - Roll back on every failure. A failure on any day must leave no new parent and no slots from that request.
7. After commit, obtain the full display response through the same joined booking-read projection and DTO mapper used by GET, avoiding duplicate room/user/slot mapping logic.
8. The controller returns `201 Created` with the exact relative `Location` and response body.

Do not use check-then-insert as the occupancy guard, an application semaphore, a request queue, or a GiST constraint on `bookings`. The existing active-slot exclusion constraint is the sole occupancy authority.

## SQLSTATE and Conflict Handling

### Exclusion violation `23P01`

- Catch this PostgreSQL error at the repository persistence boundary.
- Roll back the creation transaction before reading conflict information.
- Use a fresh or otherwise usable post-rollback connection/transaction; never query through the aborted transaction.
- Query all `booking_slots` for the requested `room_id` where `cancelled_at_utc IS NULL` and `slot_start_utc < endUtc AND slot_end_utc > startUtc`.
- Return actual persisted `BookingSlot` windows, not expanded parent spans and not merely the first slot that triggered the exception.
- Order windows deterministically by ascending `slot_start_utc` and then ascending `slot_end_utc`.
- Throw `BookingConflictException` containing those windows. Its message must be human-readable, nonempty, and identity-free.

The existing global handler must emit `application/problem+json`, status/title `409`/`Conflict`, nonempty `detail`, request-path `instance`, and a `conflicts` extension that is always a JSON array. Every array item has only `startUtc` and `endUtc`.

The entire raw 409 body—including `detail`, extensions, and normal ProblemDetails fields—must contain neither the existing booker's GUID nor name. Do not join users, select user columns, or add `bookedByUserId`/`bookedByUserName` to conflict reporting.

### Foreign-key violation `23503`

- Roll back and translate SQLSTATE `23503` to `EntityNotFoundException`, producing RFC 7807 `404 Not Found`, including when a reference disappears after the preliminary checks.
- Do not let this SQLSTATE escape as an unhandled `500`.
- Translate only the intended SQLSTATEs; unrelated database/infrastructure errors must propagate through normal unexpected-error handling.

## Validation and Error Requirements

All listed failures use the existing RFC 7807 pipeline and never create partial rows:

| Condition | Required result |
|---|---|
| Offset-less timestamp, `-07:00`, another nonzero offset, or `+00:00` | `400 Bad Request` through strict JSON/model binding |
| Off-grid minute such as `:07`, nonzero seconds, or fractional seconds | `400 Bad Request` |
| Duration under 15 minutes | `400`; detail retains the explicit `at least 15 minutes` wording |
| Duration over 14 days | `400`; detail retains the explicit advice to create a `separate booking` |
| Exactly 15 minutes or exactly 14 days | Valid, subject to all other rules |
| `startUtc == nowUtc` or `startUtc < nowUtc` | `400 Bad Request` |
| Zero-length or reversed interval | `400 Bad Request` |
| Empty or malformed room/user GUID | `400 Bad Request` |
| Unknown valid room ID | `404 Not Found` |
| Unknown valid user ID or inactive user | `404 Not Found` |
| Empty or malformed GET booking ID | `400 Bad Request` |
| Unknown valid GET booking ID | `404 Not Found` |
| Any active same-room overlap | `409 Conflict` with all occupied slot windows |

Adjacent half-open ranges, identical windows in different rooms, and an immediately adjacent multi-day tail must succeed.

## Required Automated Coverage

Use `BookingApiFactory`, the shared nonparallel PostgreSQL collection, Testcontainers or the supported connection-string override, and `FakeTimeProvider`. Use December 2026 fixtures against the initial fake clock. Isolate shared-database scenarios with unique rooms/windows/IDs, reliable cleanup, or scoped before/after counts; never assume global booking counts are zero.

1. **Creation and Location dereference:** Create a single-day booking, assert `201`, exact relative `Location`, complete response, and one slot. Follow `Location` and assert `200` with matching booker ID/name, room name, parent fields, and slot ID/range.
2. **Adjacency and room isolation:** Same-room `10:00–11:00Z` then `11:00–12:00Z` both succeed; two different rooms at `10:00–11:00Z` both succeed.
3. **Midnight boundary:** `Dec 16 23:00Z` to `Dec 17 00:00Z` returns `201`; direct SQL verifies exactly one child row on Dec 16 and zero on Dec 17.
4. **All overlap shapes:** Existing `10:00–11:00Z`, then independently exercise exact `10:00–11:00Z`, partial-start `09:30–10:30Z`, partial-end `10:30–11:30Z`, contained `10:15–10:45Z`, and wrapping `09:00–12:00Z`. Each returns `409` with `detail`, the occupied range in `conflicts`, and no new rows. Inspect each entire raw body for absence of the existing booker's GUID and name.
5. **Multi-day creation and adjacent tail:** `Dec 16 10:00Z` to `Dec 18 14:00Z` returns `201`; direct SQL verifies one parent and exactly three daily, contiguous, ascending slots. `Dec 18 14:00Z` to `15:00Z` then returns `201`.
6. **First/middle/last-day rollback:** For each position, create a pre-existing 15-minute booking inside a requested three-day span. The request returns `409`; scoped direct-SQL before/after assertions prove zero new parent rows and zero new child rows, including no parent-only orphan.
7. **Multiple conflicts:** With existing Dec 16 `10:00–11:00Z` and Dec 17 `14:00–15:00Z` bookings, request Dec 16 `09:00Z` to Dec 17 `16:00Z`. Assert `409` lists both exact slot ranges in deterministic order, contains no user identity, and persists nothing new.
8. **HTTP validation:** Exercise every 400 row above, including both applicable request-body and GET route GUID cases. Check minimum-duration and separate-booking message substrings and ensure malformed binding remains ProblemDetails rather than a server error.
9. **Missing/inactive entities:** Exercise unknown room, unknown user, committed inactive user, and unknown GET booking ID; all return `404`.
10. **Lifecycle mapping:** Verify exact start/end boundaries and cancellation precedence in focused mapping tests, and verify newly created HTTP responses use `Upcoming`.
11. **Foreign-key backstop:** Exercise repository creation with a missing referenced entity or an equivalent deterministic SQLSTATE `23503` setup; assert `EntityNotFoundException`, rollback, and no unhandled PostgreSQL exception.
12. **Ordering and contract regression:** Verify multi-day response/database slots are ascending and inspect the repository loop to confirm inserts explicitly use that order. Existing DTO shape, strict serialization, schema, SQL, room/user, middleware, and Swagger tests must remain intact and unweakened.

## Completion Criteria

- `dotnet build RivaBooking.sln` succeeds.
- `dotnet test RivaBooking.sln --nologo` passes against real PostgreSQL with no failed or skipped existing tests.
- Development Swagger discovers both new routes and their request, success, and error contracts for manual testing.
- Production code remains human-readable, interface-backed, parameterized, one class per file, and documented with file-level and method-level comments describing purpose, inputs, and outputs.
