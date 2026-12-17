# Eval Rubric

## RIVA-7 Independent Evaluation — Twelve Concurrency and Load Races

### Evaluation Standard

Evaluate the finished work independently through raw full-pipeline HTTP behavior, real PostgreSQL inspection, source/SQL review, repeated execution, and a complete git-diff audit. Do not infer correctness from green submitted tests, test names, method presence, or the GiST constraint alone. Verify that assertions are strong enough to detect partial writes, identity leakage, timestamp overwrite, deadlocks, pool starvation, and torn reads.

Approval requires at least **90/100** and satisfaction of every critical gate. Critical failures cannot be offset by other points. All 12 races from `docs/Task-Breakdown.md` are required; implementing only the six original ClickUp races is incomplete.

## Critical Gates

1. The solution builds and the complete existing-plus-new suite passes against real PostgreSQL with no skipped, disabled, retried, or weakened checks. The concurrency suite passes at least three consecutive runs without flakiness.
2. All 12 scenarios execute competing requests through the full ASP.NET Core pipeline with a real all-ready barrier and exact required concurrency/load counts. No scenario substitutes direct repository calls, sequential execution, sleeps, or reduced batches.
3. Races 1–4 and 7–9 enforce exact permitted status distributions and database occupancy/atomicity invariants. No same-room active overlap, losing parent, partial slot set, or cross-room false conflict is observable.
4. Races 5, 6, 10, 11, and 12 produce only their contracted cancellation outcomes, preserve audit rows and earlier timestamps, and provide evidence stronger than same-fixed-clock equality that losing cancellation requests did not overwrite timestamps.
5. Races 7–12 complete with zero `500`s, deadlocks/SQLSTATE `40P01`, pool-starvation timeouts, and unhandled PostgreSQL `53300` failures. Race 12 reads are all `200` and internally consistent.
6. Direct PostgreSQL assertions are scoped to owned IDs/windows and validate exact final state independently of API filtering. Neither globally empty-table assumptions nor response-status-only verification is acceptable.
7. Any production modification is minimal, defect-driven, and preserves PostgreSQL-backed multi-client/multi-pod correctness. Global application locking, retry masking, schema redesign, DTO/auth changes, or load reduction is disqualifying.
8. The implementation passes the complete repository-convention and full-git-diff audit, including DRY/helper reuse and absence of unrelated scope expansion.

## Scored Criteria — 100 Points

### 1. Harness Authenticity, Synchronization, and Assertion Quality — 10 Points

- **3 points:** `ConcurrencyTests.cs` uses the shared nonparallel PostgreSQL collection, real Testcontainers/override database, existing API factory/scope/seed/assertion helpers, and reliable scoped cleanup. Races run concurrently inside the suite without enabling unsafe cross-class database parallelism.
- **3 points:** A reusable all-ready `TaskCompletionSource` gate with asynchronous continuations and `Task.WhenAll` releases every operation together. Independent request content/clients are prepared correctly, responses remain associated with their inputs, and either competitor may win where permitted.
- **2 points:** Common checks rigorously validate `201` geometry, empty `204`s, RFC 7807 `409`s, timestamp-only conflict windows, and raw-body privacy against every relevant user identity. No arbitrary sleep, polling, hidden retry, or winner hardcoding substitutes for concurrency correctness.
- **2 points:** Direct SQL uses parameters and owned room/booking/slot/window scopes. Active versus total counts are distinguished, expected multi-day counts derive from actual winners, and seeded-room Race 8 cleanup cannot damage reference data or unrelated bookings.

### 2. Fundamental Creation Races 1–4 — 20 Points

- **5 points — Race 1:** Two same-room overlapping single-day POSTs yield exactly one `201` and one non-empty privacy-safe `409`. SQL confirms exactly one total/active parent and slot belonging to the response winner and no loser residue.
- **5 points — Race 2:** Both multi-day-versus-15-minute and multi-day-versus-multi-day variants yield one `201` and one `409`. Final counts and complete child geometry follow either winner; no orphaned parent, partial slot, or active overlap exists.
- **5 points — Race 3:** Identical-window POSTs on two rooms both return `201`, with exactly one complete parent/slot per room. The implementation does not serialize unrelated rooms behind a new global lock.
- **5 points — Race 4:** Concurrent `10:00–11:00Z` and `11:00–12:00Z` requests both return `201`. SQL confirms two exact contiguous half-open ranges, two parents/two active slots, and no false overlap or truncation.

### 3. Duplicate Cancellation Races 5–6 — 14 Points

- **7 points — Race 5:** Duplicate full DELETEs return exactly one `204` and one privacy-safe RFC 7807 `409`, with zero `500`s. Parent and child audit rows remain, both are cancelled with the actual successful caller's distinguishable operation time, and a later duplicate cannot alter either timestamp.
- **7 points — Race 6:** Duplicate DELETEs for the sole remaining active child return exactly one `204` and one `409`. Parent rollup and target cancellation use the winner's time, an older child cancellation sentinel remains untouched, no active parent/child remains, and later retries do not refresh audit timestamps.
- Same-fixed-clock before/after comparisons alone earn no timestamp-immutability credit. Source review must also confirm parent `FOR UPDATE`, guarded updates, and correct row-count/domain-conflict behavior rather than relying solely on observed scheduling.

### 4. Load and Deadlock Races 7–9 — 21 Points

- **7 points — Race 7:** Exactly 100 genuinely simultaneous, pairwise-overlapping POSTs produce one `201`, 99 non-empty privacy-safe `409`s, and no other status. Exactly one active/total parent and slot remain. No timeout, `53300`, or pool-exhaustion failure is hidden by retries or client-timeout changes.
- **7 points — Race 8:** Exactly 100 simultaneous POSTs, 20 per each of five seeded rooms, produce five `201`s with one winner per room and 95 `409`s. SQL confirms exactly five parents/five active slots across the scenario window, matching responses; all `409`s are non-empty and privacy-safe.
- **7 points — Race 9:** At least 20 and no more than 30 documented staggered spans are released together; the implementation's chosen 25-request rotation is acceptable. Every request is `201` or `409`, at least one succeeds, no deadlock/`500` occurs, and exact winner-derived parent/child counts, complete geometry, zero active overlaps, and zero orphan/partial rows are independently verified. The evaluation must not demand a fixed winner count.

### 5. Cross-Tier, Rebooking, and Read-Storm Races 10–12 — 21 Points

- **7 points — Race 10:** On the required three-day partially cancelled fixture, full DELETE versus day-2 slot DELETE yields only `204`+`409` or `204`+`204`. Final parent/all children are cancelled, day 1's old timestamp survives, and day-2/day-3/parent timestamps correctly reflect which operations succeeded. No active zero-child parent or `500` is possible.
- **7 points — Race 11:** One full DELETE and 20 same-window POSTs are released together. DELETE is `204`, at most one POST is `201`, every other POST is a privacy-safe `409`, and no other status occurs. SQL retains the cancelled original and proves either zero new rows or exactly one complete active replacement parent/slot, never multiple active winners.
- **7 points — Race 12:** Exactly 25 duplicate full DELETEs yield one `204` and 24 `409`s while concurrent schedule GETs all return `200`. Each read is a valid pre- or post-commit snapshot with no partial/cancelled slot mixture; final parent/three children are cancelled and retained. Distinguishable caller times or update-audit evidence proves loser immutability, and a later duplicate leaves all timestamps unchanged.

### 6. Production Hardening, Architecture, Build Health, and Diff Audit — 14 Points

- **4 points:** Any production change is tied to an observed race defect and is narrowly scoped. Connection resources are not needlessly held while acquiring a second conflict-read connection; pool sizing is bounded and justified if changed. Existing GiST enforcement, ascending slot insertion, parent locking, atomic rollback/rollup, injected time, and API contracts remain intact.
- **3 points:** Clean build and full real-PostgreSQL test execution pass, followed by at least three consecutive concurrency-suite passes. Discovery substantively includes every race and both Race 2 variants. No old assertion is removed or weakened and no test-runner retry conceals flakiness.
- **5 points:** **Evaluator must audit the complete git diff against all applicable Target Workspace instructions (`AGENTS.md` and `CLAUDE.md` if present).** Specifically verify DRY compliance, reuse of existing helpers/fixtures rather than duplicated private POST/conflict/audit stacks, one-class-per-file organization, file/method comments, thin controllers and focused services/repositories if production changes exist, explicit parameterized snake_case SQL, scoped DI, documented warning/error logging with `throw;`, and human-readable implementation. Review test and production changes, cleanup, clock discipline, and unrelated-file modifications.
- **2 points:** No schema/DDL redesign, DTO/auth/frontend change, new Swagger suite, application-global lock, shared-clock mutation, unscoped destructive cleanup, or unrelated refactor appears. Existing Development Swagger and all prior endpoint behavior remain available.

## Independent Holdout Verification Guidance

Start with a clean build and complete test run, then inspect test discovery and execute the concurrency suite repeatedly. Review the barrier helper to ensure all operations are actually ready before release and that request counts cannot silently shrink through batching or setup failure. Inspect response assertions for exact histograms and raw-body identity checks across all participants.

For creation races, independently correlate every `201` response with direct SQL parents and children. In multi-day cases, calculate expected UTC daily ranges rather than trusting the response alone. Query for scoped active overlaps, active zero-child parents, and unexpected total rows so losing multi-day transactions cannot pass with partial commits. For Race 8, establish the exact per-room window baseline and confirm one winner in every seeded room.

For cancellation races, review locked transaction SQL before racing requests. Use separate scenario-local fake times or equivalent update-audit evidence to distinguish winner and loser writes; reject proofs based only on one fixed timestamp. Include an older cancelled child for Races 6 and 10, exercise a later duplicate after the race, and compare every parent/child audit field.

During Races 7–12, inspect logs and failures for SQLSTATE `40P01`, `53300`, connection acquisition timeouts, and hidden retries, not only returned HTTP statuses. Confirm Race 11 permits both the no-rebook and one-rebook outcomes while forbidding multiple winners. For Race 12, validate each GET payload independently as a complete pre- or post-cancellation snapshot rather than requiring all reads to agree with one another.

Finally inspect the full git diff and all modified production paths. Ensure any hardening addresses actual resource/transaction behavior rather than masking symptoms, and confirm all earlier build, API, SQL constraint, cancellation, read, CORS, and Swagger behavior remains intact.
