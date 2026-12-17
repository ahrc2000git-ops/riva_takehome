# Development Process Log — Pre-Build Grilling through `[RIVA-6]`

> **Repository:** `/Users/ali/code_assign/riva_takehome` (`https://github.com/ahrc2000git-ops/riva_takehome.git`, branch `main`)  
> **ClickUp List:** `1800810000001325` (`https://app.clickup.com/90141825417/v/l/li/1800810000001325?pr=1800810000000529`)  
> **Development Harness:** `/Users/ali/ali-Agents/Agent_learning/run_harness.py`  
> **Scope Covered:** Backend Architecture, Grilling, ADRs, and Tickets `[RIVA-1]` through `[RIVA-6]` (212 passing automated tests, 0 warnings, 0 errors).

---

## 1. End-to-End Engineering Workflow

Every backend ticket followed the same disciplined, verifiable delivery loop:

1. **Grilling & Domain Modeling:** Resolve edge cases upfront (`Q1–Q25`), lock canonical terminology (`docs/GLOSSARY.md`), and record architectural guardrails (`docs/adr/0001`–`0004`).
2. **Task Breakdown & ClickUp Sync:** Break backend work into incremental vertical slices (`[RIVA-1]`–`[RIVA-8]`, later adding `[RIVA-9]`) with explicit descriptions, expected outcomes, and edge-case test checklists (`docs/Task-Breakdown.md`).
3. **Orchestrated TDD Harness (`run_harness.py`):**
   - `researcher` → inspects repo, docs, and ClickUp task.
   - `planner` → produces a locked `Spec` and a held-out `Eval Rubric` (never shown to `tester` or `coder`), paused for explicit user sign-off.
   - `tester_red` → authors automated tests strictly from the Spec and confirms failing Red output before production code exists.
   - `coder` → implements production code (hard-blocked from editing test files; raises a Test Dispute if a test is defective).
   - `tester_green` → runs the full real-PostgreSQL test suite and verifies Green.
   - `evaluator` → independently grades the workspace against the holdout Eval Rubric, runs raw HTTP / direct-SQL / build checks, audits the full `git diff` against `AGENTS.md`, stages changes, and (with user `[y/N]` approval) posts a completion comment to ClickUp.
4. **Artifact Archival:** Archive each ticket's locked `spec.md` under `docs/<TICKET>/spec.md` and holdout `eval-rubric.md` + `evaluation.json` under `docs/<TICKET>/evals/` **only after** `evaluator` finishes.
5. **Independent Two-Axis Code Review (`Standards` + `Spec`):** Run two parallel read-only reviewers against the staged diff:
   - **Standards Axis:** Hard violations of `AGENTS.md`, `GLOSSARY.md`, and ADRs 0001–0004 + Fowler Ch. 3 baseline smells.
   - **Spec Axis:** Missing/partial requirements, scope creep, and logic/test defects.
6. **Fix, Re-verify, Commit & Push:** Resolve review findings, confirm `dotnet build` (0 warnings/errors) and `dotnet test` (100% green), commit, and push before launching the next ticket.

---

## 2. Pre-Build Foundations (`a00ef92`)

### Key Domain & API Decisions Finalized (`docs/Grilling-Session.md`, Q1–Q25)
- **Canonical Vocabulary (`docs/GLOSSARY.md`):** `Room`, `User`, `Booking`, `BookingSlot`; lifecycle states: `Upcoming`, `InProgress`, `Past`, `Cancelled`.
- **Two-Table Model (`ADR-0001`):** Parent `bookings` + per-UTC-day `booking_slots` (half-open `[startUtc, endUtc)` split at UTC `00:00:00Z`). Ending exactly at `00:00:00Z` creates **no** empty row for the next day.
- **Database-Enforced Concurrency (`ADR-0002`):** PostgreSQL `btree_gist` partial exclusion constraint (`WHERE cancelled_at_utc IS NULL`) on `booking_slots` **only** (never on `bookings`). `409 Conflict` returns all overlapping active slot windows (`[{ startUtc, endUtc }]`) with **zero user identity** (`bookedByUserId`/`bookedByUserName` omitted).
- **Seeded Users, No Auth (`ADR-0003`):** 5 superhero rooms (`Iron Man`, `Batman`, `Superman`, `Wonder Woman`, `Spider-Man`) and 15 active first-name users (`Alice`–`Olivia`). No auth/login; read endpoints include `bookedByUserId` + `bookedByUserName`.
- **Explicit SQL & Idempotent Startup (`ADR-0004`):** `Npgsql` (`NpgsqlDataSource` singleton) + `Dapper` with explicit parameterized `snake_case` SQL; idempotent `DatabaseInitializer` (`CREATE TABLE IF NOT EXISTS` + `ON CONFLICT DO NOTHING`); no EF Core.
- **Validation & Time Invariants:** Strictly uppercase trailing-`Z` UTC timestamps (rejects `+00:00`, other offsets, and offset-less strings with `400`), `:00/:15/:30/:45` 15-minute increments, zero seconds/subseconds, duration 15 minutes to 14 days (with caller-facing `"separate booking"` advice above 14 days), strictly `startUtc > nowUtc` for both creation and cancellation.
- **Two-Tier Soft Cancellation (Q2, Q14–Q16, Q23):**
  - `DELETE /v1/bookings/{id}`: strictly all-or-nothing (`400` once started, `booking_start_utc <= nowUtc`).
  - `DELETE /v1/bookings/{bookingId}/slots/{slotId}`: cancels a single unstarted day (`slot_start_utc > nowUtc`) and atomically rolls up/cancels the parent if 0 non-cancelled slots remain.
  - Cancelled rows are retained in PostgreSQL for audit, immediately released for rebooking via the partial GiST index, hidden from list views, and still visible via unfiltered `GET /v1/bookings/{id}`.
- **Slot-Level Active vs. Past Partitioning (Q12, Q23, Q24):** Active endpoints (`/v1/bookings?date=&roomId=`, `/v1/rooms/{id}/bookings?date=`, `/v1/users/{userId}/bookings`) select non-cancelled slots with `slot_end_utc > nowUtc` (ascending); `/v1/bookings/past?roomId=&userId=&date=` selects non-cancelled slots with `slot_end_utc <= nowUtc` (descending).

---

## 3. Ticket-by-Ticket Execution Log (`[RIVA-1]` – `[RIVA-6]`)

| Ticket | ClickUp ID | Commits | Evaluator Score | Suite Total | Key Deliverables |
|---|---|---|---|---|---|
| **[RIVA-1]** | `1k5uf05r26z` | `b6395d2` | 11/11 (100/100) | Initial SQL & schema suite | `.NET 10` solution (`RivaBooking.sln`), `docker-compose.yml` (`postgres:16-alpine`), `DatabaseInitializer`, `Testcontainers.PostgreSql` + `TEST_DB_CONNECTION_STRING` schema-isolated override, 5 standalone `.sql` constraint scripts (`SqlTests/`), Swagger UI (`/swagger`). |
| **[RIVA-2]** | `1k5uf05r270` | `97566d9`, `b60a6ce`, `b65de97` | 7/7 (100/100) | Unit + SQL suite | Domain models, DTOs, `UtcZDateTimeOffsetConverter`, `BookingValidator`, `BookingSlotSplitter`, `GlobalExceptionHandler` via `IProblemDetailsService`, `ApiJsonSerializerOptions`, `Exceptions/` namespace. |
| **[RIVA-3]** | `1k5uf05r272` | `63972c7` | 8/8 (100/100) | 106 passed | Paginated `GET /v1/rooms?page=1&pageSize=2` (`PagedResponse<RoomResponse>`, default 2/page, max 50), active-only `GET /v1/users`, `IRoomRepository.RoomExistsAsync`, `IUserRepository.GetActiveUserAsync`, CORS, `ApiBehaviorConfiguration`, `BookingApiFactory` + `BookingApiFixture`, `try/catch` + `ILogger<T>` across controllers/services, Docker/appsettings switched to port `5433`. |
| **[RIVA-4]** | `1k5uf05r273` | `c8c16dd` | 6/6 (100/100) | 151 passed | Atomic `POST /v1/bookings` (multi-day split, `23P01` → privacy-safe `409` with all overlapping windows, `23503` → `404`), unfiltered `GET /v1/bookings/{id}`, `BookingResponseMapper`, `DateOnlyTypeHandler`, `PostgresExceptionTranslator`. |
| **[RIVA-5]** | `1k5uf05r274` | `df870d9`, `6cbb62d` | 6/6 (100/100) | 196 → 194 passed (after Swagger cleanup) | All 4 slot-partitioned read endpoints (`GET /v1/bookings`, `GET /v1/rooms/{id}/bookings`, `GET /v1/users/{userId}/bookings`, `GET /v1/bookings/past`), single joined Dapper query + `BookingReadModelGrouper` (no N+1), strict `BookingListInputValidator` (`YYYY-MM-DD`, explicit empty `?date=`/`?roomId=`/`?userId=` → `400`), Swagger simplified to single `SwaggerSmokeTests`. |
| **[RIVA-6]** | `1k5uf05r275` | *(pending commit with this log)* | 6/6 (100/100) | **212 passed** | Atomic two-tier soft cancellation (`DELETE /v1/bookings/{id}` & `DELETE /v1/bookings/{bookingId}/slots/{slotId}`), parent-row `FOR UPDATE` locking, guarded `cancelled_at_utc IS NULL` updates, non-temporal remaining-slot count & parent auto-cancel rollup, Q23 transition, and zero-orphan concurrency verification. |

### Notable Code-Review Catches & Fixes Across `[RIVA-2]` – `[RIVA-6]`
- **`[RIVA-2]`:** Caught mathematically unreachable `< 15 minutes` error message in `BookingValidator.cs` (quarter-hour grid check ran before `EndUtc <= StartUtc` and minimum duration) and `GlobalExceptionHandler` bypassing `IProblemDetailsService`. Moved domain exceptions to `riva_BookingService/Exceptions/` (`RivaBookingService.Exceptions`). Split multi-class files into one class per file and added XML docs.
- **`[RIVA-3]`:** Added user-requested room pagination (2/page default, max 50), added controller/service `try/catch` + `ILogger<T>` + `throw;` convention to `AGENTS.md`, added safe frontend `500` `ProblemDetails.detail` (`ApiBehaviorConfiguration.GenericServerErrorDetail`), extracted `SeedTestData` and `InactiveUserTestScope`, and switched local Docker PostgreSQL from port `5432` to `5433` due to an existing `quant_postgres` container on `5432`.
- **`[RIVA-4]`:**
  - Harness self-healed on first evaluation rejection (added missing SQLSTATE `23503` FK-violation repository test → passed 100/100).
  - Code review caught duplicated 7-column `booking_slots` projection + inline `23P01`/`23503` translation (extracted `PostgresExceptionTranslator.cs` and `BookingSlotColumns`), bypassed `DateOnlyTypeHandler.SetValue` (fixed with idempotent `DateOnlyTypeHandler.EnsureRegistered()` in `BookingRepository` static ctor), and a second `BookingApiFactory` host in lifecycle tests.
  - Caught a 4-slot span bug in the 3-day rollback test (`Dec 16 10:00Z → Dec 19 10:00Z` had 4 slots, so `16/17/18` missed the last slot); fixed to `Dec 19 00:00Z` and added an explicit test verifying `2026-12-19T00:00:00Z` persists **3** slots (`0` Dec 19 rows) while `2026-12-19T00:15:00Z` persists **4** slots (`1` Dec 19 row).
  - User spotted an unrealistic direct-SQL test row (`Cancelled parent + Upcoming slot`); replaced with domain-valid tests proving early-cancelled bookings remain `Cancelled` as time advances past `startUtc`/`endUtc` plus a 4-day mixed-status (`Past`, `InProgress`, `Cancelled`, `Upcoming`) booking under an `InProgress` parent.
  - Live manual test via Swagger (`http://localhost:5000/swagger`) confirmed Batman room overlapping booking returns privacy-safe `409 Conflict`.
- **`[RIVA-5]`:**
  - Pre-sign-off Spec review caught two traps before coding: (1) `FakeTimeProvider` monotonicity (cannot rewind `SetUtcNow`) and (2) domain-invalid cancelled-parent fixtures. Sent feedback to Planner; Planner locked fixed-clock SQL seeding and domain-valid cancellation fixtures.
  - Code review found **zero** severe architectural or contract violations (validating the harness `roles.py` upgrade). Fixed minor pre-`try` query reads in controllers, deduplicated `EnsureReferencesExistAsync` in `BookingService.cs`, extracted `JoinedBookingFromClause` + fixed SQL newline in `BookingRepository.cs`, scoped `ListReadOpenApiOperationFilter` strictly to `string`-bound params, fixed a vacuous OpenAPI `delete` assertion, and cleaned up glossary terms & stale comments.
  - Per user review, removed the 3 verbose per-ticket Swagger schema test suites + `OpenApiTestAssertions.cs` (`-366` lines) in favor of a single 32-line `SwaggerSmokeTests.cs` (`GET /swagger/v1/swagger.json` → `200 OK`) and updated `AGENTS.md`.
- **`[RIVA-6]`:**
  - Discussed `DELETE` vs `PUT` for soft-deletes; confirmed `DELETE` is idiomatic REST (HTTP verbs represent resource semantics, not SQL storage mechanics; `PUT` means full replacement).
  - Production code passed two-axis code review with **zero** violations or bugs.
  - Code review caught 3 non-falsifiable duplicate-`409` timestamp immutability assertions (testing `Now == Now`), 3 unnecessary unshared `BookingApiFactory` hosts on fixed-clock tests, and 2 minor test gaps (parent `409`-over-`400` at/after start, and non-temporal rollup count when only elapsed `Past` slots remain). All fixed and verified (`212/212` tests passing).

---

## 4. Key Process & Architecture Lessons Learned

1. **Upgrading the Harness (`roles.py`) Dramatically Improved First-Pass Quality:**
   - After `[RIVA-4]` had DRY/fixture hard violations, we updated `/Users/ali/ali-Agents/Agent_learning/harness/roles.py` so `planner` mandates a full `git diff` / `AGENTS.md` audit in every Eval Rubric, `tester`/`coder` inspect existing helpers before authoring new ones, and `evaluator` audits the full diff before approving.
   - Result: both `[RIVA-5]` and `[RIVA-6]` passed `evaluator` on the **first pass** with **zero** severe production standards violations.
2. **Microsoft `FakeTimeProvider` Is Strictly Monotonic:**
   - Calling `FakeTimeProvider.SetUtcNow(earlierTime)` throws `ArgumentOutOfRangeException("Cannot go back in time")`.
   - Pattern established: keep the collection-shared `BookingApiFactory.FakeTime` frozen at `BookingApiFactory.InitialUtc` (`2026-01-01T00:00:00Z`) for all fixed-clock tests (seeding relative past/in-progress/upcoming timestamps via direct SQL), and allocate a short-lived unshared `BookingApiFactory(_postgres)` **only** for scenarios that genuinely advance time mid-test.
3. **Domain Exceptions vs. `Result<T>` Pattern (`[RIVA-9]` Created):**
   - During `[RIVA-5]` review, we examined `BookingService.ValidateListReferencesAsync` throwing `EntityNotFoundException`. While `GlobalExceptionHandler` safely catches and converts it to HTTP `404 ProblemDetails` (the app never crashes), throwing exceptions for expected `400`/`404`/`409` outcomes uses exceptions for control flow and currently triple-logs warnings across Service, Controller, and `GlobalExceptionHandler`.
   - Decided to keep `[RIVA-5]`–`[RIVA-7]` consistent now and tracked **`[RIVA-9]`** in `docs/Task-Breakdown.md` to refactor expected `400`/`404`/`409` outcomes to a typed `Result<T>` pattern while reserving `try/catch` + `GlobalExceptionHandler` strictly for unexpected `500` faults.
4. **Right-Sized Swagger Testing:**
   - Swashbuckle generates OpenAPI straight from controllers/DTOs; maintaining per-ticket schema test files over-tests the framework. One `SwaggerSmokeTests` (`GET /swagger/v1/swagger.json` → `200 OK`) catches runtime schema generation regressions without test bloat.
5. **macOS PTY Line Buffer Limit (`MAX_CANON` = 1024 bytes):**
   - When sending interactive refinement feedback to `run_harness.py` via stdin, keep single-line replies comfortably under 900 bytes so the macOS canonical TTY buffer never clips the trailing newline.

---

## 5. Remaining Roadmap

1. **`[RIVA-7]` (`1k5uf05r276`)** — Dedicated Concurrency & Race-Condition Integration Test Suite (6 synchronized parallel HTTP races: overlapping `POST`, multi-day partial overlap, adjacent `POST`, different-room `POST`, duplicate `DELETE`, concurrent final-slot `DELETE`).
2. **`[RIVA-8]` (`1k5uf05r277`)** — Backend End-to-End Docker Compose Verification & Backend `README.md`.
3. **`[RIVA-9]` (Follow-Up Refactor)** — Migrate expected `400`/`404`/`409` domain outcomes from control-flow exceptions to typed `Result<T>` and eliminate duplicate warning logs across Service/Controller/`GlobalExceptionHandler`.
4. **Frontend Phase (Deferred until Backend is Complete):** Grilling, domain alignment, and build of the Angular frontend (`riva_client/` & `riva_test/BookingClientTest/`).
