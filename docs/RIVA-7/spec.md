# Spec

## RIVA-7 — Concurrency, Race-Condition, and Load Integration Suite (Races 1–12)

### Goal

Add a dedicated xUnit suite at `riva_test/BookingServiceTest/ConcurrencyTests.cs` that proves the existing booking system remains correct when competing requests pass concurrently through the full ASP.NET Core pipeline to real PostgreSQL. The suite must cover **all 12 races in `docs/Task-Breakdown.md`**, as explicitly expanded by the user beyond the original six ClickUp scenarios.

The suite must demonstrate that:

- The partial GiST exclusion constraint on active `booking_slots` prevents double booking without serializing unrelated rooms.
- Multi-day creation is atomic under contention and cannot leave partial slots or orphaned parents.
- Adjacent half-open ranges and different-room bookings remain valid under concurrency.
- Duplicate and cross-tier cancellations serialize cleanly, return deterministic status counts, retain audit rows, and never overwrite earlier cancellation timestamps.
- Bursts of 100 requests, staggered multi-day contention, cancel/rebook waves, and cancellation/read storms produce no `500` responses, deadlocks, connection-pool starvation, or torn reads.

Correctness must come from PostgreSQL and transactional application behavior, not from request ordering, application-global locks, test retries, reduced load, or timing sleeps.

### Scope

In scope:

- `ConcurrencyTests.cs` and focused reusable test helpers/fixture extensions needed by the 12 scenarios.
- Full-pipeline HTTP requests using the existing `WebApplicationFactory` TestServer and real Testcontainers PostgreSQL, or the existing `TEST_DB_CONNECTION_STRING` override.
- Exact HTTP status/media-type/privacy assertions and direct parameterized PostgreSQL assertions scoped to test-owned rooms, bookings, slots, or unique windows.
- Repeated-run verification of all 12 scenarios and the complete pre-existing solution suite.
- Minimal production concurrency or connection-lifetime/pool hardening **only when the new scenarios expose a real defect**, including connection-pool starvation or PostgreSQL `53300` connection-limit failures under Races 7–12.

Out of scope:

- New endpoints, DTO changes, schema/constraint redesign, authentication, ownership checks, frontend work, or changes to domain lifecycle semantics.
- Replacing the GiST constraint with application-only locking, a singleton `SemaphoreSlim`, request queues, or global transaction serialization.
- Weakening, skipping, batching, retrying, or reducing the required request counts to make a race pass.
- A new Swagger/OpenAPI test suite. Existing Development Swagger behavior and its smoke test remain unchanged.
- Broad refactors unrelated to a defect demonstrated by these scenarios.

### Existing Integration Points and Invariants

Reuse the existing implementation and harness:

- `PostgresCollection` keeps different integration classes nonparallel; concurrency must occur **inside** each scenario.
- `BookingApiFixture`, `BookingApiFactory`, and `PostgresFixture` provide the real API host, shared `NpgsqlDataSource`, and fake UTC clock.
- `ListReadTestScope` supplies owned rooms/users, transactional direct-SQL booking fixtures, audit readers, and cleanup.
- `ApiResponseAssertions`, `SeedTestData`, and `TestTimestamps` remain the shared contract/data/time helpers.
- `BookingRepository.CreateBookingAsync` already inserts a parent and ascending daily slots in one transaction and translates SQLSTATE `23P01` after rollback.
- Both cancellation repository flows already lock the parent with `FOR UPDATE`; preserve that serialization and guarded `cancelled_at_utc IS NULL` writes.

For this suite, an **active** row means `cancelled_at_utc IS NULL`; a **total** row count includes cancelled audit rows. A multi-day winner is complete only when its persisted parent and every child match the winning `201` response and expected UTC daily splitting. A losing creation is atomic only when it contributes neither a parent nor any child rows.

## Common Test Harness Requirements

### Barrier-Synchronized Full-Pipeline Requests

Implement one reusable asynchronous launch helper for competing operations:

1. Create each operation's request message/content and client independently before release; never reuse a consumed `StringContent` or `HttpRequestMessage`.
2. Have every operation signal readiness and asynchronously await a common `TaskCompletionSource` gate created with `TaskCreationOptions.RunContinuationsAsynchronously`.
3. Release the gate only after **all** operations in that race are ready, then collect them with `Task.WhenAll`.
4. Preserve the association between each request's room/user/time/factory and its returned response so either competitor may win without hardcoding a winner.
5. Dispose responses, request content, clients, and scenario-local factories reliably.

Do not use `Task.Delay`, arbitrary sleeps, sequential batches, polling until a preferred result appears, or test-level retries as synchronization. Barrier launch cannot guarantee a particular transaction interleaving; assertions must therefore validate every permitted outcome and exact final state rather than assuming scheduling.

The existing in-memory `WebApplicationFactory` pipeline is the required HTTP boundary. Direct SQL is for fixture setup and verification, not as a substitute for the raced API operation.

### Clock and Isolation Rules

- Fixed-time creation scenarios may use the shared factory at `BookingApiFactory.InitialUtc`; never advance or rewind the shared fake clock.
- Timestamp-sensitive cancellation scenarios must use unshared `BookingApiFactory` instances bound to the same `PostgresFixture`, following `BookingApiFactoryTests.cs`. Disposing such a factory must not dispose the shared data source.
- Use unique owned rooms for Races 1–7 and 9–12 unless a race explicitly requires seeded rooms.
- Race 8 must use all five seeded superhero rooms from `SeedTestData.RoomsById`. Use a unique future window, establish a scoped baseline, track all created booking IDs, and clean up only the scenario's rows afterward.
- Never assume globally empty tables. SQL assertions must use owned room IDs, known parent/child IDs, or the scenario's unique room/window baseline.

## Common HTTP Assertions

For every race:

- Assert the complete allowed status distribution, not merely the presence of one success or one conflict.
- Assert zero `500 Internal Server Error` responses and no unobserved/faulted request tasks. Unexpected `400`, `404`, timeouts, deadlocks, or pool failures are also failures where the race permits only `201`/`204`/`409`.
- Every `201` must have the existing `application/json` `BookingResponse`, correct room/user/original span, non-empty unique booking/slot IDs, relative `Location`, and complete ascending daily slot geometry.
- Every `204` must have no response body.
- Every `409` must be RFC 7807 `application/problem+json`, with title `Conflict`, status `409`, meaningful detail, and the request-path `instance`.
- POST occupancy conflicts must contain a `conflicts` array whose entries have exactly `startUtc` and `endUtc`. Races 1, 2, 7, and 8 require a non-empty array citing an occupied window overlapping the rejected request and corresponding to the committed winner. Races 9 and 11 may legitimately return an empty array if the transient blocker subsequently rolled back or was cancelled; any supplied windows must still be timestamp-only and valid.
- Cancellation conflicts may use the established empty `conflicts` array; occupied windows are not required for duplicate cancellation.
- Inspect raw `409` bodies for privacy. They must contain neither `bookedByUserId` nor `bookedByUserName`, and none of the participating or pre-existing bookers' IDs or names. For multi-user load races, check the complete participant identity set, not only the eventual winner.

## Common Direct-PostgreSQL Assertions

Use explicit parameterized Dapper/Npgsql SQL and verify after every race:

- Exact total and active parent/child counts, derived from the actual permitted winners.
- Parent and child IDs and complete geometry match each `201` winner.
- No losing parent, partial child set, or unexpected row remains in the scoped fixture.
- No active parent has zero active children.
- No two active slots in the same room overlap using half-open semantics: `a.slot_start_utc < b.slot_end_utc AND a.slot_end_utc > b.slot_start_utc`.
- Cancellation races retain every original parent/child row and all immutable identity, ownership, creation, and range fields.

For Races 2 and 9, derive expected counts and slot geometry from the actual `201` responses. Do not assume that a particular request wins or that Race 9 has a predetermined number of winners.

## Rigorous Cancellation-Timestamp Proof

Comparing two timestamps captured after requests that all used the same fixed fake time is **not sufficient** to prove that a losing racer did not overwrite the winner.

- For Races 5, 6, and 10, run competing cancellation callers through scenario-local factories with distinct fixed UTC values, all still before the relevant booking/slot start. Associate each response with its caller's time and assert that persisted timestamps match the actual successful operation(s), not the losing operation.
- Race 12 must use either distinguishable per-caller operation timestamps or a test-owned PostgreSQL audit mechanism that records timestamp updates. The final parent/children must match the sole `204` caller's timestamp, or the audit history must prove exactly one cancellation-timestamp write per affected row.
- After Races 5, 6, and 12, issue an additional duplicate cancellation at a later scenario-local fake time. It must return `409`, and every previously captured parent/child cancellation timestamp must remain exactly unchanged.
- Races 6 and 10 additionally require an older, pre-cancelled child timestamp sentinel that must survive untouched.

No test may claim timestamp immutability solely from equal values produced under one fixed clock.

## Required Scenarios

### Race 1 — Same-Room Overlapping Single-Day POSTs

Arrange two overlapping upcoming single-day requests for one owned room and different users, then release both POST `/v1/bookings` operations together.

Assert:

- Exactly one `201` and one `409`; no other status.
- The `409` is non-empty, RFC 7807, and privacy-safe against both users.
- Exactly one total/active parent and one total/active slot exist in the owned room.
- The persisted parent/slot are precisely the `201` winner; the loser left no rows.

### Race 2 — Multi-Day Creation Races and Rollback

Implement both variants, preferably as two theory cases:

1. A three-day booking races a 15-minute booking on day 2.
2. A multi-day booking races another overlapping multi-day booking.

Either request may win. Assert exactly one `201` and one non-empty privacy-safe `409`. Scoped total and active counts must equal only the winner's one parent and complete expected daily slot set. There must be zero loser rows, zero partial slots, zero orphaned parents, and zero active overlaps.

### Race 3 — Different Rooms, Identical Window

Release identical-window POSTs for two different owned rooms simultaneously.

Assert both return `201`. Direct SQL must show exactly two total/active parents and two total/active slots, one of each per room, with the requested identical range. This proves room-scoped isolation; do not introduce global serialization to make the scenario pass.

### Race 4 — Same Room, Adjacent Half-Open Windows

Release same-room POSTs for `10:00–11:00Z` and `11:00–12:00Z` simultaneously.

Assert both return `201`. Direct SQL must show two parents and two active slots with exactly those contiguous ranges. Their shared endpoint is not an overlap, and no additional or truncated slot rows are permitted.

### Race 5 — Duplicate Full-Booking Cancellations

Create one upcoming single-day booking. Release two DELETE `/v1/bookings/{id}` requests with distinguishable scenario-local operation times.

Assert:

- Exactly one `204` and one RFC 7807/privacy-safe `409`; zero `500`s.
- The original parent and child remain persisted, both are cancelled, and neither is active.
- Both cancellation timestamps equal the actual `204` caller's time and not the losing caller's distinct time.
- A later-time duplicate returns `409` without changing either timestamp.

### Race 6 — Duplicate Last-Active-Slot Cancellations

Directly seed an upcoming multi-day booking with an older cancelled first child at `T_old`, exactly one active last child, and an active parent. Race two DELETE `/v1/bookings/{bookingId}/slots/{slotId}` requests for that same last child using distinguishable operation times.

Assert:

- Exactly one `204` and one privacy-safe `409`; zero `500`s.
- The target child and parent are cancelled with the actual winner's time.
- The older child's timestamp remains exactly `T_old`.
- Zero active children and zero active parents remain for the fixture; all original rows are retained.
- A later duplicate returns `409` without modifying parent or child timestamps.

### Race 7 — 100-Request Single-Room Load Burst

Release exactly 100 POSTs against one owned room, using a mix of identical and staggered single-day windows across different seeded users. Every pair of windows must overlap so only one winner is valid.

Assert:

- Exactly one `201`, 99 `409`s, and zero `500`s or other statuses.
- Every `409` has a non-empty occupied-window conflict and is privacy-safe against all participant identities.
- Exactly one total/active parent and one total/active slot exist, matching the winner.
- No pool-starvation timeout, PostgreSQL `53300`, deadlock, or orphaned/partial row occurs.

### Race 8 — 100-Request Five-Room Contention Burst

Release exactly 100 POSTs for the same future window across all five seeded superhero rooms, exactly 20 per room, varying seeded users.

Assert:

- Exactly five `201`s, exactly one per room, 95 `409`s, and zero `500`s or other statuses.
- Every `409` is non-empty, RFC 7807, and privacy-safe.
- Scoped database inspection shows exactly five total/active parents and five total/active slots, one of each per seeded room for the scenario window, matching the five responses.
- No room acquires multiple active bookings and no unrelated room is globally serialized by new application code.
- All scenario-created rows on seeded rooms are removed during cleanup without deleting seeded reference data.

### Race 9 — Staggered Multi-Day Chain Burst

Release 25 multi-day requests on one owned room using a deterministic rotation of the documented shapes: `Day 1→3`, `Day 2→4`, `Day 1→4`, `Day 2→2`, and `Day 3→5`. Use valid future 15-minute-aligned ranges and different seeded users.

Assert:

- Every response is either `201` or RFC 7807/privacy-safe `409`; at least one `201`; zero `500`s, exposed SQLSTATE `40P01`, deadlocks, or pool timeouts.
- The number of total/active parents equals the number of `201` responses.
- The total/active child count equals the sum of the complete expected daily geometry of those winners.
- Every winner's persisted children exactly match its response; no loser or partial child set remains.
- Direct SQL finds zero active same-room overlaps and zero active zero-child parents.

Do not assert a fixed winner count: valid non-overlapping subsets may win.

### Race 10 — Full-Booking DELETE Versus Single-Slot DELETE

Directly seed an upcoming three-day booking whose day-1 child was cancelled earlier at `T_old`, while day 2 and day 3 remain active and the parent remains active. Race full-parent DELETE against day-2 slot DELETE using distinct scenario-local operation times.

Only these outcomes are valid:

- Full DELETE `204` and slot DELETE `409`; or
- Both DELETEs `204`.

Assert zero `500`s and no other combination. In the final state:

- Parent and all three children remain persisted and are all cancelled; zero active rows remain.
- Day 1 remains exactly `T_old`.
- If only the full DELETE succeeded, day 2, day 3, and the parent use the full operation's time.
- If both succeeded, day 2 uses the slot operation's time, while day 3 and the parent use the full operation's time.
- No active parent with zero active children exists.

### Race 11 — Full Cancellation Racing 20 Rebooking POSTs

Create an upcoming booking occupying `10:00–11:00Z`. Release its full DELETE and exactly 20 competing POSTs for that same room/window through one barrier.

Assert:

- DELETE returns `204`.
- At most one POST returns `201`; all other POSTs return privacy-safe RFC 7807 `409`; zero `500`s or other statuses.
- The original parent and slot remain as cancelled audit rows with the cancellation operation's timestamp.
- If no POST won, there is zero active occupancy and exactly the original parent/slot in scope. If one won, there is exactly one additional active parent and one active slot matching its `201`, with no other new rows.
- There is never more than one active booking for the window and no partial creation remains.

### Race 12 — 25 Duplicate Cancellations With Concurrent Reads

Create an upcoming three-day booking. Simultaneously release:

- Exactly 25 duplicate full DELETE `/v1/bookings/{id}` requests; and
- At least 30 GET `/v1/bookings?date=...&roomId=...` reads distributed across all three UTC dates.

Assert:

- Among DELETEs, exactly one `204`, 24 RFC 7807/privacy-safe `409`s, and zero other statuses.
- Every GET returns `200` with the existing JSON array contract and zero `500`s.
- Each GET is a consistent pre- or post-cancellation snapshot for its requested day: either the owned booking is absent, or it appears once with its complete expected active slot for that date. No partial/cancelled child mixture, duplicate parent, or torn multi-day state is allowed. Different GETs may legitimately observe different sides of the atomic commit.
- The final parent and all three children are retained and cancelled, with zero active rows and no active zero-child parent.
- Distinguishable caller times or a test-owned audit mechanism proves the cancellation timestamp belongs to the sole successful DELETE and was not overwritten by losers.
- A later-time duplicate DELETE returns `409` and leaves every captured cancellation timestamp unchanged. Subsequent schedule GETs omit the cancelled booking.

## Permitted Production Hardening

First run the required scenarios against the existing production code. If no defect is exposed, leave production code unchanged.

If a race exposes a genuine defect, make the smallest focused fix that preserves the established design:

- Keep creation parent/slot writes in one transaction and slots in ascending `slot_start_utc`/`slot_end_utc` order.
- Keep cancellation parent locking, guarded updates, affected-row handling, rollback, and last-slot rollup atomic.
- If conflict reporting currently holds its failed transaction connection while opening a second connection, release/close the first resource before the conflict read or otherwise bound the operation to one connection at a time.
- Address pool sizing/PostgreSQL `max_connections` only with a justified, bounded configuration change when resource lifetime correction alone is insufficient.
- Do not mask defects with longer client timeouts, test retries, transparent deadlock retry loops, lower request counts, or global locks.
- Any `40P01`, `53300`, pool timeout, or `500` surfaced by the final implementation remains a test failure.

Production changes must retain existing service/controller/repository separation, injected `TimeProvider`, explicit parameterized SQL, RFC 7807 translation, logging/rethrow conventions, and API/schema contracts.

## Engineering and DRY Requirements

- Keep `ConcurrencyTests` in its required single file and one class per file. Any new helper class must have its own file.
- Reuse the existing PostgreSQL collection, scope, response assertions, seed data, and timestamp helpers.
- Extract duplicated private POST/created-response/conflict helpers from existing endpoint test classes into focused shared helpers where reuse is beneficial; do not create a third divergent copy inside `ConcurrencyTests`.
- Add file-purpose comments and method summary/input/output comments consistent with Target Workspace instructions.
- Keep request/response/audit assertion code human-readable, and centralize repeated scoped row-count, active-overlap, orphan, and privacy checks.
- Preserve all existing tests and behavior. Do not add per-ticket Swagger schema tests.

## Verification and Completion Criteria

1. `dotnet build RivaBooking.sln --nologo` succeeds.
2. `dotnet test RivaBooking.sln --nologo --verbosity minimal` passes against real PostgreSQL with zero failures and zero skipped or weakened tests.
3. The discovered concurrency suite contains all 12 scenarios, including both Race 2 variants and the exact required load counts.
4. Run the concurrency suite at least three consecutive times, for example with `dotnet test RivaBooking.sln --nologo --filter FullyQualifiedName~BookingServiceTest.ConcurrencyTests`; every run must pass without retries or intermittent failures.
5. Every scenario includes direct PostgreSQL final-state assertions, not status-only checks.
6. No shared clock mutation, globally scoped database assumptions, unscoped cleanup, test timing sleeps, hidden request retries, or reduced load remain.
7. The complete diff complies with all Target Workspace instructions, including DRY/helper reuse, one class per file, comments, thin production layers, explicit SQL, and readability.
