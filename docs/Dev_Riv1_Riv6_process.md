# Development Process Log — Pre-Build Grilling through `[RIVA-8]` (Complete Backend Delivery)

> **Repository:** `/Users/ali/code_assign/riva_takehome` (`https://github.com/ahrc2000git-ops/riva_takehome.git`, branch `main`)  
> **ClickUp List:** `1800810000001325` (`https://app.clickup.com/90141825417/v/l/li/1800810000001325?pr=1800810000000529`)  
> **Development Harness:** `/Users/ali/ali-Agents/Agent_learning/run_harness.py`  
> **Scope Covered:** Backend Architecture, Grilling, ADRs, Tickets `[RIVA-1]` through `[RIVA-8]`, Improvements Roadmap, and Fresh 50-Step Live E2E Verification (**225 passing automated tests**, **3 × 13/13** consecutive concurrency runs, **50/50** data-backed live HTTP steps, **0 warnings, 0 errors**).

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

## 3. Ticket-by-Ticket Execution Log (`[RIVA-1]` – `[RIVA-8]`)

| Ticket | ClickUp ID | Commits | Evaluator Score | Suite Total | Key Deliverables |
|---|---|---|---|---|---|
| **[RIVA-1]** | `1k5uf05r26z` | `b6395d2` | 11/11 (100/100) | Initial SQL & schema suite | `.NET 10` solution (`RivaBooking.sln`), `docker-compose.yml` (`postgres:16-alpine`), `DatabaseInitializer`, `Testcontainers.PostgreSql` + `TEST_DB_CONNECTION_STRING` schema-isolated override, 5 standalone `.sql` constraint scripts (`SqlTests/`), Swagger UI (`/swagger`). |
| **[RIVA-2]** | `1k5uf05r270` | `97566d9`, `b60a6ce`, `b65de97` | 7/7 (100/100) | Unit + SQL suite | Domain models, DTOs, `UtcZDateTimeOffsetConverter`, `BookingValidator`, `BookingSlotSplitter`, `GlobalExceptionHandler` via `IProblemDetailsService`, `ApiJsonSerializerOptions`, `Exceptions/` namespace. |
| **[RIVA-3]** | `1k5uf05r272` | `63972c7` | 8/8 (100/100) | 106 passed | Paginated `GET /v1/rooms?page=1&pageSize=2` (`PagedResponse<RoomResponse>`, default 2/page, max 50), active-only `GET /v1/users`, `IRoomRepository.RoomExistsAsync`, `IUserRepository.GetActiveUserAsync`, CORS, `ApiBehaviorConfiguration`, `BookingApiFactory` + `BookingApiFixture`, `try/catch` + `ILogger<T>` across controllers/services, Docker/appsettings switched to port `5433`. |
| **[RIVA-4]** | `1k5uf05r273` | `c8c16dd` | 6/6 (100/100) | 151 passed | Atomic `POST /v1/bookings` (multi-day split, `23P01` → privacy-safe `409` with all overlapping windows, `23503` → `404`), unfiltered `GET /v1/bookings/{id}`, `BookingResponseMapper`, `DateOnlyTypeHandler`, `PostgresExceptionTranslator`. |
| **[RIVA-5]** | `1k5uf05r274` | `df870d9`, `6cbb62d` | 6/6 (100/100) | 196 → 194 passed (after Swagger cleanup) | All 4 slot-partitioned read endpoints (`GET /v1/bookings`, `GET /v1/rooms/{id}/bookings`, `GET /v1/users/{userId}/bookings`, `GET /v1/bookings/past`), single joined Dapper query + `BookingReadModelGrouper` (no N+1), strict `BookingListInputValidator` (`YYYY-MM-DD`, explicit empty `?date=`/`?roomId=`/`?userId=` → `400`), Swagger simplified to single `SwaggerSmokeTests`. |
| **[RIVA-6]** | `1k5uf05r275` | `8c16a5c` | 6/6 (100/100) | 212 passed | Atomic two-tier soft cancellation (`DELETE /v1/bookings/{id}` & `DELETE /v1/bookings/{bookingId}/slots/{slotId}`), parent-row `FOR UPDATE` locking, guarded `cancelled_at_utc IS NULL` updates, non-temporal remaining-slot count & parent auto-cancel rollup, Q23 transition, and zero-orphan concurrency verification. |
| **[RIVA-7]** | `1k5uf05r276` | `5ecc35b`, `a40ed8d` | 14/14 (100/100) | **225 passed** (`13/13` × 3 concurrency runs) | Expanded 12-race barrier-synchronized HTTP concurrency & load suite (`ConcurrencyTests.cs`, including 100-request single-room & 5-room bursts, 25-request staggered multi-day chain, cross-tier `DELETE`, cancel-rebook wave, 25-`DELETE` + 30-`GET` storm), room-scoped `SELECT ... FOR UPDATE` fixing 8 real PostgreSQL `40P01` multi-day GiST deadlocks, single-connection post-rollback conflict read reuse, 5 extracted DRY test helpers, ADR-0002 updated. |
| *(Docs)* | — | `0bc0dee` | — | 225 passed | Added `docs/improvements/Improvements-Roadmap.md` documenting PostgreSQL partial GiST vs. single-threaded app locking, full 13-case concurrency matrix with exact validating test names, and future read-side `.NET 10 HybridCache` architecture (targets, traffic/volatility, raw `BookingReadModel` caching, tag invalidation, multi-pod Redis/`LISTEN-NOTIFY` scaling). |
| **[RIVA-8]** | `1k5uf05r277` | `9a56244`, `d58cc49` | 15/15 (100/100) | **225 passed** + **50/50 live HTTP E2E steps** | Cross-platform port `5050` in `launchSettings.json` (avoids macOS ControlCenter port `5000`), complete reviewer `README.md` (quickstart, seed data, GiST/concurrency architecture, 10-route contract, Using AI crediting Gemini Neon + Kimi K3.1 Pro, What I'd Improve Next), reusable idempotent SQL seed script (`riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql`, 8 bookings / 17 slots), and fresh 50-step data-backed `docs/E2E-Verification.md` (cold start, API-only restart, non-empty active & past reads, multi-window `409`, two-tier cutoffs/rollup, verbatim `400`/`404`/`409` bodies, and live 100-request HTTP burst). |

### Notable Code-Review Catches & Fixes Across `[RIVA-2]` – `[RIVA-8]`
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
- **`[RIVA-7]`:**
  - Expanded the original 6 ClickUp races to **12 races** (adding a user-requested 100-request single-room overlapping burst, 100-request 5-room burst, 25-request staggered multi-day chain, cross-tier full vs. slot `DELETE`, cancel-and-rebook wave, and 25 duplicate `DELETE`s + 30 concurrent `GET` reads) in `docs/Task-Breakdown.md` (`5ecc35b`).
  - Pre-sign-off Spec review caught Planner marking Races 7–12 as "Out of scope" (because ClickUp still listed Races 1–6); sent refinement feedback so Planner locked all 12 races + distinguishable per-caller cancellation clocks into `docs/RIVA-7/spec.md`.
  - **Real production defect caught in Red phase:** Race 9 exposed **8 genuine PostgreSQL `40P01` deadlocks** under concurrent staggered multi-day GiST inserts even with chronological slot order; `coder` added a room-scoped `SELECT room_id FROM rooms WHERE room_id = @RoomId FOR UPDATE` lock in `BookingRepository.CreateBookingAsync` (zero deadlocks, unrelated rooms remain fully parallel).
  - Harness self-healed on Pass 1 Evaluator rejection (extracted 5 DRY test helpers removing ~365 lines of duplication across `BookingsEndpointTests`, `BookingCancellationEndpointTests`, and `ConcurrencyTests`, plus `coder` raised a valid Test Dispute when a random ASP.NET `traceId` hex string tripped a raw-body `"53300"`/`"40P01"` substring check → fixed by excluding `traceId` from SQLSTATE scanning). Approved 14/14 on Pass 2.
  - Two-axis code review caught that `BookingRepository.CreateBookingAsync` still held connection #1 open across `RollbackAsync` while `GetConflictingSlotsAsync` opened a second pooled connection (pool self-deadlock risk under 100-request storms) → fixed by reusing the already-open post-rollback `connection`, updated `ADR-0002`, moved `Race 8` assertions out of `finally` so seeded-room cleanup can never be skipped, fixed `createdAtUtc < oldCancellation` ordering in Races 6 & 10, and asserted contiguity on parsed `actualSlots` in `CreatedBookingResponseAssertions`. Verified `225/225` + `3 × 13/13` concurrency runs (`a40ed8d`).
- **Improvements & Caching Architecture Discussion (`0bc0dee`):**
  - Discussed read-side caching for high-volume room availability queries; created `docs/improvements/Improvements-Roadmap.md` documenting current PostgreSQL partial GiST vs. single-threaded locking, all 13 concurrency cases with exact validating test method names, and a future `.NET 10 HybridCache` read-side caching design (reads only — writes stay strictly on PostgreSQL GiST; cache raw `BookingReadModel` rows so `TimeProvider` statuses stay exact; tag-based write invalidation; single-flight stampede protection; Redis L2 + Pub/Sub or Postgres `LISTEN/NOTIFY` multi-pod scaling).
- **`[RIVA-8]`:**
  - Pre-planning clarifications resolved 4 real-world issues: (1) moved `launchSettings.json` from port `5000` (occupied by macOS ControlCenter/AirTunes) to **`http://localhost:5050`** so `dotnet run --project riva_BookingService` works as a single command on Windows, macOS, and Linux; (2) authorized `docker compose down -v && docker compose up -d --wait` on only the disposable `riva_postgres_data` volume; (3) verified both bare (`pageSize=2`, `totalCount=5`) and expanded (`pageSize=50`) `/v1/rooms` pagination; (4) credited **Gemini Neon** (grilling, domain modeling, planning, two-axis review, `run_harness.py` orchestration) and **Kimi K3.1 Pro** (each harness agent step).
  - User added two key requirements at Spec sign-off: a numbered **live HTTP End-to-End verification document** (`docs/E2E-Verification.md`) executed directly against the running service + Compose Postgres (not xUnit), including **Phase D live HTTP concurrency verification**, while keeping `[RIVA-8]` strictly zero-code (3 files: `launchSettings.json`, `README.md`, `docs/E2E-Verification.md`; `tester_red` ran temporary out-of-repo shell checks in `/tmp`). Approved 15/15 on the first pass (`9a56244`).
  - Two-axis review caught Glossary violations (`reservations`/`schedule` in `README.md`), missing ADR-0002 partial-cancellation rationale on `bookings`, missing `RIVA-7` evidence links in `Using AI`, and a duplicated summary row in `docs/E2E-Verification.md` — all fixed before committing `9a56244`.
  - **User quality catch on E2E data backing (`d58cc49`):** Reviewing `docs/E2E-Verification.md`, the user flagged that `GET /v1/bookings/past` had returned `[]` (no past bookings seeded) and wanted every scenario backed by real persisted data. Created a reusable, idempotent SQL seed dataset (`riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql` — 8 bookings & 17 daily slots covering single-day, few-hours, midnight-crossing, and multi-day spans across `Past`, `InProgress`, and `Upcoming`), reset Docker Compose cleanly, verified cold start + API-only restart + idempotent seeding, executed a fresh **50-step** live HTTP verification (including non-empty past queries across 0–3 filters, multi-window `409` citing 2 occupied slots, in-progress `DELETE` cutoffs, last-slot auto-rollup, verbatim raw JSON error bodies, and a live **100-request** HTTP concurrency burst `{201: 1, 409: 99}`), rewrote `docs/E2E-Verification.md` from scratch, re-verified `225/225` + `3 × 13/13` tests, and pushed `d58cc49`.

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
6. **Staggered Multi-Day GiST Deadlocks & Single-Connection Pool Hygiene:**
   - Chronological `slot_start_utc` insertion alone does **not** guarantee zero PostgreSQL `40P01` deadlocks across concurrent multi-day GiST inserts; pairing GiST with a room-scoped `SELECT ... FROM rooms WHERE room_id = @RoomId FOR UPDATE` eliminates `40P01` deadlocks without serializing unrelated rooms.
   - Never open a second pooled `NpgsqlConnection` inside a `catch` block while the failed transaction's connection is still held open (`await using`) — reuse the already-open post-rollback connection to prevent self-deadlocking the connection pool under 100-request bursts.
7. **Live E2E Verification Must Be Data-Backed (Not Empty-DB Smoke Checks):**
   - Verifying `GET /v1/bookings/past` against an empty database (`[]`) only proves the route doesn't crash; maintaining a reusable, idempotent, UTC-relative SQL seed script (`E2eSeedData/seed_e2e_bookings.sql`) alongside live `POST` calls ensures every active, past, midnight-crossing, multi-window `409`, cutoff, and 100-request concurrency path is proven against real rows.
8. **Zero-Code Verification Tickets in a TDD Harness:**
   - For documentation/E2E verification tickets (`[RIVA-8]`), `tester_red` can satisfy the harness Red gate using temporary out-of-repo shell/Python acceptance checks (in `/tmp`) so zero extraneous test code pollutes the final repository diff.

---

## 5. Angular Frontend Phase (`[RIVA-UI-PROTO]` & `[RIVA-FE-1]` – `[RIVA-FE-4]`)

> **Operating Split:** Starting with the four-flavor UI prototypes and continuing through the entire Angular delivery, Gemini Neon handled UX prototyping/grilling, requirements, ADRs, ClickUp ticket authoring, live browser diagnosis, and harness orchestration, while **all code and test authoring** was delegated to **Kimi K3.1 Pro** via `run_harness.py`.

### UI Prototyping, Industry Exploration & Frontend Grilling (`2fa9407`)
- Iterated through standalone offline HTML prototypes archived under `docs/UI-requirements/` (`v1`–`v3` exploring classic calendar + day table, compact stacked Date & Time modal, vertical open-space availability, and horizontal 24h UTC timeline slider matching hand-drawn sketches).
- Delegated 4 distinct industry-flavor prototypes (`v4` Workspace Resource Timeline, `v5` Boutique Hotel/Airbnb Stay Finder, `v6` Restaurant Quick-Slot Table Picker, `v7` Private Fleet Charter Dispatch) via `[RIVA-UI-PROTO]` (`1k5uf05rc6y` — Evaluator **6/6** first-pass with headless Playwright/Puppeteer verification).
- Ran Frontend Grilling (`docs/UI-requirements/Frontend-Grilling-Session.md`) from `Initial Requirements.rtf` and locked `ADR-0005` (`docs/adr/0005-angular-multi-project-rxjs-workspace.md`) + `AGENTS.md` frontend rules:
  - **Angular 22.3.2 CLI Multi-Project Workspace (`riva_client/`):** Shared `projects/booking-api/` library + two independent standalone Angular applications (`projects/resource-timeline/` on `:4200` and `projects/riva-stays/` on `:4201`) proving one `.NET` backend powers multiple industry UX paradigms simultaneously (with `v7` Air Fleet deferred).
  - **RxJS Observables Only (Zero Signals):** `HttpClient`, `BehaviorSubject`, `switchMap`, `async` pipe, and explicit teardown.
  - **API-Only & Privacy-Safe:** Zero hardcoded rooms/users; anonymous `"Occupied"` blocks for other users on availability views; user-scoped Active/Past lists (`GET /v1/users/{userId}/bookings`, `GET /v1/bookings/past?userId=...`); native `<dialog>` with `closedby="any"` + pointer outside-click fallback; unit tests separated under `projects/<project>/src/tests/*.spec.ts`.

### Frontend Ticket-by-Ticket Execution Log (`[RIVA-FE-1]` – `[RIVA-FE-4]`)

| Ticket | ClickUp ID | Commits | Evaluator Score | Test Suite | Key Deliverables |
|---|---|---|---|---|---|
| **[RIVA-UI-PROTO]** | `1k5uf05rc6y` | `2fa9407` | 6/6 (Pass 1) | Headless browser suite | 4 standalone offline industry-flavor HTML prototypes (`v4`–`v7`) under `docs/UI-requirements/` (untouched `v1`–`v3` hashes). |
| **[RIVA-FE-1]** | `1k5uf05rg3e` | `f997dd3` | 8/8 (Pass 1) | 165 Vitest passed | Angular 22.3.2 multi-project workspace (`riva_client/`), shared `projects/booking-api/` library (1-per-file DTOs, RxJS services, `UtcTimeHelper`, `BookingValidationHelper`, privacy-safe `ProblemDetailsErrorParser`, native `<dialog>` `CancelBookingDialogComponent`). |
| **[RIVA-FE-2]** | `1k5uf05rg3f` | `9627df5` | 8/8 (Pass 2) | 239 Vitest passed (`165` + `74`) | App 1: `projects/resource-timeline/` (`:4200`) — full-width multi-room 24h UTC horizontal timeline (hourly labels + 30m ticks, 15m snapped Now marker & drag-only tooltip, live-preview slide-over drawer, anonymous `"Occupied"` blocks, Active/Past Bookings tab) + relocated all `booking-api` specs into `src/tests/*.spec.ts`. |
| **[RIVA-FE-2b]** | `1k5uf05rg6k` | `6fc4b28`, `8c7f76e` | 10/10 (Pass 1) | 270 Vitest + 225 `.NET` passed | Live Firefox feedback fix: removed `proxy.conf.json` in favor of direct `API_BASE_URL` (`http://localhost:5050`) token + added `http://localhost:4201` to `riva_BookingService/appsettings.json` CORS (plus 1-line `CorsTests.cs` setup fix); removed all frontend-generated validation/overlap banners so all error responses come verbatim from the API's RFC 7807 `ProblemDetails`. |
| **[RIVA-FE-3]** | `1k5uf05rg3g` | `daed5af` | 8/8 (Pass 1) | 374 Vitest passed (`171` + `99` + `104`) | App 2: `projects/riva-stays/` (`:4201`) — boutique-stay date-range finder with blank initial inputs, disabled past dates/times, dynamic DB suite cards rendered only when ≥ 1 15m UTC slot is open (omitting 100%-booked rooms), Jump to Next Available Window, Reserve `<dialog>` with API-only errors, and Active-only My Stays + Past toggle + two-tier cancel. |
| **[RIVA-FE-3b]** | `1k5uf05rg91` | `e6acca2` | 11/11 (Pass 1) | 392 Vitest passed (`171` + `99` + `122`) | Live Firefox feedback fix: immediately display available Today suite cards on blank initial load (keeping outer Check-in/Check-out inputs blank, handling `23:45–23:59Z` with 1h next-day Jump fallback). |
| **[RIVA-FE-3c]** | `1k5uf05rg96` | `e927394` | 8/8 (Pass 3) | 421 Vitest passed (`171` + `99` + `151`) | Implemented all 5 items from `docs/UI-requirements/stay_improvements.rtf`: fixed zoneless Angular 22 change detection (`markForCheck()` on async subscriptions) and removed destructive `startWith([])` wipe on cancel refresh, preserved exact search-bar Check-in/Check-out in Reserve dialog + `[selected]` on `<select>` `<option>`s, preserved cards on modal close, and added top-bar **Refresh** button. |
| **[RIVA-FE-4]** | `1k5uf05rg3h` | *(this commit)* | 10/10 (Pass 1) | 421 Vitest + 2× Live Playwright E2E passed | Updated `StayPresets.tonight(nowUtc)` (`nextStart(nowUtc)` → tomorrow `12:00 UTC`), built full live cross-app Playwright E2E suite in `riva_test/BookingClientTest/` (API-driven boot, Resource Timeline, Riva Stays, cross-app `:4201` ↔ `:4200` live sync & privacy-safe `409 Conflict` proof with clean API teardown), and updated `README.md` with frontend quickstart & test commands. |

### Frontend Lessons Learned
9. **Zoneless Angular 22 Change Detection vs. Unit Tests:**
   - Angular 22 runs zoneless by default (`zone.js` omitted). Unit tests that manually call `fixture.detectChanges()` can hide missing `ChangeDetectorRef.markForCheck()` calls inside `.subscribe(...)` callbacks, causing real browsers to miss async HTTP responses or get stuck on synchronous `startWith([])` wipes. Always either bind Observables via `async` pipe or invoke `markForCheck()` on every async subscription emission, and avoid destructive `startWith([])` on in-place refreshes.
10. **Native `<select>` + `@for` `<option>` Ordering in Real Browsers:**
    - Binding `[value]` on `<select>` without `FormsModule` (`ngModel`) can execute before `@for` creates the `<option>` nodes, resetting the control to the placeholder option in Firefox. Adding explicit `[selected]="option.value === value"` on each `<option>` ensures reliable synchronization.
11. **Single Source of Truth for API Error Messages:**
    - Blocking `POST`/`DELETE` submissions with frontend-invented validation or overlap banners creates drift from backend rules and hides real `ProblemDetails` payloads. Submitting directly to the API and rendering RFC 7807 `title`, `detail`, and privacy-safe `conflicts` verbatim guarantees exact alignment across every client.
12. **Adding a Second CORS Origin Breaks Single-Index Config Tests:**
    - Appending `http://localhost:4201` to `appsettings.json` (`Cors:AllowedOrigins:1`) leaked into `CorsTests.Blank_cors_origins_configuration_falls_back_to_default_angular_origin` because that test only overrode index `0`. Always clear every inherited array index when testing empty-config fallback in ASP.NET Core `IConfiguration`.

---

## 6. Remaining Roadmap

1. **`[RIVA-9]` (Up Next):** Migrate expected `400`/`404`/`409` backend domain outcomes from control-flow exceptions to typed `Result<T>` and eliminate duplicate warning logs across Service/Controller/`GlobalExceptionHandler`.
2. **Optional Third Angular Client (`v7` Air Fleet Dispatcher):** Prototype is archived at `docs/UI-requirements/v7-fleet-charter-rental.html` and can be added as `projects/air-fleet/` on `:4202` reusing `projects/booking-api/` whenever desired.
3. **Future Scale Enhancements (Tracked in `docs/improvements/Improvements-Roadmap.md`):** Read-side `.NET 10 HybridCache` layer, partial composite slot index, HTTP `ETag`/`304`, forward-only SQL migrations (`DbUp`/Flyway), JWT/SSO + cancellation ownership, room-level IANA timezones, and OpenTelemetry observability.
