# Eval Rubric

## RIVA-5 Independent Evaluation — Slot-Partitioned Booking Read Views

### Evaluation Standard

Evaluate the finished work independently through raw HTTP requests, direct PostgreSQL inspection, OpenAPI inspection, source review, and clean build/test execution. Do not infer correctness from route names, green submitted tests, DTO types, or plausible-looking SQL alone.

Approval requires at least **90/100** and satisfaction of every critical gate. Critical failures cannot be offset by other points. RIVA-6 cancellation endpoints, schema changes, pagination, and RIVA-7 concurrency work are not required and must not substitute for missing read behavior.

## Critical Gates

1. The .NET 10 solution builds and the full existing-plus-new suite passes against real PostgreSQL without disabling, skipping, or weakening earlier behavior.
2. All four routes genuinely return parent-grouped matching slots using non-cancelled slot-level active/past partitioning, including exact `slot_end_utc > nowUtc` and `slot_end_utc <= nowUtc` boundaries.
3. A mid-span booking can appear in active and past views with disjoint slot subsets, original parent span, independently computed statuses, and correct active/past ordering.
4. Strict empty/malformed/all-zero GUID and strict `YYYY-MM-DD` validation returns 400; unknown rooms and unknown/inactive users return 404 before an empty success, including combined past filters.
5. Successful responses preserve the locked DTO contract, valid no-match requests return `200 []`, and existing GET-by-ID remains unfiltered with all slots and ascending children.
6. All list SQL defensively excludes both cancelled parents and cancelled slots, uses one injected `nowUtc` for selection and mapping, and never uses database/system wall-clock time.
7. RIVA-5 integration verification keeps the shared factory clock fixed at `InitialUtc`, creates no second API factory, and uses domain-valid direct-SQL historical/cancellation fixtures.
8. The implementation has a shared joined projection/grouping path without per-parent N+1 reads and passes the full repository-convention/diff audit.

## Scored Criteria — 100 Points

### 1. Endpoint Coverage, Filters, and Empty Results — 20 points

- **5 points:** Independently call all four routes and confirm the all-rooms schedule, room-scoped schedule, user-scoped active view, and past view each return `200` unpaginated arrays of parent responses rather than slots alone or a page envelope.
- **5 points:** The all-rooms route combines optional `date` and `roomId` correctly; the room route honors optional `date`; the user route crosses rooms but isolates the requested user; the past route supports no filters, each filter alone, and all three together with AND semantics.
- **4 points:** Date selection uses `booking_slots.slot_date_utc`. Start, middle, and end day queries for one multi-day parent each return only that day's child, and a booking ending exactly at midnight does not bleed into the next UTC date.
- **3 points:** Existing rooms/active users with no matches return `200 []`; parents without a qualifying child are omitted, each qualifying parent appears once, and each child array contains only request-matching slots.
- **3 points:** Omitting active-view dates returns all qualifying upcoming/in-progress slots rather than only one day, while the user view still excludes all elapsed slots.

### 2. Temporal Partitioning, Cancellation, and Clock Correctness — 20 points

- **6 points:** At one fixed instant, independently verify a child ending exactly at now is excluded from active views and included in `/past`; a started child ending later remains active and `InProgress`; a future child remains active and `Upcoming`.
- **5 points:** A mid-span multi-day parent returns its completed day in `/past` and current/future days in active views. Compare child IDs to prove disjoint subsets and confirm trailing cancelled days do not distort active/past classification.
- **4 points:** Fully cancelled parent/children and partially cancelled children never leak into any list view while remaining persisted for audit. Fixtures are domain-valid: cancelled parents have all children cancelled; active parents retain active children and only individually cancelled slots.
- **3 points:** Source and behavior confirm every list query includes both `b.cancelled_at_utc IS NULL` and `s.cancelled_at_utc IS NULL`, with the appropriate active or past child predicate applied before grouping.
- **2 points:** One `TimeProvider.GetUtcNow()` value is passed to both SQL and mapping. There is no PostgreSQL `now()`/`CURRENT_TIMESTAMP`, system UTC call, or per-row clock recapture that could diverge at exact boundaries.

### 3. Response Fidelity, Lifecycle, Ordering, and GET-by-ID Preservation — 15 points

- **4 points:** Raw JSON contains exactly the locked parent and child properties, correct booker/room IDs and display names, `createdAtUtc`, trailing-`Z` timestamps, ISO slot dates, string statuses, and actual persisted slot IDs/ranges.
- **4 points:** Filtered responses retain original parent start/end and independently derive parent and child lifecycle states. A mid-span `/past` result may correctly show an `InProgress` parent containing only a `Past` child; the parent span/status is not rewritten from the filtered subset.
- **4 points:** Active parents are ordered by original parent `startUtc` ascending with deterministic booking-ID ties; active children are ascending. Past parents are ordered by original parent start descending with deterministic ties; past children are descending. Matching child order, not merely parent order, is verified.
- **3 points:** Existing GET-by-ID still returns cancelled and non-cancelled states and every child without active/past/date filtering, retains ascending child order, and preserves its prior 400/404 behavior.

### 4. Validation, References, and ProblemDetails — 15 points

- **4 points:** On every applicable route, impossible dates, malformed dates, non-exact formats, timestamps, and explicitly empty `date=` produce 400. Omitted date remains distinct and valid. Validation is invariant and does not depend on permissive nullable `DateOnly` binding.
- **4 points:** Malformed GUIDs, all-zero GUIDs, and explicit empty `roomId=`/`userId=` values produce 400 on every applicable path/query position; nullable GUID binding does not silently convert empty input into an omitted filter.
- **4 points:** Unknown valid room IDs and unknown or inactive valid user IDs produce 404 on every applicable route. Combined past filters validate all references before retrieval, so an unknown reference cannot be hidden by another no-match filter.
- **3 points:** Errors are RFC 7807 `application/problem+json` with useful detail and request-path instance, with no listed case surfacing as 500 or an empty non-ProblemDetails response.

### 5. Architecture, DRY, and Full Repository-Convention Audit — 15 points

- **3 points:** Controllers only bind, delegate, log, and form results; services own validation/reference orchestration; repositories own explicit parameterized SQL. Interface lifetimes and existing room/active-user helpers are reused correctly.
- **4 points:** All four reads share a qualified joined parent/child projection and grouping/mapping approach. SQL filters before grouping and one list operation avoids N+1 child queries. No ambiguous joined `booking_id`, `room_id`, or `cancelled_at_utc` references remain.
- **2 points:** Lifecycle mapping is reused with direction-aware child ordering without changing DTO shapes or regressing GET-by-ID. Controller/service logging, cancellation propagation, and `throw;` behavior follow established conventions.
- **2 points:** Production code is readable, one class per file, explicitly documented at file and method level, and avoids duplicated filter parsing, projections, grouping, status logic, or SQLSTATE/error handling.
- **4 points:** **Evaluator must audit the complete git diff against all applicable Target Workspace instructions (`AGENTS.md` and `CLAUDE.md` if present).** Specifically verify DRY compliance, reuse of existing helpers and shared test fixtures, one-class-per-file and comment conventions, thin controllers, scoped DI, parameterized snake_case SQL, and documented logging/error patterns. Identify unrelated edits, duplicated helpers, weakened assertions, or convention violations rather than reviewing only newly added endpoint files.

### 6. OpenAPI, Build Health, and Substantive Verification — 15 points

- **4 points:** From a clean workspace, build and run the entire suite against real PostgreSQL with substantive test discovery, zero failures, and no skipped or weakened pre-existing checks.
- **4 points:** Submitted verification exercises the real HTTP pipeline and direct database state, covers all filter combinations, exact boundaries, multi-day/midnight behavior, user isolation, cancellation, ordering ties, validation, and empty results without relying on globally empty tables.
- **3 points:** RIVA-5 HTTP scenarios leave shared `BookingApiFactory.FakeTime` fixed at `InitialUtc`: no advancing, rewinding, `SetUtcNow` restoration pattern, or second factory. Historical/boundary/in-progress/cancelled setup is parameterized SQL relative to that fixed instant and uses domain-valid cancellation states with reliable ownership/cleanup.
- **2 points:** Development OpenAPI exposes all four paths and parameters, array-of-BookingResponse 200 schemas with nested slots, and 400/404 ProblemDetails contracts while preserving existing route documentation.
- **2 points:** Independent reproduction confirms behavior beyond the submitted assertions, and the diff contains no cancellation endpoints, schema/DTO redesign, pagination, authentication, frontend work, or unrelated scope expansion.

## Independent Holdout Verification Guidance

Start with a clean build and full test run. Use the existing shared real-PostgreSQL host at its fixed initial instant and insert uniquely owned rooms/users/parents/slots through parameterized SQL. Do not move the shared fake clock. Choose timestamps before, exactly at, and after that instant so historical and in-progress states are genuine persisted data rather than artifacts of clock manipulation.

Issue raw HTTP requests for every route and capture status, content type, and raw JSON. Compare exact property sets and child IDs against direct SQL. Query start/middle/end days, midnight non-bleed, same-instant end boundaries, and a mid-span parent in both active and past views. Verify original parent values and statuses independently of child filtering.

For cancellation, use only valid states: full parent cancellation includes every child; partial cancellation leaves the parent active with other active children. Inspect SQL directly for both defensive cancellation predicates because valid fixtures alone cannot prove the parent predicate exists. Confirm cancelled rows remain in PostgreSQL and are still visible through unfiltered GET-by-ID.

Probe omitted filters separately from explicitly empty values. Include `date=`, impossible and alternate-format dates, malformed/all-zero route and query GUIDs, unknown rooms, unknown users, inactive users, and combined past filters designed to yield no rows. Check that known-but-empty references produce `200 []` while unknown references still produce 404.

Inspect response ordering using parents with distinct and tied original starts and multi-slot past/active parents. Review repository call structure for one joined list query plus permitted reference lookups, one captured injected-now value, and no N+1 pattern. Finally inspect the entire git diff, including tests and pre-existing files, for fixture/helper reuse, convention compliance, weakened regression checks, and unrelated changes.
