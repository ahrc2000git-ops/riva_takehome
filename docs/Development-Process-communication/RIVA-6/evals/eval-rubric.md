# Eval Rubric

## RIVA-6 Independent Evaluation — Atomic Two-Tier Soft Cancellation

### Evaluation Standard

Evaluate the finished work independently through raw HTTP requests, direct PostgreSQL inspection, controlled fake-clock scenarios, targeted concurrent requests, source/SQL review, OpenAPI inspection, and clean build/test execution. Do not infer correctness from route presence, green submitted tests, method names, or plausible-looking SQL alone.

Approval requires at least **90/100** and satisfaction of every critical gate. Critical failures cannot be offset by other points. No schema redesign, authentication mechanism, DTO change, or full RIVA-7 race suite is required; none may substitute for missing cancellation behavior.

## Critical Gates

1. The .NET 10 solution builds and the complete existing-plus-new suite passes against real PostgreSQL without disabled, skipped, or weakened earlier behavior.
2. Both DELETE routes enforce their own strict `startUtc > nowUtc` cutoff and return the contracted 204/400/404/409 behavior, with malformed/all-zero input handled before lookup and cancelled-state 409 taking precedence over cutoff 400.
3. Full cancellation atomically cancels the active parent and all still-active children with one timestamp while preserving earlier child cancellation timestamps and every audit row.
4. Slot cancellation resolves by both parent and slot IDs, atomically rolls up the final non-cancelled child, and leaves the parent active while at least one non-cancelled child remains.
5. Both operations lock the parent row inside their transaction and use guarded updates. Concurrent cancellation of different final slots cannot leave an active parent with zero non-cancelled children, and duplicate cancellation does not surface as 500 or overwrite timestamps.
6. Cancelled windows are immediately rebookable, cancelled rows remain auditable, existing unfiltered GET-by-ID remains intact, and real DELETE-driven partial cancellation produces the required RIVA-5 read exclusion and Q23 active-to-past transition.
7. Each operation uses one injected `TimeProvider` value for cutoff checks and writes; no database or system wall clock is used.
8. The implementation passes the complete repository-convention and full-git-diff audit, including DRY/helper reuse and absence of unrelated scope expansion.

## Scored Criteria — 100 Points

### 1. HTTP Contracts, Validation, Errors, and Cutoff Precedence — 20 Points

- **4 points:** Independently call both routes and confirm successful operations return 204 with no body only after commit. Full cancellation requires no caller identity, and slot cancellation has the exact nested route.
- **5 points:** Malformed and all-zero GUIDs return RFC 7807 400 in every route position. Unknown parents/slots return 404; a valid slot beneath the wrong existing parent also returns 404 rather than cancelling or leaking state. Invalid slot syntax remains 400 even when the parent is unknown.
- **5 points:** Parent start before or exactly at now returns 400; slot start before or exactly at now returns 400. Slot cutoff uses the child start rather than the parent's start, so an unstarted day within an in-progress parent remains cancellable. A cancelled-and-started target returns 409.
- **3 points:** Repeated parent and slot cancellation return 409 without modifying original timestamps. No expected 400/404/409 case becomes 500 or causes a partial write.
- **3 points:** Error responses have `application/problem+json`, useful detail, correct status/title, and request-path instance. Cancellation 409 payloads contain no booker identity. The established `conflicts: []` extension is acceptable and must not be treated as an occupied-window requirement.

### 2. Full-Booking Atomicity and Historical Fidelity — 15 Points

- **5 points:** Direct SQL confirms a successful full cancellation sets the parent and every previously active child to the same operation timestamp. Single-day and multi-day shapes both behave all-or-nothing.
- **4 points:** An upcoming parent with an already-cancelled child can be fully cancelled; the previously cancelled child's older timestamp remains unchanged while remaining active children receive the new timestamp.
- **3 points:** Rejected full cancellation of in-progress, exact-start, past, unknown, or already-cancelled parents leaves every parent/child timestamp unchanged. No started multi-day booking is silently converted into partial cancellation.
- **3 points:** No rows are physically deleted or identifying/original-span fields rewritten. Unfiltered GET-by-ID still exposes the cancelled parent and all children with established lifecycle mapping and ordering.

### 3. Single-Slot Behavior, In-Progress Geometry, and Parent Rollup — 20 Points

- **6 points:** Independently reproduce Monday 13:00Z–Thursday 23:00Z at Tuesday 10:00Z. Parent DELETE and Monday/Tuesday slot DELETE return 400; Wednesday slot DELETE returns 204. Monday, Tuesday, and Thursday remain non-cancelled and the parent remains active.
- **4 points:** Exact-start verification uses a fresh active Wednesday slot at Wednesday 00:00:00Z and returns 400. Repeating the earlier successfully cancelled Wednesday slot instead returns 409, proving the evaluation did not confuse these distinct cases.
- **6 points:** Cancelling one of two upcoming slots leaves parent cancellation `NULL`; cancelling the final slot sets it non-null in the same committed operation. Cancelling a one-day booking's sole slot also cancels its parent. A later full-parent request returns 409 without overwriting the rollup timestamp.
- **4 points:** Rollup counts all non-cancelled children without a temporal end predicate. Wrong-parent and rejected-cutoff requests do not alter sibling or parent state, and partial cancellation never rewrites original parent start/end.

### 4. Immediate Rebooking, Read Exclusion, and Q23 Transition — 15 Points

- **5 points:** Execute two complete HTTP cancel/rebook generations over the same room/window followed by a final active booking. Direct PostgreSQL inspection shows multiple retained cancelled generations and one active generation, with the existing GiST constraint permitting the cycle.
- **4 points:** After Wednesday cancellation, the same Wednesday window can immediately be booked with 201. Wednesday active reads omit the original cancelled parent/slot while showing the replacement, and direct SQL confirms unaffected days remain occupied.
- **4 points:** After actually cancelling Wednesday and Thursday of a Monday–Thursday parent on Tuesday and advancing past Tuesday midnight, the parent disappears from all-rooms, room-scoped, and user-scoped active views and appears in `/past` with only elapsed non-cancelled children. The parent itself remains non-cancelled in SQL.
- **2 points:** Cancelled children do not leak into active or past list views, while GET-by-ID retains them. These outcomes arise through the existing RIVA-5 contract rather than a redesigned DTO or incompatible read behavior.

### 5. Transactional Serialization, Race Safety, and Clock Correctness — 15 Points

- **4 points:** Source and behavior prove validation, parent/child updates, remaining-child count, and rollup occur in one connection/transaction with rollback on every failure. A 204 cannot be observed before commit.
- **5 points:** SQL inspection confirms `FOR UPDATE` parent locking before state checks in both operations. Concurrent requests for two different final active slots are serialized to a final state with both children and the parent cancelled, zero 500s, and no active zero-child parent.
- **3 points:** Parent and slot updates include `cancelled_at_utc IS NULL` guards and inspect affected-row counts. Concurrent or sequential duplicate cancellation yields 409 rather than 500 and never refreshes the original timestamp.
- **3 points:** One service-captured fake now is used for the cutoff and all writes in an operation. No `now()`, `CURRENT_TIMESTAMP`, system UTC call, or mid-operation clock recapture exists.

### 6. Architecture, DRY, Fixture Discipline, and Build Health — 15 Points

- **3 points:** Controllers only bind, delegate, log, and return results; services validate IDs/capture time/orchestrate; repositories own explicit parameterized SQL and locked persisted-state rules. Existing scoped DI, data source, exceptions, and transaction patterns are reused.
- **4 points:** **Evaluator must audit the complete git diff against all applicable Target Workspace instructions (`AGENTS.md` and `CLAUDE.md` if present).** Specifically verify DRY compliance, reuse of existing helpers and shared fixtures, one-class-per-file and file/method comment conventions, thin controllers, parameterized snake_case SQL, scoped DI, documented warning/error logging and `throw;`, readability, and absence of duplicated cancellation helpers or weakened assertions. Review tests and pre-existing files as well as new endpoint code.
- **3 points:** From a clean workspace, build and run the entire suite against real PostgreSQL with substantive discovery, zero failures, no skipped or weakened regression checks, and direct database assertions rather than status-only verification.
- **2 points:** Time-advancing scenarios use an unshared factory bound to the same PostgreSQL fixture; the shared fake clock is never advanced or rewound. Historical/cancelled fixtures are domain-valid, owned, scoped, and reliably cleaned up.
- **2 points:** Development OpenAPI remains available and includes both DELETE paths with normal 204/400/404/409 annotations. No unnecessary OpenAPI test suite is added.
- **1 point:** The diff contains no schema/DDL change, authentication or ownership parameter, DTO redesign, physical deletion, frontend work, unrelated list-read rewrite, or broad RIVA-7 scope expansion.

## Independent Holdout Verification Guidance

Begin with a clean build and full real-PostgreSQL test run, then create uniquely owned rooms/users/bookings through parameterized SQL and upcoming booking flows through POST. Keep fixed scenarios on the shared clock and use a separate API factory for Tuesday-to-Wednesday clock movement.

Issue raw DELETE requests for every success and failure class. Inspect status, media type, raw ProblemDetails, and response body absence on 204. Include malformed/all-zero GUIDs in both nested positions, unknown entities, wrong-parent slot use, repeated cancellation, parent starts before/equal to now, slot starts before/equal to now, and targets that are both cancelled and started. Query the exact owned rows after every rejection to prove no timestamps changed.

For full cancellation, include a partially cancelled upcoming parent so timestamp preservation is observable. For slot cancellation, reproduce the in-progress Monday–Thursday geometry, immediately rebook Wednesday, and distinguish the original cancelled slot from the replacement in schedule reads. At Wednesday midnight, probe the original slot for 409 and a fresh active slot for exact-start 400.

Verify two-day and sole-slot rollup directly in SQL. Then cancel trailing days, advance time, and compare all three active views with `/past`, including the returned child IDs and parent cancellation state. Repeat full cancel/rebook cycles and count retained cancelled generations independently of API filtering.

Review the actual transaction SQL before running race probes. Confirm parent `FOR UPDATE`, both-ID slot resolution, non-temporal active-child counting, guarded updates, affected-row handling, and rollback paths. Launch concurrent cancellation of different final slots and inspect for the zero-orphan invariant; a duplicate race may additionally be used to verify one clean success and one 409 without timestamp rewriting.

Finally inspect Development OpenAPI and the entire git diff. Check helper/fixture reuse, comments, logging, class organization, scope boundaries, and all earlier behavior rather than relying solely on the submitted cancellation tests.
