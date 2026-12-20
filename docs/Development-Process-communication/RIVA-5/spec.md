# Spec

## RIVA-5 — Schedule, User, Room, and Past Booking Read Endpoints

### Goal

Implement the four booking list-read endpoints using the existing .NET 10, ASP.NET Core, Dapper, PostgreSQL, RFC 7807, Swagger, and real-database test infrastructure. Every list view must partition at the **BookingSlot** level, return matching slots grouped under their original parent `BookingResponse`, and reuse one shared joined projection/grouping and response-mapping approach.

The final Q12, Q23, and Q24 decisions govern this ticket: active user views exclude past bookings; mid-span bookings may appear in both active and past views with disjoint slot subsets; active parents and child slots are ascending; past parents and child slots are descending.

### Scope

In scope:
- `GET /v1/bookings?date=YYYY-MM-DD&roomId={guid}`.
- `GET /v1/rooms/{id}/bookings?date=YYYY-MM-DD`.
- `GET /v1/users/{userId}/bookings`.
- `GET /v1/bookings/past?roomId={guid}&userId={guid}&date=YYYY-MM-DD`.
- Strict optional-filter validation, room/active-user reference validation, empty-array behavior, deterministic ordering, lifecycle mapping, and Development OpenAPI documentation.
- Comprehensive HTTP, direct-PostgreSQL, response-contract, ordering, and OpenAPI coverage using the existing shared integration fixture.

Out of scope:
- RIVA-6 cancellation endpoints or any new write behavior.
- Schema changes, DTO shape changes, pagination, authentication, frontend work, and the RIVA-7 concurrency suite.
- Changing creation, conflict handling, room/user reference endpoints, or the established unfiltered GET-by-ID contract.

Preserve all RIVA-1 through RIVA-4 behavior. In particular, `GET /v1/bookings/{id}` must continue returning an existing parent with **all** child slots, including past and cancelled slots and cancelled-parent states, with child slots ascending. It must not acquire any of the list-view cancellation, active/past, or date filters.

## API Contract

| Endpoint | View | Optional filters | Required reference checks |
|---|---|---|---|
| `GET /v1/bookings` | Active slots across all rooms | `date`, `roomId` | `roomId`, when supplied |
| `GET /v1/rooms/{id}/bookings` | Active slots for route room | `date` | Route `id` must identify an existing room |
| `GET /v1/users/{userId}/bookings` | Active slots for route user across all rooms | None | Route `userId` must identify an existing active user |
| `GET /v1/bookings/past` | Past slots across all rooms/users | `roomId`, `userId`, `date`, combinable with AND semantics | Every supplied room/user reference |

All successful list responses are `200 OK` with an **unpaginated JSON array** of `BookingResponse` objects. Do not wrap results in `PagedResponse` or add metadata. No matches return exactly a successful empty array, `200 []`, after applicable reference checks have succeeded.

A parent appears at most once in a response. Its `slots` array contains only slots matching that request's view and filters. Parents with no matching slots are omitted.

## Slot Selection and Filter Semantics

For each request, capture one `nowUtc = TimeProvider.GetUtcNow()` value and use that same value for SQL selection and all parent/slot lifecycle mapping. Never use PostgreSQL `now()`, `CURRENT_TIMESTAMP`, `DateTimeOffset.UtcNow`, or another system-clock read for these operations.

Every list query must defensively require both:

```sql
b.cancelled_at_utc IS NULL
AND s.cancelled_at_utc IS NULL
```

The three active views additionally select:

```sql
s.slot_end_utc > @NowUtc
```

The past view instead selects:

```sql
s.slot_end_utc <= @NowUtc
```

Consequences:
- A slot ending exactly at `nowUtc` is past, not active.
- A slot starting exactly at `nowUtc` and ending later is active and has status `InProgress`.
- Active views include only non-cancelled `Upcoming` or `InProgress` child slots; elapsed child slots are excluded even when their original parent is still in progress.
- The past view includes only non-cancelled elapsed child slots.
- A mid-span parent may occur in both an active response and a past response, but the two responses contain disjoint child-slot subsets.
- Filtering is based on remaining non-cancelled slots, not the original parent end timestamp. Cancelling trailing slots must not keep elapsed slots artificially active merely because the original parent end is still in the future.

When `date` is present, also require `s.slot_date_utc = @DateUtc`. This is the occupied **UTC slot date**, not a local date, parent start date, or a timestamp-overlap calculation. Combined room, user, and date filters use AND semantics. Room filtering uses the booked room; user filtering uses `b.booked_by_user_id`.

The exclusive-midnight rule follows naturally: a booking from Dec 16 23:00Z to Dec 17 00:00Z has only a Dec 16 slot, so it matches `date=2026-12-16` and never `date=2026-12-17`.

## Response Shape and Lifecycle Semantics

Reuse the locked RIVA-4 DTOs and JSON serialization without adding or removing fields.

Each parent object contains exactly:
- `bookingId`
- `roomId`
- `roomName`
- `bookedByUserId`
- `bookedByUserName`
- `startUtc`
- `endUtc`
- `createdAtUtc`
- `status`
- `slots`

Each child slot contains exactly:
- `bookingSlotId`
- `dateUtc`
- `startUtc`
- `endUtc`
- `status`

`roomName` and `bookedByUserName` come from the joined persisted room/user rows. Timestamps retain the established trailing-`Z` UTC representation, slot dates use `YYYY-MM-DD`, and statuses use exact strings such as `Upcoming`, `InProgress`, `Past`, and, only where the pre-existing unfiltered GET-by-ID requires it, `Cancelled`.

List filtering must not rewrite the parent representation:
- `startUtc` and `endUtc` remain the original parent `bookings.booking_start_utc` and `booking_end_utc`, even when only one matching day is returned.
- `createdAtUtc`, room/user identity, and display names remain the original persisted values.
- Parent `status` is independently derived from the original parent span and the request's `nowUtc`; it is not recomputed from the filtered slot subset.
- Each returned child status is independently derived from that child's own timestamps.
- Therefore, a mid-span parent in `/v1/bookings/past` can have parent status `InProgress` while its returned child slot has status `Past`.

Apply the existing lifecycle precedence independently to parent and child: cancellation first, then future start as `Upcoming`, then end at/before now as `Past`, otherwise `InProgress`.

## Ordering

Ordering is part of the public contract and must be deterministic:

| View | Parent collection | Child `slots` arrays |
|---|---|---|
| All three active views | Original parent `startUtc` ascending, then `bookingId` ascending | Child `startUtc` ascending, then `endUtc` ascending, then `bookingSlotId` ascending |
| `/v1/bookings/past` | Original parent `startUtc` descending, then `bookingId` descending | Child `startUtc` descending, then `endUtc` descending, then `bookingSlotId` descending |
| Existing GET-by-ID | Not applicable | Preserve ascending child ordering |

Parent ordering uses the original parent `BookingResponse.startUtc`, not the earliest or latest matching child slot. Do not let the shared mapper force past children back into ascending order, and do not change GET-by-ID ordering while adding direction-aware list mapping.

## Validation and Error Behavior

All binding and domain failures must use the existing RFC 7807 pipeline, returning `application/problem+json` with meaningful `detail` and request-path `instance`. No listed validation or lookup failure may become an unhandled `500`.

### Date validation

For every endpoint that defines `date`:
- Omitted `date` means no date filter.
- An explicitly supplied empty value such as `?date=` is invalid and returns `400 Bad Request`.
- Accept only the exact calendar-date grammar `YYYY-MM-DD`, parsed invariantly as a real `DateOnly`.
- Reject impossible dates such as `2026-02-30`, non-contract forms such as `2026-2-03` or `02/03/2026`, timestamps, and other malformed/non-date values with `400`.
- Do not rely on culture-sensitive or nullable `DateOnly?` model binding to enforce this contract.

### GUID validation

For every route or query GUID defined by the four routes:
- Malformed GUID text returns `400 Bad Request`.
- An explicitly empty query value such as `roomId=` or `userId=` returns `400`; nullable GUID binding must not silently treat it as an omitted filter.
- The all-zero `Guid.Empty` value returns `400`, including route IDs.
- Validate all supplied input syntax before performing list retrieval.

### Reference validation

After syntactic validation and before returning list contents:
- A well-formed, nonzero room ID that does not exist returns `404 Not Found` on the all-rooms route when supplied as `roomId`, on the room-scoped route, and on the past route when supplied.
- A well-formed, nonzero user ID that is unknown **or inactive** returns `404 Not Found` on the user-scoped route and on the past route when supplied.
- Reuse `IRoomRepository.RoomExistsAsync` and `IUserRepository.GetActiveUserAsync`; do not create divergent reference semantics.
- With combined past filters, check every supplied reference before querying/returning an empty result. An unknown room or user must produce `404`, not `200 []`, even if another filter would guarantee no matches.
- A valid existing room/active user with no matching bookings returns `200 []`.

| Condition | Result |
|---|---|
| Invalid, empty, malformed, or impossible supplied date | `400 Bad Request` |
| Malformed, explicitly empty, or all-zero route/query GUID | `400 Bad Request` |
| Unknown valid room ID | `404 Not Found` |
| Unknown or inactive valid user ID | `404 Not Found` |
| Valid references and filters, but no matching slots | `200 OK` with `[]` |

## Implementation and Architecture Requirements

- Keep controllers thin. `BookingsController`, `RoomsController`, and `UsersController` should bind raw inputs, delegate to `IBookingService`, log contextually, and form HTTP results only. Ensure the static `/v1/bookings/past` route coexists correctly with `/v1/bookings/{id}`.
- Add focused, interface-backed service/repository list operations in separate files as needed. Preserve scoped service/repository registrations, singleton `NpgsqlDataSource`, and singleton `TimeProvider`.
- Centralize optional date/GUID validation and reference-check orchestration so the four routes cannot drift.
- Implement list reads with explicit parameterized `snake_case` Dapper SQL. Qualify joined parent and child columns with aliases such as `b` and `s`, particularly `booking_id`, `room_id`, and `cancelled_at_utc`.
- Use a shared joined/flat parent-plus-slot projection and a shared grouping helper for all four list endpoints. One list operation should fetch the required parent and slot data in one joined query rather than issuing an additional slot query per parent (no N+1 reads). Separate reference-existence lookups are permitted.
- Reuse `BookingReadModel`, `BookingResponseMapper`, and lifecycle derivation where practical, extending mapping to support explicit child ordering without changing public DTO shapes or unfiltered GET-by-ID behavior.
- Apply filters in SQL, not by loading all bookings and filtering only in memory. Group only rows that already satisfy the relevant parent/slot cancellation, active/past, room, user, and UTC-date predicates.
- Pass the single captured `nowUtc` through the service to SQL and mapping. Do not recapture it for individual parents or slots.
- Controllers and service methods must follow the repository's `try/catch` logging conventions: domain errors use `LogWarning`, unexpected failures use `LogError`, cancellation propagates, and `throw;` preserves handling by `GlobalExceptionHandler`.
- Keep one class per file. Add file-level purpose comments and method-level comments covering summary, inputs, and outputs. Keep implementation human-readable and avoid duplicated SQL projections, filter construction, grouping, status logic, or test fixture code.

## Development OpenAPI Contract

Development Swagger must remain operational and document all four GET operations with:
- Exact path and query parameter names, locations, GUID/date representations, and optional/required status.
- A `200` `application/json` response whose schema is an **array** of the existing `BookingResponse`, including nested `BookingSlotResponse` items.
- `400` and `404` `application/problem+json` responses using the standard ProblemDetails schema.
- No pagination envelope and no cancellation response behavior implied for these reads.

Existing POST, GET-by-ID, room, and user OpenAPI contracts must remain intact.

## Test Harness and Fixture Rules

Use the existing nonparallel `PostgresCollection`, `BookingApiFixture`, `BookingApiFactory`, real Testcontainers PostgreSQL or supported connection-string override, and shared `FakeTimeProvider`.

For RIVA-5 HTTP scenarios:
- Keep `BookingApiFactory.FakeTime` fixed at `BookingApiFactory.InitialUtc` for the entire scenario. Do **not** call `SetUtcNow`, rewind it, advance it, or restore it afterward.
- Do not create a second `BookingApiFactory` to obtain another clock.
- Seed past, exact-boundary, in-progress, mid-span, upcoming, and cancelled rows with parameterized direct SQL relative to `InitialUtc`. POST cannot be the setup mechanism for starts at/before the fixed now.
- Focused pure mapping tests may supply explicit `nowUtc` values without mutating the shared HTTP factory.
- Isolate shared-database scenarios using owned rooms/users/bookings, unique dates/windows, scoped SQL assertions, and reliable cleanup. Do not assume global booking tables are empty or that an unfiltered all-rooms response contains only one test's rows.

Cancellation fixtures must be domain-valid:
- A cancelled parent has a non-null parent cancellation timestamp and **all** child slots cancelled; never seed a cancelled parent with active children merely to make a query test pass.
- An active parent may have individually cancelled slots while retaining at least one non-cancelled slot. For active-view exclusion, cancel a future/unstarted slot. For past-view exclusion, use a slot that was cancelled before its start and has since become past relative to the fixed read clock, while other parent slots remain active.
- Preserve the defensive parent-and-child SQL cancellation predicates even though fixtures obey these domain invariants.

## Required Automated Coverage

1. **All-rooms active schedule:** Seed active bookings in multiple rooms and users. `GET /v1/bookings?date=` returns the matching parents in one call with exact fields, display names, day-specific slots, and ascending parent/child ordering. Adding `roomId` narrows results to that room. Omitting `date` includes upcoming and in-progress owned fixtures while excluding elapsed and cancelled fixtures.
2. **Room schedule and multi-day start/middle/end queries:** For Dec 16 10:00Z through Dec 18 14:00Z, each of `2026-12-16`, `2026-12-17`, and `2026-12-18` returns the same parent with its original full parent span and exactly that day's matching slot. Other days do not match.
3. **Exclusive midnight:** Dec 16 23:00Z through Dec 17 00:00Z appears for Dec 16 and not Dec 17.
4. **Exact active/past boundary:** Around the fixed `InitialUtc`, SQL-seed a slot ending exactly at now and another that has started but ends later. The first is absent from every active view and present in `/past`; the second remains active with child status `InProgress`. Include an upcoming slot to prove it remains active.
5. **Mid-span Q23 partitioning:** Recreate the Monday-through-Thursday geometry relative to the fixed clock using SQL. The elapsed day appears under `/past` with status `Past`, while the current and future days appear under active endpoints. Assert the same parent ID, original parent span/status, disjoint slot IDs, and no elapsed slot in the active response.
6. **User isolation:** The user route returns only that active user's active/upcoming bookings across multiple rooms, excludes other users and all elapsed slots, and returns ascending results. `/past?userId=` returns only that user's past slots across rooms in descending order.
7. **Past filter combinations:** Exercise no filters, `roomId` only, `userId` only, `date` only, and `roomId + userId + date` together. Verify AND semantics, exact matching slot subsets, descending parents and children, and valid no-match `200 []` behavior.
8. **Cancellation exclusion:** Verify fully cancelled parent/children are absent from all four list views but retained in PostgreSQL. Verify an active parent's cancelled future child is omitted without dropping its remaining active children, and a domain-valid cancelled-now-past child is omitted from `/past`. Verify unfiltered GET-by-ID still exposes the persisted cancelled parent/children and all slots.
9. **Original span and independent statuses:** Assert exact parent and child JSON property sets, room/user names and IDs, `createdAtUtc`, original parent range, slot IDs/dates/ranges, and independently computed statuses. Include a past-view mid-span parent whose parent status remains `InProgress`.
10. **Ordering and ties:** Use multiple parents with different original starts and at least two with identical original starts. Assert active ascending and past descending parent ordering, deterministic booking-ID tie-breaking, active ascending children, past descending children, and unchanged GET-by-ID ascending children.
11. **Validation matrix:** On every applicable route, independently exercise impossible date, malformed date, non-`YYYY-MM-DD` date, `date=`, malformed GUID, empty GUID query value, all-zero GUID, unknown valid room, unknown valid user, and inactive user. Assert exact 400/404 status and RFC 7807 content. Include unknown references under combined past filters where the result would otherwise be empty.
12. **Reference-before-empty behavior:** A known empty room/user returns `200 []`; an unknown reference returns `404`, proving reference checks are not skipped when SQL has no matches.
13. **OpenAPI:** Assert all four paths, their path/query parameters, array success schemas, nested locked response schemas, and 400/404 ProblemDetails response contracts while retaining existing discovery tests.
14. **Regression and clock discipline:** Retain all RIVA-4 creation/conflict/GET-by-ID coverage and earlier suites. Source inspection and test review must confirm one injected-now value per list request and no shared-factory clock mutation or second factory in RIVA-5 tests.

## Completion Criteria

- All four routes exhibit the specified behavior against real PostgreSQL, including exact `>`/`<=` boundaries, UTC date filtering, defensive cancellation exclusion, reference validation, ordering, and `200 []` semantics.
- `GET /v1/bookings/{id}` remains unfiltered and all existing API contracts remain compatible.
- Development Swagger exposes the complete new read contracts.
- `dotnet build RivaBooking.sln` succeeds.
- `dotnet test RivaBooking.sln --nologo` passes with substantive new coverage, zero failures, and no skipped or weakened pre-existing tests.
- The final diff follows Target Workspace instructions for SOLID, DRY, explicit parameterized SQL, helper/fixture reuse, one-class-per-file organization, comments, logging, and readability.
