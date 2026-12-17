# Spec

## RIVA-6 — Two-Tier Soft Cancellation for Bookings and BookingSlots

### Goal

Implement soft cancellation for an entire upcoming `Booking` and for an individual unstarted `BookingSlot`, using the existing .NET 10, ASP.NET Core, Dapper, PostgreSQL, RFC 7807, Swagger, and real-database test infrastructure. Cancellation must retain audit rows, immediately release cancelled occupancy through the existing partial GiST constraint, atomically cancel a parent when its last non-cancelled slot is cancelled, and preserve all RIVA-1 through RIVA-5 behavior.

The Q2, Q14, Q15, Q16, Q23, and Q25 decisions and ADR-0001 through ADR-0004 govern this ticket. In particular, full cancellation is strictly all-or-nothing, slot cancellation uses the slot's own start cutoff, and no caller identity or ownership check is introduced.

### Scope

In scope:
- `DELETE /v1/bookings/{id}` for full parent-and-remaining-child soft cancellation.
- `DELETE /v1/bookings/{bookingId}/slots/{slotId}` for single-day soft cancellation and last-slot parent rollup.
- Strict start-time cutoffs, required status/error precedence, atomic transactions, parent-row locking, guarded updates, and concurrency-safe zero-orphan behavior.
- HTTP integration coverage, direct PostgreSQL state/audit assertions, immediate rebooking, cancelled-slot read exclusion, and the DELETE-driven Q23 active-to-past transition.
- Normal Development OpenAPI response annotations for both DELETE operations.

Out of scope:
- Schema/DDL changes, DTO shape changes, physical deletion, authentication, ownership parameters, frontend work, and new booking-read behavior.
- Changes to RIVA-5 list-query semantics. Existing list SQL already supplies the required cancellation exclusion and slot-level active/past partitioning.
- The broader six-scenario RIVA-7 concurrency suite. RIVA-6 must nevertheless implement the required serialization/guards and verify the distinct-final-slot zero-orphan race.
- New per-ticket Swagger/OpenAPI schema test suites. Retain the existing Swagger smoke coverage only.
- A new standalone SQL script is not required; reuse `SqlTests/05_cancel_rebook.sql`. If one is added, update `SqlScriptTests.ExpectedScripts` in the same change.

### Existing Integration Points and Invariants

Extend the existing classes rather than creating a parallel cancellation stack:
- `Controllers/BookingsController.cs`
- `Services/IBookingService.cs` and `Services/BookingService.cs`
- `Repositories/IBookingRepository.cs` and `Repositories/BookingRepository.cs`

The schema already contains nullable `bookings.cancelled_at_utc` and `booking_slots.cancelled_at_utc`; no migration is needed. The GiST exclusion constraint applies only where `booking_slots.cancelled_at_utc IS NULL`, so committing cancellation makes the window rebookable while preserving the row.

For this ticket, an **active row** means `cancelled_at_utc IS NULL`. Slot rollup counts must not add a `slot_end_utc > nowUtc` predicate: elapsed but non-cancelled historical slots still prevent an active parent from having zero non-cancelled children and are required for Q23 past reads.

## HTTP Contract

| Operation | Success | Validation and domain failures |
|---|---|---|
| `DELETE /v1/bookings/{id}` | `204 No Content` with no response body | `400` malformed/all-zero ID, started or past booking; `404` unknown booking; `409` already-cancelled booking |
| `DELETE /v1/bookings/{bookingId}/slots/{slotId}` | `204 No Content` with no response body | `400` malformed/all-zero ID, started or past slot; `404` unknown booking, unknown slot, or slot/parent mismatch; `409` already-cancelled slot |

Both operations:
- Return success only after the database transaction has committed.
- Require no request body, caller `userId`, authorization header, ownership check, or spoofable identity parameter.
- Use the existing RFC 7807 pipeline for every listed failure: `application/problem+json`, meaningful `detail`, correct `title`/`status`, and request-path `instance`. No listed failure may become a `500`.
- Use existing `BookingValidationException`, `EntityNotFoundException`, and `BookingConflictException` semantics. A cancellation-state `BookingConflictException` may therefore emit the existing `conflicts: []` extension; no error-pipeline redesign is required.
- Keep every `409` body free of booker identity, including `bookedByUserId`, `bookedByUserName`, user IDs, and user names.

### Input Validation and Error Precedence

1. Validate route syntax before any database lookup. Typed `Guid` route binding may handle malformed values through the established `[ApiController]` 400 behavior; service methods must reject `Guid.Empty`. For slot cancellation, validate both IDs before lookup, so an invalid slot ID remains 400 even if the parent ID is unknown.
2. Resolve the required persisted entity/entities. Unknown parent, unknown slot, and a valid slot beneath the wrong existing parent are uniformly 404.
3. Check the target's cancelled state before its start cutoff. Thus a target that is both cancelled and started returns 409, not 400.
4. Check the strict start cutoff only if the target is not cancelled.
5. Perform guarded writes and commit.

Every rejected operation must leave all parent and child timestamps unchanged. Repeating cancellation must not overwrite the original cancellation timestamp.

### Clock Discipline

The service must capture exactly one `nowUtc = TimeProvider.GetUtcNow()` per cancellation operation and pass that value to the repository. Use the same value for:
- The relevant strict start comparison.
- The parent `cancelled_at_utc` write, when applicable.
- Every child `cancelled_at_utc` write in that operation.

Do not use PostgreSQL `now()`/`CURRENT_TIMESTAMP`, `DateTimeOffset.UtcNow`, `DateTime.UtcNow`, or recapture the injected clock partway through an operation.

## Full Booking Cancellation

`DELETE /v1/bookings/{id}` is allowed only when the persisted parent satisfies:

```sql
booking_start_utc > @NowUtc
```

The comparison uses the original parent start, not the earliest remaining child or parent end. `booking_start_utc == nowUtc` and every earlier start return 400. Once a booking has started, this endpoint must not partially cancel its remaining days; callers must use the slot endpoint for individual unstarted days.

### Required Transaction

In one PostgreSQL connection and transaction:

1. Select the parent by `booking_id` using `FOR UPDATE`. If absent, throw the domain not-found error.
2. After acquiring the lock, inspect the locked row:
   - Non-null `cancelled_at_utc` → 409.
   - Otherwise `booking_start_utc <= @NowUtc` → 400.
3. Update the parent with a guarded statement equivalent to:

   ```sql
   UPDATE bookings
   SET cancelled_at_utc = @NowUtc
   WHERE booking_id = @BookingId
     AND cancelled_at_utc IS NULL;
   ```

   Require exactly one affected row. A lost duplicate-cancellation race indicated by zero affected rows must translate to 409, never an unhandled 500.
4. Update only still-active children:

   ```sql
   UPDATE booking_slots
   SET cancelled_at_utc = @NowUtc
   WHERE booking_id = @BookingId
     AND cancelled_at_utc IS NULL;
   ```

5. Commit before returning 204.

All previously active children must receive the same timestamp as the parent. A child cancelled earlier through the slot endpoint keeps its original timestamp and audit history. Parent start/end, creation time, room/user ownership, and all row identities remain unchanged. Any exception must roll back the transaction; follow the existing `RollbackAsync(CancellationToken.None)` and `throw;` patterns.

## Single-Day Slot Cancellation

`DELETE /v1/bookings/{bookingId}/slots/{slotId}` is allowed only when the target persisted slot satisfies:

```sql
slot_start_utc > @NowUtc
```

Use the slot's own start, not the parent's start. This permits cancelling Wednesday of an already-in-progress Monday–Thursday booking while rejecting Monday, Tuesday, and a Wednesday slot at exactly Wednesday 00:00:00Z.

### Required Transaction and Rollup

In one PostgreSQL connection and transaction:

1. Select and lock the parent with `SELECT ... FROM bookings WHERE booking_id = @BookingId FOR UPDATE`. Unknown parent → 404.
2. Resolve the target using **both** identifiers:

   ```sql
   WHERE booking_slot_id = @SlotId
     AND booking_id = @BookingId
   ```

   No matching row → 404, including a valid slot ID supplied beneath a different parent.
3. Inspect the target after locking the parent:
   - Non-null slot `cancelled_at_utc` → 409.
   - Otherwise `slot_start_utc <= @NowUtc` → 400.
4. Soft-cancel using a guarded update equivalent to:

   ```sql
   UPDATE booking_slots
   SET cancelled_at_utc = @NowUtc
   WHERE booking_slot_id = @SlotId
     AND booking_id = @BookingId
     AND cancelled_at_utc IS NULL;
   ```

   Require exactly one affected row; zero rows from a lost duplicate race → 409.
5. In the same transaction, count remaining children with only:

   ```sql
   WHERE booking_id = @BookingId
     AND cancelled_at_utc IS NULL
   ```

6. If the count is zero, set the parent's `cancelled_at_utc = @NowUtc` with a `cancelled_at_utc IS NULL` guard. If one or more non-cancelled children remain, leave an active parent's cancellation timestamp `NULL`.
7. Commit before returning 204.

The parent lock must be acquired before state validation for both cancellation operations. It serializes full cancellation, duplicate slot cancellation, and cancellation of different final slots for the same parent. This prevents two transactions from each observing another active child and both committing with an active parent and zero active children. Guarded update row counts remain mandatory as a defensive duplicate-race fallback.

## Audit, Rebooking, and Existing Read Behavior

- Never delete a parent or slot row. Cancellation only sets timestamps.
- Existing unfiltered `GET /v1/bookings/{id}` must continue returning the persisted parent and **all** children, including cancelled rows, with existing cancellation lifecycle mapping and ascending slot order.
- Existing RIVA-5 list reads must remain unchanged in contract and implementation unless a cancellation-specific defect is discovered:
  - Cancelled parents and cancelled children are excluded.
  - Active views select non-cancelled `slot_end_utc > nowUtc` children.
  - `/v1/bookings/past` selects non-cancelled `slot_end_utc <= nowUtc` children.
  - Partial cancellation preserves original parent start/end and independently derived statuses.
- A successfully cancelled window is rebookable immediately after the 204 commit. Repeated cancelled rows may coexist with the latest active row; no unique/exclusion constraint changes are permitted.
- When trailing days are cancelled and all remaining non-cancelled slots later end, the original parent disappears from all three active views and appears in `/past` with only its elapsed non-cancelled children. Its parent `cancelled_at_utc` remains `NULL` while those historical children remain non-cancelled.

## Implementation and Architecture Requirements

Add focused operations with contracts equivalent to:

```csharp
Task CancelBookingAsync(Guid bookingId, CancellationToken cancellationToken = default);
Task CancelBookingSlotAsync(Guid bookingId, Guid slotId, CancellationToken cancellationToken = default);
```

Repository operations must additionally accept the service-captured `DateTimeOffset nowUtc`. Public service methods return no DTO; controllers return `NoContent()`.

- Keep controllers thin: bind route values, delegate, log contextually, and return 204. Add `[HttpDelete]` and response annotations for 204 plus RFC 7807 400/404/409.
- Services own identifier validation, one-clock capture, orchestration, and contextual logging. Repositories own explicit parameterized `snake_case` SQL and state-dependent validation that must occur under the transaction lock.
- Controllers and services must follow established `try/catch` conventions: expected domain errors use `LogWarning`, unexpected failures use `LogError`, operation cancellation propagates, and `throw;` preserves global handling.
- Reuse existing scoped DI registrations, singleton `NpgsqlDataSource`, singleton `TimeProvider`, Dapper `CommandDefinition`, transaction/rollback style, domain exceptions, and response helpers.
- Keep SQL explicit and parameterized. Share small locking/guard/error helpers where that reduces duplication; do not duplicate broad booking projections or create divergent cancellation semantics.
- Keep one class per file, file-level purpose comments, method-level summary/input/output comments, and human-readable control flow.
- Preserve Development Swagger at `/swagger` and `/swagger/v1/swagger.json`; document the new operations through normal annotations without adding an OpenAPI test suite.

## Test Harness and Fixture Rules

- Reuse the nonparallel `PostgresCollection`, `BookingApiFixture`, `BookingApiFactory`, real Testcontainers/override PostgreSQL, `ListReadTestScope`, scoped SQL assertions, and reliable cleanup.
- Fixed-clock scenarios may use the shared factory and must not mutate its clock.
- Any scenario that advances time must use an unshared `BookingApiFactory` bound to the same `PostgresFixture`, following `BookingApiFactoryTests.cs`; dispose it without disposing the shared data source. Never rewind or restore the shared clock.
- Use `ListReadTestScope.SeedBookingAsync` for started, exact-start, cancelled, and in-progress rows that POST cannot create. Preserve the fixture invariant that an active parent has at least one non-cancelled child and a cancelled parent has no active children.
- Use POST for genuine upcoming create/cancel/rebook flows. Assert database state by owned booking/slot IDs rather than assuming global tables are empty.
- Reuse `GetPersistedSlotsAsync`, `GetParentCancellationAsync`, `ApiResponseAssertions`, and existing test data/helpers; add only focused reusable helpers when necessary.

## Required Automated Coverage

1. **Successful full cancellation and audit:** Cancel upcoming single-day and multi-day parents. Verify 204, non-null parent timestamp equal to the fake now, every previously active child cancelled with that same value, original parent fields unchanged, and all rows retained. Include an upcoming parent with one previously cancelled child and prove that child's older timestamp is not overwritten.
2. **Repeated cancel/rebook cycles:** Through HTTP perform Book → full Cancel 204 → Rebook the same room/window 201 → Cancel the new booking 204 → Rebook 201. Direct PostgreSQL assertions must show two retained cancelled parent/child generations and one final active generation.
3. **GUID and lookup matrix:** For both routes cover malformed and all-zero IDs (both positions on the slot route), unknown parent, unknown slot beneath an existing parent, and a valid slot beneath the wrong existing parent. Assert exact 400/404 RFC 7807 responses and unchanged database state.
4. **Already-cancelled conflicts and precedence:** Re-cancel a parent and a slot and assert 409, privacy-safe ProblemDetails, acceptable empty `conflicts`, and unchanged original timestamps. Repeat the already-cancelled Wednesday request at/after its start and confirm 409 still wins over the cutoff.
5. **Parent start cutoffs:** Direct-SQL seed single-day bookings with `booking_start_utc < nowUtc` and `booking_start_utc == nowUtc`, including started/in-progress and fully past geometry. Full DELETE returns 400 and writes no cancellation timestamps.
6. **Explicit in-progress multi-day scenario:** Seed Monday 13:00Z through Thursday 23:00Z with an unshared fake clock at Tuesday 10:00Z. Parent DELETE → 400; Monday and Tuesday slot DELETE → 400. Wednesday slot DELETE → 204; Monday, Tuesday, and Thursday remain non-cancelled, parent `cancelled_at_utc` remains `NULL`, and Wednesday's row remains persisted as cancelled.
7. **Immediate Wednesday release and read exclusion:** Rebook the released Wednesday window → 201. In Wednesday active schedule queries, assert the original parent/slot is absent while the replacement booking is present; do not mistake the replacement's presence for failure to hide the cancelled original. Verify unaffected children directly in PostgreSQL and verify unfiltered GET-by-ID still exposes the cancelled original slot.
8. **Fresh exact-start slot fixture:** After advancing to exactly Wednesday 00:00:00Z, use a **fresh, still-active** Wednesday booking/slot for the `slot_start_utc == nowUtc` assertion → 400 with no mutation. The original Wednesday slot from coverage item 6 is already cancelled and must instead return 409 on repeat; it must not be reused to claim exact-start 400 coverage.
9. **Last-slot parent rollup:** For an upcoming two-day Wednesday–Thursday booking at Tuesday 10:00Z, cancel Wednesday → 204 and verify parent remains `NULL`; cancel Thursday → 204 and verify parent becomes non-null. A subsequent full parent DELETE → 409 without changing the rollup timestamp. Separately cancel the sole slot of an upcoming one-day booking and verify its parent is also cancelled.
10. **DELETE-driven Q23 transition:** On Tuesday, cancel Wednesday and Thursday of a Monday–Thursday booking, then advance an unshared clock past Tuesday midnight. Verify the original booking is absent from `/v1/bookings`, `/v1/rooms/{id}/bookings`, and `/v1/users/{userId}/bookings`; it appears in `/v1/bookings/past` with Monday/Tuesday non-cancelled children only and no cancelled trailing children. Verify the parent remains non-cancelled in PostgreSQL.
11. **Concurrency-safe zero-orphan behavior:** Launch concurrent DELETE requests for two different final active slots of one upcoming two-slot parent. Both may succeed after serialization, and the final committed state must have both slots cancelled and the parent cancelled, with zero 500 responses and no active parent owning zero non-cancelled children. Source/SQL review must confirm the parent `FOR UPDATE` lock and guarded updates rather than relying only on the race outcome.
12. **Regression and failure atomicity:** On every 400/404/409 path, verify no partial timestamp updates. Retain all earlier creation, conflict, list-read, GET-by-ID, SQL constraint, room/user, CORS, and Swagger checks without skipped or weakened tests.

## Completion Criteria

- Both DELETE routes implement the exact status, cutoff, precedence, soft-audit, and no-auth contracts.
- Every cancellation is one atomic transaction with parent-row locking, guarded writes, rollback on failure, and one injected timestamp.
- Slot cancellation atomically rolls up the last non-cancelled child and concurrent final-slot cancellation cannot orphan an active parent.
- Cancelled occupancy is immediately rebookable, historical rows remain available through GET-by-ID/PostgreSQL, and existing RIVA-5 list behavior produces the required partial-cancellation and Q23 results without contract changes.
- Development Swagger documents the new operations through standard response annotations.
- `dotnet build RivaBooking.sln` succeeds and `dotnet test RivaBooking.sln --nologo` passes against real PostgreSQL with substantive new coverage, zero failures, and no skipped or weakened pre-existing tests.
- The complete diff follows Target Workspace instructions for thin controllers, SOLID/DRY design, explicit parameterized SQL, helper/fixture reuse, one-class-per-file organization, comments, logging, and readability.
