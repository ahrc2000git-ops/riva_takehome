# Product & Engineering Improvements Log

> **Purpose:** Living record of architectural and reliability improvements already built into the Riva Meeting Room Booking backend (with exact verification tests) and planned future enhancements to scale performance, maintainability, and operability.

---

## Part 1 — Current Improvements Implemented

### 1. Database-Enforced Overlap Prevention via PostgreSQL Partial GiST Exclusion (Instead of Single-Threaded App Locking)

- **Problem Avoided:** Protecting room bookings with an application-level single-threaded lock (such as a singleton `SemaphoreSlim(1, 1)`, global mutex, or in-process queue) creates a global bottleneck that serializes unrelated rooms, degrades throughput under burst traffic, and breaks completely as soon as the API runs across multiple pods/instances.
- **What We Built ([ADR-0002](../adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md)):**
  - Enabled PostgreSQL `btree_gist` and placed a **partial GiST exclusion constraint** directly on `booking_slots` only (never duplicated on parent `bookings`):
    ```sql
    EXCLUDE USING gist (
        room_id WITH =,
        tstzrange(slot_start_utc, slot_end_utc, '[)') WITH &&
    ) WHERE (cancelled_at_utc IS NULL)
    ```
  - **Why it outperforms single-threaded app locking:**
    1. **Multi-pod & multi-client safe:** Mutual exclusion is guaranteed inside PostgreSQL regardless of how many API instances or clients write concurrently.
    2. **Room-scoped concurrency:** Unrelated rooms commit in parallel with zero global lock contention.
    3. **Native half-open `[)` semantics:** Adjacent bookings (`10:00–11:00Z` and `11:00–12:00Z`) are natively allowed without off-by-one workarounds.
    4. **Audit-preserving rebooking:** The `WHERE (cancelled_at_utc IS NULL)` partial predicate immediately frees cancelled slots for unlimited cancel-and-rebook cycles while preserving full cancellation history.
    5. **Privacy-safe conflict reporting:** On SQLSTATE `23P01`, the transaction rolls back atomically (0 partial rows) and queries overlapping active slots to return RFC 7807 `409 Conflict` with timestamp-only windows (`[{ startUtc, endUtc }]`) and zero user identity.
- **Additional Concurrency Hardenings Uncovered Under Load (`[RIVA-7]`):**
  - **Per-Room Creation Lock Against Multi-Day GiST Deadlocks:** Under staggered 25-request multi-day bursts (`Race 9`), concurrent multi-row GiST inserts into the same room produced **8 real PostgreSQL `40P01` deadlocks** even with chronological slot insertion. Adding a room-scoped `SELECT room_id FROM rooms WHERE room_id = @RoomId FOR UPDATE` at the start of `BookingRepository.CreateBookingAsync` establishes one deterministic lock order per room, eliminating `40P01` deadlocks completely while keeping unrelated rooms fully concurrent and GiST as the authoritative occupancy invariant.
  - **Single-Connection Post-Rollback Conflict Reads:** `BookingRepository.CreateBookingAsync` reuses its already-open, post-rollback `NpgsqlConnection` when calling `GetConflictingSlotsAsync`, preventing nested connection-pool checkout starvation under 100-request burst traffic.
- **Direct Database Constraint Validation:**
  - `SqlScriptTests.Every_expected_standalone_SQL_script_passes_against_real_PostgreSQL` executes 5 standalone PostgreSQL scripts against real Testcontainers PostgreSQL:
    - `01_gist_overlap_shapes.sql` (exact, partial start/end, contained, wrapping, and 1-minute overlaps → `23P01`)
    - `02_allowed_non_overlapping_slots.sql` (adjacent `[)` same-room and identical-window different-room writes succeed)
    - `03_check_constraints.sql` (zero-length and reversed ranges rejected with `23514`)
    - `04_foreign_keys.sql` (invalid `room_id` / `booked_by_user_id` rejected with `23503`)
    - `05_cancel_rebook.sql` (repeated Book → Cancel → Book cycles coexist cleanly via the partial GiST index)

---

### 2. Concurrency & Race-Condition Cases Addressed, Measured Outcomes, and Validating Tests

#### How Success Is Measured
Every concurrency test runs through the **full ASP.NET Core HTTP pipeline** (`WebApplicationFactory<Program>`) against **real PostgreSQL** (`Testcontainers.PostgreSql` / `TEST_DB_CONNECTION_STRING`):
- **True simultaneous contention:** Independent `HttpClient`s and request payloads wait on an all-ready `TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously)` launch barrier and fire together via `Task.WhenAll` (no sleeps, no retries, no reduced batch sizes).
- **Exact HTTP histograms & privacy checks:** Every test asserts exact status counts (`0 × 500`, `0` faulted tasks, `0` exposed `40P01`/`53300` failures), valid `201` slot geometry, empty `204` bodies, and RFC 7807 `409` bodies verified to contain zero participant GUIDs/names or `bookedByUserId`/`bookedByUserName`.
- **Direct PostgreSQL state verification:** Scoped parameterized SQL inspects exact **total** vs. **active** (`cancelled_at_utc IS NULL`) parent/child counts, exact winner slot geometry, zero orphaned parents (active parent with 0 active children), zero partial multi-day commits, and zero overlapping active same-room slots.
- **Falsifiable timestamp immutability:** Duplicate and cross-tier cancellation races assign **distinguishable per-caller scenario-local clocks** (plus older pre-cancelled sentinels and a later-time follow-up `DELETE → 409`) so any timestamp overwrite by a losing caller is immediately detected.
- **Repeatability:** Verified at **225/225** full-suite passes (`0` warnings, `0` errors) plus **3 consecutive runs** of `ConcurrencyTests` (**13/13** passing every run in ~2s with zero flakiness).

#### Concurrency Case Matrix

| # | Concurrency Case Addressed | How We Addressed It | Measured Success Criteria | Validating Test Case |
|---|---|---|---|---|
| **1** | **Same-room overlapping single-day `POST`s** | Partial GiST exclusion (`23P01`) + room-scoped `FOR UPDATE` + atomic transaction rollback + post-rollback conflict query | Exact `1 × 201`, `1 × 409` (non-empty occupied window, zero user identity), `0 × 500`; DB has exact `1` active/total parent and `1` active/total slot matching winner | `ConcurrencyTests.Race_1_same_room_overlapping_single_day_posts_have_exactly_one_atomic_winner` |
| **2a** | **Multi-day (3-day) vs. day-2 15-min `POST` overlap** | Single transaction for parent + ascending daily slots; full rollback on `23P01` so loser persists zero rows | Exact `1 × 201`, `1 × 409` (winner-correlated occupied window, privacy-safe); DB counts and slot geometry match whichever competitor won with `0` orphans/partial slots | `ConcurrencyTests.Race_2_multi_day_creation_races_are_atomic(multiDayAgainstMultiDay: false)` |
| **2b** | **Multi-day vs. overlapping multi-day `POST` overlap** | Room-scoped `FOR UPDATE` + ascending `slot_start_utc` insertion + atomic transaction rollback on `23P01` | Exact `1 × 201`, `1 × 409`, `0 × 500`/`40P01`; DB has exact `1` parent and winner's complete daily slot set with `0` loser residue | `ConcurrencyTests.Race_2_multi_day_creation_races_are_atomic(multiDayAgainstMultiDay: true)` |
| **3** | **Different rooms, simultaneous identical time window** | Room-scoped PostgreSQL locking & GiST predicate `(room_id WITH =, ...)` (no global application lock) | Exact `2 × 201`, `0 × 409`, `0 × 500`; DB has exact `2` active parents and `2` active slots (1 per room) with identical requested window | `ConcurrencyTests.Race_3_different_rooms_identical_window_both_commit` |
| **4** | **Same room, simultaneous adjacent half-open windows (`10:00–11:00Z` & `11:00–12:00Z`)** | Half-open `tstzrange(..., '[)')` GiST exclusion allows shared boundary endpoints cleanly | Exact `2 × 201`, `0 × 409`, `0 × 500`; DB has exact `2` active parents and `2` contiguous slots `[10:00,11:00)` and `[11:00,12:00)` | `ConcurrencyTests.Race_4_same_room_adjacent_half_open_windows_both_commit` |
| **5** | **Simultaneous duplicate full-booking `DELETE`s** | Parent-row `SELECT ... FOR UPDATE` serialization + guarded `WHERE cancelled_at_utc IS NULL` updates + affected-row `409` translation | Exact `1 × 204`, `1 × 409` (privacy-safe), `0 × 500`; audit rows retained; `cancelled_at_utc` matches sole `204` caller's distinct clock and stays unchanged after a later-time `DELETE → 409` | `ConcurrencyTests.Race_5_duplicate_full_cancellations_preserve_the_actual_winners_timestamp` |
| **6** | **Simultaneous duplicate last-active-slot `DELETE`s (parent auto-rollup)** | Parent-row `FOR UPDATE` lock + guarded slot update + non-temporal active-child count + atomic parent rollup when `0` active slots remain | Exact `1 × 204`, `1 × 409`, `0 × 500`; target slot and parent stamped with winner's distinct clock; older pre-cancelled child sentinel preserved untouched; `0` active parents/slots; later-time `DELETE → 409` leaves all timestamps unchanged | `ConcurrencyTests.Race_6_duplicate_last_active_slot_cancellations_rollup_once_and_preserve_old_timestamp` |
| **7** | **100-request single-room overlapping load burst** | Per-room `FOR UPDATE` + partial GiST exclusion + single-connection post-rollback conflict read (zero nested pool checkout) | Exact `1 × 201`, `99 × 409` (every `409` non-empty and privacy-safe against all seeded users), `0 × 500`, `0` pool timeouts/`53300`; DB has exact `1` active/total parent and `1` slot | `ConcurrencyTests.Race_7_one_hundred_request_single_room_burst_has_one_winner_and_99_conflicts` |
| **8** | **100-request five-room contention burst (20 overlapping `POST`s × 5 seeded rooms)** | Room-scoped locking (no global lock) + partial GiST + single-connection conflict reads | Exact `5 × 201` (1 per seeded room), `95 × 409` (non-empty, privacy-safe), `0 × 500`; DB has exact `5` parents and `5` active slots for the window; scoped cleanup restores baseline without harming seed data | `ConcurrencyTests.Race_8_one_hundred_request_five_room_burst_has_exactly_one_winner_per_room` |
| **9** | **Staggered multi-day chain burst (25 competing overlapping spans: `Day 1→3`, `2→4`, `1→4`, `2→2`, `3→5`)** | Room-scoped `FOR UPDATE` (fixed 8 observed `40P01` GiST deadlocks) + ascending slot inserts + atomic rollback | `>= 1 × 201`, remaining `409`, `0 × 500`, `0 × 40P01` deadlocks; DB parent/slot counts and geometry exactly match actual winners with `0` active overlaps and `0` orphans/partial commits | `ConcurrencyTests.Race_9_staggered_multi_day_chain_burst_commits_only_complete_nonoverlapping_winners` |
| **10** | **Cross-tier race: full-booking `DELETE` vs. single-slot `DELETE` on 3-day booking** | Both tiers lock the same parent row via `SELECT ... FOR UPDATE` and guard active updates with `WHERE cancelled_at_utc IS NULL` | Only `(204, 409)` or `(204, 204)` allowed (`0 × 500`); parent and all 3 slots end cancelled; day-1 older sentinel preserved; day-2/day-3/parent timestamps exactly reflect which operation(s) succeeded | `ConcurrencyTests.Race_10_full_delete_versus_single_slot_delete_has_only_two_valid_atomic_outcomes` |
| **11** | **Cancel-and-rebook wave (`DELETE` racing 20 overlapping `POST`s)** | Transactional parent/slot cancellation + PostgreSQL partial GiST index (`WHERE cancelled_at_utc IS NULL`) | `DELETE → 204`, `<= 1 × POST → 201`, all other `POST`s `409` (privacy-safe), `0 × 500`; original row retained as cancelled audit; at most `1` active replacement booking exists in DB | `ConcurrencyTests.Race_11_full_cancellation_racing_20_rebooking_posts_leaves_at_most_one_active_booking` |
| **12** | **Cancellation retry storm (25 duplicate `DELETE`s) + 30 concurrent schedule `GET` reads** | Parent `FOR UPDATE` serialization + PostgreSQL MVCC snapshot isolation for joined schedule reads | `DELETE`s: exact `1 × 204`, `24 × 409`; all `30` `GET`s return `200` with complete pre- or post-commit snapshot (zero torn multi-day state); sole winner's distinct timestamp preserved across later `DELETE → 409` | `ConcurrencyTests.Race_12_25_duplicate_cancellations_with_30_concurrent_reads_are_atomic_and_tear_free` |
| **13** | **Concurrent distinct final-slot `DELETE`s rolling up parent (`[RIVA-6]`)** | Parent `FOR UPDATE` serialization ensures the second slot cancellation observes `0` remaining active slots and rolls up parent atomically | Both distinct slot `DELETE`s return `204`, `0 × 500`, `0` active slots, and parent `bookings.cancelled_at_utc` is cleanly set with zero orphaned active parent | `BookingCancellationEndpointTests.Concurrent_distinct_final_slot_cancellations_commit_parent_rollup_without_zero_orphan_or_500` |

---

## Part 2 — Future Improvements

### 1. Read-Side Caching Layer for High-Volume Availability & Schedule Queries

#### Motivation & Performance Impact
Today, every customer checking room availability (`GET /v1/bookings?date=...`, `GET /v1/rooms/{id}/bookings?date=...`, `GET /v1/users/{userId}/bookings`, `GET /v1/bookings/past`) and every reference lookup (`GET /v1/rooms`, `GET /v1/users`, plus internal `RoomExistsAsync` / `GetActiveUserAsync` checks) hits PostgreSQL directly.

Introducing a read-side cache layer improves system performance across four dimensions:
- **Eliminates redundant reference queries:** Caching static/low-churn room and user metadata removes 1–2 PostgreSQL round-trips from nearly every booking read and write request.
- **Absorbs read spikes & prevents cache stampedes:** Using `.NET 10 HybridCache` provides built-in **single-flight request coalescing** — if 100 customers request Tuesday's room schedule simultaneously on a cold cache, only **1** PostgreSQL query executes instead of 100.
- **Protects write throughput under peak load:** Offloading read traffic frees PostgreSQL CPU, IOPS, and connection-pool slots for transactional `POST` / `DELETE` operations.
- **Cuts read latency:** Hot schedule lookups drop from multi-millisecond DB + join queries to sub-millisecond in-memory hits.

#### Golden Rule: Cache Reads Only, Never Writes
- `POST /v1/bookings` and `DELETE` endpoints must **always** execute directly against PostgreSQL. The cache must never act as a write-side availability gate.
- Even during a brief invalidation race where a customer reads a slightly stale schedule, submitting a conflicting `POST` still hits PostgreSQL's partial GiST exclusion constraint and safely returns a privacy-safe `409 Conflict` citing live occupied windows.

#### Caching Targets, Traffic/Volatility Profile & Strategy

| Target | Traffic / Volatility | Strategy |
|---|---|---|
| **Reference lookups** (`GET /v1/rooms`, `GET /v1/users`, `RoomExistsAsync`, `GetActiveUserAsync`) | Hit on almost **every** API request; effectively static (5 rooms, 15 seeded users) | Cache in-memory (`HybridCache` L1) with a long TTL (5–15 minutes). Immediately removes 1–2 DB queries per booking operation with near-zero staleness risk. |
| **Active schedules** (`GET /v1/bookings?date=...`, `GET /v1/rooms/{id}/bookings?date=...`, `GET /v1/users/{userId}/bookings`) | Highest customer read traffic; moderate volatility (changes only on booking create/cancel) | **Cache-aside + tag-based write invalidation + single-flight stampede protection** via `.NET 10 HybridCache`. Cache raw `BookingReadModel` rows (not mapped DTOs with `status`) and apply `slot_end_utc > nowUtc` + `BookingResponseMapper.Map(..., nowUtc)` in memory so `Upcoming → InProgress → Past` transitions stay exact on every `TimeProvider` tick. |
| **Completed past days** (`GET /v1/bookings/past?date=<before todayUtc>`) | Moderate/reporting traffic; **immutable** (past slots can never be created or cancelled) | Cache aggressively with a long TTL (e.g., 30–60 minutes) since completed historical days never mutate. |

#### Invalidation, Scaling & Complementary Read Optimizations
- **Write-through tag invalidation:** On successful commit of `CreateBookingAsync`, `CancelBookingAsync`, or `CancelBookingSlotAsync`, invalidate affected tags (`room:{roomId}`, `user:{userId}`, `date:{yyyy-MM-dd}` for each touched UTC day, and `schedule:all`).
- **Single-node to multi-pod scaling path:**
  - *Single instance:* `HybridCache` L1 in-memory cache (zero extra infrastructure, DI-ready).
  - *Multi-pod production:* Plug Redis in as L2 (`IDistributedCache` behind `HybridCache`) combined with Redis Pub/Sub (or PostgreSQL `LISTEN/NOTIFY` to avoid extra messaging infra) for cross-pod L1 invalidation, or Redis version-keyed entries (`room:{roomId}:ver`).
- **Complementary database & HTTP optimizations:**
  - Add a **partial composite index** on `booking_slots (slot_date_utc, room_id, slot_end_utc) WHERE cancelled_at_utc IS NULL` so cache-miss date queries run as tight index scans.
  - Add **HTTP `ETag` / `If-None-Match` (`304 Not Modified`)** headers on schedule endpoints to save JSON serialization and bandwidth for polling calendar clients.

---

### 2. Other Tracked Future Improvements
- **`[RIVA-9]` `Result<T>` Pattern for Expected Domain Outcomes:** Migrate expected `400`/`404`/`409` outcomes from control-flow exceptions to typed `Result<T>` values and eliminate duplicate warning logs across Service, Controller, and `GlobalExceptionHandler` (keeping exceptions strictly for unexpected `500` faults). See [Task-Breakdown.md](../Task-Breakdown.md).
- **Forward-Only SQL Migrations (`DbUp` / Flyway):** Evolve past idempotent startup `CREATE TABLE IF NOT EXISTS` for schema evolution in production environments.
- **Authentication & Cancellation Ownership:** Add JWT/SSO authentication and per-user/admin cancellation authorization once user management moves into scope.
- **Room-Level IANA Timezones & Observability:** Support room-local timezone display/splitting rules alongside OpenTelemetry metrics and distributed tracing.
