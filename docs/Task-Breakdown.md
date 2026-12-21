# Backend Task Breakdown — ClickUp & Harness Execution Plan

> **ClickUp List:** `1800810000001325` (`https://app.clickup.com/90141825417/v/l/li/1800810000001325?pr=1800810000000529`)  
> **Development Harness:** `/Users/ali/ali-Agents/Agent_learning/harness` (`run_harness.py`)  
> **Target Workspace:** `/Users/ali/code_assign/riva_takehome`  
> **Scope:** Backend Service (`riva_BookingService`) + Backend Integration/SQL/Concurrency Tests (`riva_test/BookingServiceTest`). Angular frontend (`riva_client` & `BookingClientTest`) will be grilled and broken down after `[RIVA-1]`–`[RIVA-8]` are green.

## Quick Index

| # | Ticket | ClickUp ID | Link |
|---|---|---|---|
| 1 | [RIVA-1] Backend Scaffold, Docker Postgres, Schema & Idempotent DatabaseInitializer (+ Direct SQL Constraint Tests) | `1k5uf05r26z` | https://app.clickup.com/t/1k5uf05r26z |
| 2 | [RIVA-2] Domain Models, DTOs, RFC 7807 ProblemDetails Error Pipeline, Strict Z-UTC Parser & BookingValidator | `1k5uf05r270` | https://app.clickup.com/t/1k5uf05r270 |
| 3 | [RIVA-3] Reference Read Endpoints: GET /v1/rooms, GET /v1/users & CORS Configuration | `1k5uf05r272` | https://app.clickup.com/t/1k5uf05r272 |
| 4 | [RIVA-4] Create Booking (POST /v1/bookings) & Get Booking (GET /v1/bookings/{id}) with Atomic Multi-Day Split & 409 Conflict | `1k5uf05r273` | https://app.clickup.com/t/1k5uf05r273 |
| 5 | [RIVA-5] Schedule, User & Past Read Endpoints (GET /v1/bookings, /v1/rooms/{id}/bookings, /v1/users/{userId}/bookings, /v1/bookings/past) | `1k5uf05r274` | https://app.clickup.com/t/1k5uf05r274 |
| 6 | [RIVA-6] Two-Tier Cancellation: Full Booking (DELETE /v1/bookings/{id}) & Single-Day Slot (DELETE /v1/bookings/{bookingId}/slots/{slotId}) | `1k5uf05r275` | https://app.clickup.com/t/1k5uf05r275 |
| 7 | [RIVA-7] Concurrency & Race-Condition Integration Test Suite | `1k5uf05r276` | https://app.clickup.com/t/1k5uf05r276 |
| 8 | [RIVA-8] Backend End-to-End Verification & README Backend Documentation | `1k5uf05r277` | https://app.clickup.com/t/1k5uf05r277 |
| 9 | [RIVA-9] Follow-Up Refactor: Result<T> Pattern for Expected Domain Errors (400/404/409) & Deduplicated Logging | *(pending)* | — |

## Running Tasks Through the Harness

1. Commit `.gitignore`, `AGENTS.md`, and `docs/` in `/Users/ali/code_assign/riva_takehome` so `check_workspace_clean` passes.
2. Run each ticket sequentially from `/Users/ali/ali-Agents/Agent_learning`:
   ```bash
   cd /Users/ali/ali-Agents/Agent_learning
   .venv/bin/python run_harness.py https://app.clickup.com/t/1k5uf05r26z --workspace /Users/ali/code_assign/riva_takehome
   ```
3. After each Evaluator-approved run, archive the run's locked `spec.md` into `docs/Development-Process-communication/<TICKET>/spec.md` and `eval-rubric.md` + `evaluation.json` into `docs/Development-Process-communication/<TICKET>/evals/` (e.g. `docs/Development-Process-communication/RIVA-1/`), inspect `git diff --cached`, commit the staged changes, and run the next ticket URL in sequence.

---

# [RIVA-1] Backend Scaffold, Docker Postgres, Schema & Idempotent DatabaseInitializer (+ Direct SQL Constraint Tests)
> **ClickUp:** https://app.clickup.com/t/1k5uf05r26z

## Description
Set up the foundational `.NET 10` (`net10.0`) backend solution, local PostgreSQL Docker setup, database schema, idempotent startup seeder, and direct PostgreSQL constraint verification tests.

This ticket establishes the single ASP.NET Core 10 Web API project (`riva_BookingService/RivaBookingService.csproj`) with clean SOLID/DRY folder separation (`Controllers/`, `Models/`, `Models/Dtos/`, `Infrastructure/`, `Repositories/`), the xUnit integration test project (`riva_test/BookingServiceTest/BookingServiceTest.csproj`), `docker-compose.yml` running a plain `postgres:16-alpine` instance, and `Repositories/DatabaseInitializer.cs` using explicit SQL via `Npgsql` + `Dapper` (per ADR-0004).

**Schema & Seeding Requirements:**
- `CREATE EXTENSION IF NOT EXISTS btree_gist;`
- `rooms`: `room_id UUID PRIMARY KEY`, `room_name TEXT NOT NULL UNIQUE`
- `users`: `user_id UUID PRIMARY KEY`, `name TEXT NOT NULL`, `active BOOLEAN NOT NULL DEFAULT TRUE`
- `bookings`: `booking_id UUID PRIMARY KEY`, `room_id UUID NOT NULL REFERENCES rooms(room_id)`, `booked_by_user_id UUID NOT NULL REFERENCES users(user_id)`, `booking_start_utc TIMESTAMPTZ NOT NULL`, `booking_end_utc TIMESTAMPTZ NOT NULL`, `created_at_utc TIMESTAMPTZ NOT NULL`, `cancelled_at_utc TIMESTAMPTZ NULL`, `CHECK (booking_end_utc > booking_start_utc)`
- `booking_slots`: `booking_slot_id UUID PRIMARY KEY`, `booking_id UUID NOT NULL REFERENCES bookings(booking_id)`, `room_id UUID NOT NULL REFERENCES rooms(room_id)`, `slot_date_utc DATE NOT NULL`, `slot_start_utc TIMESTAMPTZ NOT NULL`, `slot_end_utc TIMESTAMPTZ NOT NULL`, `cancelled_at_utc TIMESTAMPTZ NULL`, `CHECK (slot_end_utc > slot_start_utc)`, `EXCLUDE USING gist (room_id WITH =, tstzrange(slot_start_utc, slot_end_utc, '[)') WITH &&) WHERE (cancelled_at_utc IS NULL)`
- **Guardrail (ADR-0002):** Place the GiST exclusion constraint **only** on `booking_slots`, never on `bookings`.
- Seed **5 Marvel/DC superhero rooms** and **15 active single-first-name users** using deterministic hardcoded GUIDs (`INSERT ... ON CONFLICT DO NOTHING`).
- Register `NpgsqlDataSource` (Singleton), `TimeProvider.System` (Singleton), and `IDatabaseInitializer` / `DatabaseInitializer` in `Program.cs`.

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- `RivaBooking.sln`, `riva_BookingService/RivaBookingService.csproj`, `riva_test/BookingServiceTest/BookingServiceTest.csproj`, and `docker-compose.yml` exist and compile cleanly under `.NET 10` (`dotnet build`).
- Connection string is configured in `riva_BookingService/appsettings.json` and overridable via environment variables.
- Shared reusable test fixture (`PostgresFixture`) spins up an ephemeral PostgreSQL instance via `Testcontainers.PostgreSql` (with optional `TEST_DB_CONNECTION_STRING` env override) and runs `DatabaseInitializer`.
- `dotnet test` passes with zero errors, proving startup idempotency and database-level constraint enforcement directly in PostgreSQL.

## Edge Cases & Required Tests (`riva_test/BookingServiceTest`)
1. **Startup idempotency:** Running `DatabaseInitializer.InitializeAsync()` twice consecutively succeeds with zero errors and leaves exactly 5 rooms and 15 active users with identical deterministic GUIDs.
2. **Standalone `.sql` verification scripts** in `riva_test/BookingServiceTest/SqlTests/` executed automatically via xUnit against Testcontainers PostgreSQL (and runnable manually in `psql`):
   - **GiST exclusion violation (`23P01`) across all overlap shapes:**
     - Exact match (`10:00–11:00Z` vs `10:00–11:00Z`)
     - Partial start overlap (`09:30–10:30Z`) and partial end overlap (`10:30–11:30Z`)
     - Contained inside (`10:15–10:45Z` inside `10:00–11:00Z`)
     - Wrapping around (`09:00–12:00Z` covering `10:00–11:00Z`)
     - **1-minute overlap** (`10:59–11:59Z` vs `10:00–11:00Z`) — proves Postgres enforces occupancy down to the minute/second even if app validation were bypassed.
   - **Allowed non-overlapping writes:** Adjacent half-open `[)` slots (`10:00–11:00Z` + `11:00–12:00Z`) on the same room AND identical window on two different rooms succeed.
   - **Check constraint violation (`23514`):** Zero-length (`10:00–10:00Z` — guarding against the Postgres empty `tstzrange` trap) and reversed times (`11:00–10:00Z`) are rejected on both `bookings` and `booking_slots`.
   - **Foreign key violation (`23503`):** Unknown `room_id` and unknown `booked_by_user_id` are rejected.
   - **Partial exclusion rebooking (`WHERE cancelled_at_utc IS NULL`):** Book → Cancel → Book → Cancel → Book on the exact same room and window succeeds (multiple cancelled rows coexist without any unique index collision).

---

# [RIVA-2] Domain Models, DTOs, RFC 7807 ProblemDetails Error Pipeline, Strict Z-UTC Parser & BookingValidator
> **ClickUp:** https://app.clickup.com/t/1k5uf05r270

## Description
Implement the canonical domain models, API DTOs, strict trailing-`Z` UTC JSON deserialization, global RFC 7807 `ProblemDetails` exception-handling middleware, `BookingValidator`, and `BookingSlotSplitter` (Prerequisite: `[RIVA-1]`).

Following SOLID and DRY principles, isolate all input/business validation and UTC calendar-day splitting into dedicated, interface-backed components (`IBookingValidator`, `IBookingSlotSplitter`) injected via DI with `TimeProvider`, keeping controllers thin and validation modular and unit-testable.

**Core Components:**
- **Domain Models (`Models/`):** `Room`, `User`, `Booking`, `BookingSlot`, `BookingStatus` (`Upcoming`, `InProgress`, `Past`, `Cancelled`) using `PascalCase` C# aligned with `docs/GLOSSARY.md`.
- **DTOs (`Models/Dtos/`):** `CreateBookingRequest`, `BookingResponse` (`bookingId`, `roomId`, `roomName`, `bookedByUserId`, `bookedByUserName`, `startUtc`, `endUtc`, `createdAtUtc`, `status`, `slots`), `BookingSlotResponse` (`bookingSlotId`, `dateUtc`, `startUtc`, `endUtc`, `status`), `RoomResponse`, `UserResponse`, `ConflictWindowDto` (`startUtc`, `endUtc`).
- **Strict Trailing-`Z` UTC Converter:** Custom `JsonConverter<DateTimeOffset>` inspecting the raw JSON token string so ONLY ISO-8601 UTC timestamps ending in `Z` (e.g., `2026-12-17T10:00:00Z`) are accepted. Reject offset-less strings, non-UTC offsets (`-07:00`, `+02:00`), and `+00:00` with `400 Bad Request`.
- **Global Error Pipeline (`Infrastructure/`):** `BookingValidationException` (`400`), `EntityNotFoundException` (`404`), `BookingConflictException` (`409` with `IReadOnlyList<ConflictWindowDto> Conflicts` and zero user info) handled by `IExceptionHandler` + `UseExceptionHandler()` + `AddProblemDetails()` returning RFC 7807 `ProblemDetails` (attaching `extensions["conflicts"]` on `409`).
- **`BookingValidator` & `BookingSlotSplitter` (`Infrastructure/`):** Enforce all time, duration, increment, and ID rules using `TimeProvider.GetUtcNow()`, and split half-open `[startUtc, endUtc)` intervals across UTC midnight `00:00:00Z` into ascending per-day `BookingSlots`.

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- All models, DTOs, exceptions, `IExceptionHandler`, `UtcZDateTimeOffsetConverter`, `BookingValidator`, and `BookingSlotSplitter` are implemented and registered in DI.
- Controllers will never need manual `try/catch` or business validation code; domain errors produce consistent RFC 7807 `ProblemDetails` payloads.
- `dotnet build` and `dotnet test` pass with full unit test coverage of every validation and splitting boundary.

## Edge Cases & Required Tests (`riva_test/BookingServiceTest`)
All unit tests use `FakeTimeProvider` for deterministic clock assertions:
1. **Strict `Z`-only UTC JSON deserialization:**
   - Accepts `"2026-12-17T10:00:00Z"`.
   - Rejects offset-less `"2026-12-17T10:00:00"` (prevents `.NET DateTime` silent `Unspecified` bug).
   - Rejects non-UTC offsets `"-07:00"` and `"+02:00"` (prevents silent local-time conversion).
   - Rejects `"+00:00"` (per Q25: stick strictly with `Z`).
2. **15-minute clock increments (per Q22 Option B):**
   - Accepts `:00`, `:15`, `:30`, `:45` with zero seconds and zero milliseconds.
   - Rejects off-grid minutes (`10:07Z`, `10:22Z`), non-zero seconds (`10:00:30Z`), and sub-second milliseconds (`10:00:00.500Z`) with `400`.
3. **Time ordering & duration bounds (per Q7 & Q22):**
   - Rejects zero-length (`10:00Z → 10:00Z`) and reversed (`11:00Z → 10:00Z`) with `400`.
   - Rejects `< 15 minutes` with an explicit error message stating a booking must be at least 15 minutes.
   - Accepts exact 15-minute booking (`10:00Z → 10:15Z`).
   - Accepts exact 14-day (2-week) booking; rejects `14 days + 15 minutes` with an explicit UX error message advising the user to create a separate booking.
4. **Future-only boundary (per Q25):**
   - Rejects `startUtc < nowUtc` (past) AND `startUtc == nowUtc` (exact current instant) with `400`; accepts strictly `startUtc > nowUtc`.
5. **GUID validation:** Rejects `Guid.Empty` (`00000000-0000-0000-0000-000000000000`) for `roomId` or `userId` with `400`.
6. **`BookingSlotSplitter` edge cases:**
   - Same-day (`10:00Z → 11:30Z`) → 1 slot.
   - **Midnight boundary (`Dec 16 23:00Z → Dec 17 00:00Z`)** → exactly **1 slot on Dec 16 (`[23:00Z, 00:00Z)`)** and **0 empty slots on Dec 17**.
   - Cross-midnight (`Dec 16 23:45Z → Dec 17 00:15Z`) → 2 slots (`[23:45Z, 00:00Z)` and `[00:00Z, 00:15Z)`), both `>= 15 min`.
   - Multi-day (`Dec 16 10:00Z → Dec 18 14:00Z`) → 3 ascending slots strictly within 1 UTC calendar day each.
   - 14-day max span → all slots ascending, contiguous half-open `[start, end)`, every slot `>= 15 min`.

---

# [RIVA-3] Reference Read Endpoints: GET /v1/rooms, GET /v1/users & CORS Configuration
> **ClickUp:** https://app.clickup.com/t/1k5uf05r272

## Description
Implement the reference lookup endpoints (`GET /v1/rooms` and `GET /v1/users`) through thin controllers, scoped service and repository layers using explicit parameterized `Dapper` SQL, and configure CORS for the upcoming Angular frontend (Prerequisite: `[RIVA-2]`).

This ticket establishes the reusable `WebApplicationFactory` + `Testcontainers.PostgreSql` + `FakeTimeProvider` HTTP integration test harness shared by all subsequent API tickets (DRY).

**Endpoints & Config:**
- `GET /v1/rooms?page=1&pageSize=2` → `200 OK` returning `PagedResponse<RoomResponse>` (`items`, `page`, `pageSize`, `totalCount`, `totalPages`) ordered by `room_name ASC` (default 2 rooms per page, max 50; `400 ProblemDetails` on invalid bounds).
- `GET /v1/users` → `200 OK` returning active seeded users (`WHERE active = TRUE`) ordered by `name ASC` (`userId`, `name`).
- Reusable repository lookup helpers (`RoomExistsAsync`, `GetActiveUserAsync`) ready for booking creation and query filter validation in `[RIVA-4]` and `[RIVA-5]`.
- CORS policy in `Program.cs` reading allowed origins from `appsettings.json` (defaulting to `http://localhost:4200`).

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- Thin `[ApiController]` classes (`RoomsController`, `UsersController`) with `/v1` route prefix contain zero business logic.
- Both `GET /v1/rooms` and `GET /v1/users` return `200 OK` with `camelCase` JSON backed by real PostgreSQL queries.
- Shared `BookingApiFactory` (`WebApplicationFactory<Program>` wired to `PostgresFixture` + `FakeTimeProvider`) is ready for reuse across `[RIVA-4]`–`[RIVA-7]`.
- `dotnet test` passes cleanly.

## Edge Cases & Required Tests (`riva_test/BookingServiceTest`)
1. `GET /v1/rooms` returns `200 OK` with all 5 seeded superhero rooms sorted alphabetically, deterministic GUIDs intact, and `camelCase` properties (`roomId`, `roomName`).
2. `GET /v1/users` returns `200 OK` with all 15 seeded active single-first-name users sorted alphabetically (`userId`, `name`).
3. **Inactive user filtering:** Inserting a user with `active = FALSE` directly in PostgreSQL confirms `GET /v1/users` excludes inactive users.
4. **CORS preflight:** Sending an `OPTIONS` preflight request with `Origin: http://localhost:4200` returns the expected `Access-Control-Allow-Origin` header.

---

# [RIVA-4] Create Booking (POST /v1/bookings) & Get Booking (GET /v1/bookings/{id}) with Atomic Multi-Day Split & 409 Conflict
> **ClickUp:** https://app.clickup.com/t/1k5uf05r273

## Description
Implement atomic single-day and multi-day booking creation (`POST /v1/bookings`) and single-booking retrieval (`GET /v1/bookings/{id}`) backed by the PostgreSQL GiST exclusion constraint and privacy-safe `409 Conflict` reporting (Prerequisite: `[RIVA-3]`).

**Key Behavior:**
- `BookingRepository.CreateBookingAsync` opens a single PostgreSQL transaction, inserts 1 parent row into `bookings`, and inserts all per-day `booking_slots` in **ascending `slot_start_utc` order** (prevents deadlocks across competing multi-day transactions).
- On PostgreSQL SQLSTATE `23P01` (`exclusion_violation`), roll back the transaction so **0 parent rows and 0 partial slots** are persisted, then run a read query fetching **all** active (`cancelled_at_utc IS NULL`) `booking_slots` overlapping `[startUtc, endUtc)` for that `room_id`, and throw `BookingConflictException` containing those occupied UTC windows (`conflicts: [{ startUtc, endUtc }]`) with **zero user identity** (`bookedByUserId` and `bookedByUserName` strictly omitted).
- Verify `roomId` exists and `userId` exists & is active (`404 Not Found` if missing or inactive), and also map FK SQLSTATE `23503` → `404 Not Found` (never an unhandled `500`).
- `POST /v1/bookings` returns `201 Created`, `Location: /v1/bookings/{bookingId}` header, and full `BookingResponse` (with `bookedByUserId`, `bookedByUserName`, `roomName`, `slots`).
- `GET /v1/bookings/{id}` returns `200 OK` with `BookingResponse` (or `400` on empty/malformed GUID, `404` when not found).

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- Single-day and multi-day bookings (15 min to 14 days) are created atomically in PostgreSQL.
- Every overlapping single-day or multi-day request is rejected with RFC 7807 `409 Conflict` citing **all** occupied UTC time ranges (never exposing who booked the room) and leaving zero partial rows in Postgres.
- `Location` header from `POST /v1/bookings` resolves cleanly via `GET /v1/bookings/{id}`.
- `dotnet test` passes cleanly against real PostgreSQL.

## Edge Cases & Required Tests (`riva_test/BookingServiceTest`)
All HTTP integration tests run against `BookingApiFactory` + `Testcontainers.PostgreSql` + `FakeTimeProvider`:
1. **Happy path & `Location` dereference:** Create single-day booking → `201 Created`, follow `Location` header with `GET /v1/bookings/{id}` → `200 OK` containing `bookedByUserId`, `bookedByUserName`, `roomName`, and 1 slot.
2. **Adjacent bookings:** `10:00–11:00Z` followed by `11:00–12:00Z` on the same room → both `201 Created`.
3. **Different rooms, same time:** Booking two different rooms for `10:00–11:00Z` → both `201 Created`.
4. **Midnight boundary:** `Dec 16 23:00Z → Dec 17 00:00Z` → `201 Created` with exactly **1 `booking_slots` row** persisted in Postgres (0 rows on Dec 17).
5. **All 4 single-day overlap shapes → `409 Conflict` (privacy-checked):**
   - Exact match (`10:00–11:00Z`)
   - Partial start (`09:30–10:30Z`) and partial end (`10:30–11:30Z`)
   - Contained inside (`10:15–10:45Z`)
   - Wrapping around (`09:00–12:00Z`)
   - Assert every `409` response includes `ProblemDetails.detail` and `conflicts` with the occupied UTC range AND **does NOT contain the existing booker's name or `userId` anywhere in the response body**.
6. **Multi-day happy path & adjacent tail:** `Dec 16 10:00Z → Dec 18 14:00Z` → `201 Created`, 1 parent row + 3 daily slots in Postgres; booking `Dec 18 14:00Z → Dec 18 15:00Z` immediately afterward → `201 Created`.
7. **Multi-day conflict rollback (first day, middle day, last day):** Pre-existing 15-min booking on any day inside a requested 3-day span rejects the entire booking with `409 Conflict`, and direct DB queries verify **0 new `bookings` rows and 0 new `booking_slots` rows** were committed.
8. **Multiple simultaneous conflicts reported:** Pre-existing bookings at `Dec 16 10:00–11:00Z` AND `Dec 17 14:00–15:00Z`; requesting `Dec 16 09:00Z → Dec 17 16:00Z` returns `409 Conflict` listing **both** conflicting UTC ranges in `conflicts` (and zero user info).
9. **HTTP validation (`400 Bad Request`):** Offset-less timestamp, `-07:00`, `+00:00`, off-grid `:07`, `< 15 min` (checks min message), `> 14 days` (checks separate-booking message), `startUtc == nowUtc`, `startUtc < nowUtc`, zero-length, reversed, empty GUID, malformed GUID.
10. **Missing / inactive entities (`404 Not Found`):** Unknown valid `roomId`, unknown valid `userId`, inactive user (`active = FALSE`), and `GET /v1/bookings/{unknownGuid}`.

---

# [RIVA-5] Schedule, User & Past Read Endpoints (GET /v1/bookings, /v1/rooms/{id}/bookings, /v1/users/{userId}/bookings, /v1/bookings/past)
> **ClickUp:** https://app.clickup.com/t/1k5uf05r274

## Description
Implement all schedule, room, user, and past booking read endpoints using slot-level active vs. past partitioning, grouped into parent `BookingResponse` DTOs (Prerequisite: `[RIVA-4]`).

**Slot-Level Active vs. Past Partitioning (per Q12 & Q23):**
- **Active views** return only non-cancelled slots (`slot.cancelled_at_utc IS NULL AND slot.slot_end_utc > nowUtc`), grouped under their parent `BookingResponse` (with `bookedByUserId`, `bookedByUserName`, `roomName`, computed `status`, and matching active `slots`), sorted **ascending** by `startUtc`.
- **Past view** returns only non-cancelled slots (`slot.cancelled_at_utc IS NULL AND slot.slot_end_utc <= nowUtc`), grouped under their parent `BookingResponse`, sorted **descending** by `startUtc` (most recent first).
- Cancelled bookings and cancelled slots are excluded from all four read endpoints (retained in Postgres for audit).

**Endpoints:**
1. `GET /v1/bookings?date=YYYY-MM-DD&roomId={guid}` — all-rooms active schedule (both filters optional; powers the multi-room day view in a single HTTP request).
2. `GET /v1/rooms/{id}/bookings?date=YYYY-MM-DD` — room-scoped active schedule (`date` optional).
3. `GET /v1/users/{userId}/bookings` — active + upcoming non-cancelled bookings for that user across all rooms.
4. `GET /v1/bookings/past?roomId={guid}&userId={guid}&date=YYYY-MM-DD` — read-only past bookings with optional combinable `roomId`, `userId`, and `date` filters.

**Filter Validation:**
- Invalid date format or impossible calendar date (e.g., `2026-02-30`) → `400 Bad Request`.
- Empty or malformed GUID in route or query params → `400 Bad Request`.
- Valid GUID for `roomId` or `userId` that does not exist in Postgres → `404 Not Found`.

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- All 4 read endpoints return accurate parent `BookingResponse` DTOs with matching day/active/past `slots`, `bookedByUserId`, and `bookedByUserName`.
- Shared SQL query projection & grouping helper (DRY) powers all read endpoints cleanly.
- `dotnet test` passes cleanly against real PostgreSQL with `FakeTimeProvider`.

## Edge Cases & Required Tests (`riva_test/BookingServiceTest`)
1. **All-rooms day view (`GET /v1/bookings?date=`):** Returns active bookings across multiple rooms in one call sorted ascending; adding `&roomId=` narrows to one room; omitting `?date=` returns all active upcoming/in-progress bookings.
2. **Multi-day span day queries:** For a booking spanning `Dec 16 10:00Z → Dec 18 14:00Z`, querying `GET /v1/rooms/{id}/bookings?date=` for `2026-12-16` (start day), `2026-12-17` (middle day), or `2026-12-18` (end day) each returns the parent booking with that day's matching slot.
3. **Day-query exclusive boundary:** Booking ending at `2026-12-17T00:00:00Z` (`Dec 16 23:00Z → Dec 17 00:00Z`) appears on `?date=2026-12-16` and does NOT bleed into `?date=2026-12-17`.
4. **Same-day elapsed vs. in-progress split:** With clock at `10:00Z`, a finished `08:00–09:00Z` booking is excluded from active endpoints and appears in `GET /v1/bookings/past`, while an in-progress `09:00–11:00Z` booking remains on active endpoints with `status: "InProgress"`.
5. **Mid-span multi-day partitioning (Q23):** Booking `Mon 13:00Z → Thu 23:00Z` viewed at `Tue 10:00Z`: Monday's completed slot appears in `GET /v1/bookings/past?date=Mon`, while Tue/Wed/Thu appear in active endpoints.
6. **User views (Q12):** `GET /v1/users/{userId}/bookings` returns ONLY active + upcoming bookings for that user across any room (excludes past bookings); `GET /v1/bookings/past?userId=` returns that user's past bookings sorted descending.
7. **Combinable past filters:** `GET /v1/bookings/past` tested with no filters, `roomId` only, `userId` only, `date` only, and `roomId` + `userId` + `date` together.
8. **Invalid filter handling:** `date=2026-02-30` → `400`; malformed/empty GUID → `400`; unknown valid `roomId` or `userId` on any of the 4 routes → `404`.

---

# [RIVA-6] Two-Tier Cancellation: Full Booking (DELETE /v1/bookings/{id}) & Single-Day Slot (DELETE /v1/bookings/{bookingId}/slots/{slotId})
> **ClickUp:** https://app.clickup.com/t/1k5uf05r275

## Description
Implement the two-tier soft-cancellation model (per Q2, Q14, Q15, Q16, Q23, and ADR-0001) with atomic database transactions and no caller-ownership auth check (per ADR-0003) (Prerequisite: `[RIVA-5]`).

**1. Full Booking Cancellation (`DELETE /v1/bookings/{id}`):**
- Strictly all-or-nothing: only allowed when `booking.booking_start_utc > nowUtc` (not yet started).
- Empty/malformed GUID → `400 Bad Request`; booking not found → `404 Not Found`; already cancelled (`cancelled_at_utc IS NOT NULL`) → `409 Conflict`; already started or past (`booking_start_utc <= nowUtc`) → `400 Bad Request` (in-progress multi-day callers should cancel individual upcoming slots instead).
- In one transaction: updates `bookings.cancelled_at_utc = nowUtc` (guarded by `WHERE cancelled_at_utc IS NULL`) and all active child `booking_slots.cancelled_at_utc = nowUtc`. Returns `204 No Content`.

**2. Single-Day Slot Cancellation (`DELETE /v1/bookings/{bookingId}/slots/{slotId}`):**
- Allows cancelling an individual day of a multi-day booking (or the sole slot of a 1-day booking) anytime strictly before that slot starts (`slot.slot_start_utc > nowUtc`, e.g., before `00:00:00Z` on that UTC day).
- Empty/malformed GUIDs → `400 Bad Request`; booking or slot not found (or slot belongs to a different `bookingId`) → `404 Not Found`; slot already cancelled → `409 Conflict`; slot already started or past (`slot_start_utc <= nowUtc`) → `400 Bad Request`.
- In one transaction: soft-cancels the target slot (`WHERE booking_slot_id = @SlotId AND booking_id = @BookingId AND cancelled_at_utc IS NULL`), counts remaining active slots for `booking_id`, and **if 0 active slots remain, atomically sets `bookings.cancelled_at_utc = nowUtc` on the parent row**. If `>= 1` active slot remains, parent `bookings.cancelled_at_utc` stays `NULL`. Returns `204 No Content`.

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- Both cancellation endpoints enforce start-time cutoffs (`startUtc > nowUtc`), atomic DB updates, and clean `204` / `400` / `404` / `409` RFC 7807 responses.
- Cancelled days immediately become bookable again without deleting historical audit rows, and zero parent bookings are ever left orphaned with 0 active slots.
- `dotnet test` passes cleanly against real PostgreSQL.

## Edge Cases & Required Tests (`riva_test/BookingServiceTest`)
1. **Cancel & repeated rebooking cycles:** Book → Cancel (`204`) → Rebook same slot (`201`) → Cancel (`204`) → Rebook (`201`), asserting multiple cancelled rows exist in Postgres while the active booking succeeds.
2. **Error status codes:** Re-cancelling an already-cancelled parent (`409`) or slot (`409`); cancelling non-existent booking/slot (`404`); cancelling a valid `slotId` under the wrong `bookingId` (`404`); empty/malformed GUIDs (`400`).
3. **Past & exact-start cutoff (Q25):** Single-day booking where `startUtc < nowUtc` OR `startUtc == nowUtc` → `DELETE /v1/bookings/{id}` returns `400 Bad Request`.
4. **In-progress multi-day booking (explicit Q2 & Q15 test):** Booking `Mon 13:00Z → Thu 23:00Z`, `FakeTimeProvider` at `Tue 10:00Z`:
   - `DELETE /v1/bookings/{id}` → `400 Bad Request` (Monday already started).
   - `DELETE /v1/bookings/{id}/slots/{monSlot}` and `{tueSlot}` → `400 Bad Request`.
   - `DELETE /v1/bookings/{id}/slots/{wedSlot}` → `204 No Content`; Wednesday is immediately rebookable (`201`), hidden from Wednesday's active schedule, parent `bookings.cancelled_at_utc` remains `NULL`, and Mon/Tue/Thu stay active.
   - Advancing clock to exact `Wed 00:00:00Z` (`slot.startUtc == nowUtc`) → cancelling Wednesday's slot returns `400 Bad Request`.
5. **Last-slot auto-cancel parent rollup (explicit Q14 test):**
   - 2-day upcoming booking (`Wed–Thu` at `Tue 10:00Z`): cancel Wed slot (`204`, verify parent `cancelled_at_utc IS NULL` in DB), then cancel Thu slot (`204`, verify parent `bookings.cancelled_at_utc IS NOT NULL` in DB!), and a subsequent `DELETE /v1/bookings/{id}` returns `409 Conflict`.
   - 1-day upcoming booking: cancelling its sole slot via `DELETE /v1/bookings/{id}/slots/{slotId}` (`204`) also sets parent `bookings.cancelled_at_utc`.
6. **Trailing-days-cancelled past transition (explicit Q23 test):** Cancel Wed & Thu of `Mon–Thu` on Tue, then advance `FakeTimeProvider` past Tue midnight → booking disappears from all active endpoints (`/v1/bookings`, `/v1/rooms/{id}/bookings`, `/v1/users/{userId}/bookings`) and appears in `GET /v1/bookings/past`.

---

# [RIVA-7] Concurrency & Race-Condition Integration Test Suite
> **ClickUp:** https://app.clickup.com/t/1k5uf05r276

## Description
Build a dedicated multi-threaded HTTP concurrency test suite (`riva_test/BookingServiceTest/ConcurrencyTests.cs`) against real PostgreSQL (`Testcontainers.PostgreSql`) proving that double bookings are impossible under simultaneous requests and concurrent cancellations remain race-free (Prerequisite: `[RIVA-6]`).

Synchronize parallel HTTP requests (`Task.WhenAll` with `TaskCompletionSource` / barrier launch) through the full ASP.NET Core pipeline so competing transactions hit PostgreSQL simultaneously (matching both multi-client local runs and multi-pod production deployments per ADR-0002). Harden any repository race condition surfaced during testing (e.g., optimistic `WHERE cancelled_at_utc IS NULL` row-count handling on concurrent cancels and ascending `slot_start_utc` insert order to prevent deadlocks).

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- All 12 concurrency and load scenarios (Races 1–12) pass deterministically across repeated `dotnet test` runs with zero flakiness, zero deadlocks (`40P01`), zero pool-starvation timeouts, and zero `500` errors.
- Direct PostgreSQL state assertions confirm exact active/cancelled row counts, zero orphaned/partial `booking_slots`, zero overlapping active slots, and preserved `cancelled_at_utc` timestamps after every race.
- Any production concurrency or connection-pool defects surfaced under load (such as `CreateBookingAsync` holding a connection while `GetConflictingSlotsAsync` opens a second connection, or pool sizing against PostgreSQL `max_connections`) are cleanly hardened.

## Edge Cases & Required Tests (`riva_test/BookingServiceTest/ConcurrencyTests.cs`)
1. **Race 1 — Same room, simultaneous overlapping single-day bookings:** Two concurrent `POST /v1/bookings` for overlapping times on the same room → **exact 1 × `201 Created`, 1 × `409 Conflict`** (citing occupied window, zero user info), and exactly 1 active booking + 1 active slot in Postgres.
2. **Race 2 — Same room, multi-day vs. single-day 15-min (and multi-day vs. multi-day) overlap:** Two concurrent competing requests (e.g., 3-day booking racing a 15-min booking on day 2) → **exact 1 × `201 Created`, 1 × `409 Conflict`**, and **0 orphaned parent rows or partial `booking_slots`** in Postgres.
3. **Race 3 — Different rooms, simultaneous identical time window:** Two concurrent `POST /v1/bookings` on different rooms for the same window → **both `201 Created`** (proves room-scoped isolation without global lock serialization).
4. **Race 4 — Same room, simultaneous adjacent slots:** Two concurrent `POST /v1/bookings` for `10:00–11:00Z` and `11:00–12:00Z` on the same room → **both `201 Created`**.
5. **Race 5 — Simultaneous duplicate full-booking cancellations:** Two concurrent `DELETE /v1/bookings/{id}` on the same upcoming booking → **1 × `204 No Content`, 1 × `409 Conflict`**, zero `500` errors, and original `cancelled_at_utc` is never overwritten.
6. **Race 6 — Simultaneous duplicate last-slot cancellations:** Two concurrent `DELETE /v1/bookings/{id}/slots/{slotId}` on the last active slot → **1 × `204 No Content`, 1 × `409 Conflict`**, zero `500` errors, and parent `bookings.cancelled_at_utc` is cleanly set once.
7. **Race 7 — 100-request overlapping load burst on one room:** 100 barrier-synchronized `POST /v1/bookings` on the same room with overlapping time windows (mix of identical and staggered overlaps across different seeded users) → **exact 1 × `201 Created`, 99 × `409 Conflict`** (every `409` citing occupied window with zero user identity), **0 × `500`**, and exact 1 active booking + 1 active slot in Postgres.
8. **Race 8 — 100-request multi-room contention burst (20 × 5 rooms):** 100 barrier-synchronized `POST /v1/bookings` targeting the exact same time window spread evenly across all 5 seeded superhero rooms (20 per room) → **exact 5 × `201 Created` (1 per room), 95 × `409 Conflict`, 0 × `500`**, proving room-scoped isolation under full 100-request burst load.
9. **Race 9 — Staggered multi-day chain burst (deadlock & atomicity stress):** 20–30 barrier-synchronized multi-day `POST /v1/bookings` on one room with staggered overlapping spans (`Day 1→3`, `Day 2→4`, `Day 1→4`, `Day 2→2`, `Day 3→5`) → **0 × `500`** (zero PostgreSQL `40P01` deadlocks), **0 orphaned parent rows or partial `booking_slots`**, and direct SQL verifies zero overlapping active slots among all `201` winners.
10. **Race 10 — Full-booking `DELETE` vs. single-slot `DELETE` cross-tier race:** On an upcoming 3-day booking, fire `DELETE /v1/bookings/{id}` and `DELETE /v1/bookings/{id}/slots/{day2SlotId}` simultaneously → either `(204, 409)` or `(204, 204)`, **never `500`**, parent and all child slots end up cancelled in Postgres, and an earlier slot's `cancelled_at_utc` is never overwritten.
11. **Race 11 — Concurrent cancel-and-rebook wave (`DELETE` racing 20 overlapping `POST`s):** Existing upcoming booking occupies `10:00–11:00Z`; fire `DELETE /v1/bookings/{existingId}` and 20 competing `POST /v1/bookings` for `10:00–11:00Z` simultaneously → `DELETE` returns `204`, **at most 1 `POST` returns `201`**, all remaining `POST`s return `409` (privacy-safe, zero user identity), **0 × `500`**, and Postgres contains at most 1 active booking for that window.
12. **Race 12 — Cancellation retry storm + concurrent reads:** Fire 25 simultaneous duplicate `DELETE /v1/bookings/{id}` (and/or last-slot `DELETE`s) alongside concurrent `GET /v1/bookings?date=` reads → **exact 1 × `204`, 24 × `409`, 0 × `500`**, every `GET` returns `200` with a consistent snapshot (zero torn multi-day state), and `cancelled_at_utc` is written once and never modified by losing `DELETE`s.

---

# [RIVA-8] Backend End-to-End Verification & README Backend Documentation
> **ClickUp:** https://app.clickup.com/t/1k5uf05r277

## Description
Perform a complete end-to-end verification of the backend service against local Docker Compose PostgreSQL and author the backend documentation in `README.md` matching every submission requirement in the Riva Take-Home Assessment brief (Prerequisite: `[RIVA-7]`).

**Documentation Scope (`README.md`):**
- Quickstart setup & test commands (`docker compose up -d`, `dotnet run --project riva_BookingService`, `dotnet test`).
- Seed data summary (5 Marvel/DC superhero rooms, 15 active single-first-name users, deterministic GUIDs, explicit explanation that adding users / authentication is intentionally out of scope).
- Concurrency architecture & trade-offs (PostgreSQL partial GiST exclusion constraint on `booking_slots` vs. in-app `SemaphoreSlim`, queue/cache, check-then-insert, and why `bookings` intentionally omits a duplicate GiST constraint), linking `docs/GLOSSARY.md` and `docs/adr/0001`–`0004`.
- Concise API reference table covering all 10 `/v1` endpoints, RFC 7807 `ProblemDetails`, strict `Z`-UTC + 15-minute alignment, and privacy-safe `409` conflict shape.
- **Using AI section:** Tools used, how they were directed (grilling + domain modeling + TDD harness), what was checked/changed/rejected, linking `docs/Coding-Requirements/Exploratory-Chat.md` and `docs/Coding-Requirements/Grilling-Session.md`.
- **What I'd Improve Next:** Forward-only SQL migrations (`DbUp`/Flyway), JWT/SSO authentication & cancellation ownership authorization, room-level IANA timezones, pagination & rate limiting, structured telemetry/observability.

**Reference Docs (read before acting):**
- `docs/GLOSSARY.md` — canonical domain terms (`Room`, `User`, `Booking`, `BookingSlot`) and lifecycle states (`Upcoming`, `In-Progress`, `Past`, `Cancelled`)
- `docs/Coding-Requirements/Grilling-Session.md` — finalized Q1–Q25 decisions & Shared Understanding Summary
- `docs/adr/0001-split-bookings-into-per-day-slots.md`
- `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
- `docs/adr/0003-seeded-users-without-authentication.md`
- `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`
- `AGENTS.md` — `.NET 10`, SOLID, and DRY engineering guardrails

## Expected Outcome
- `docker compose down -v && docker compose up -d` followed by running `riva_BookingService` succeeds on cold start and on second restart (live startup idempotency verified).
- `dotnet build` and `dotnet test` pass with zero errors and zero warnings across all unit, SQL constraint, HTTP integration, and concurrency tests.
- `README.md` is accurate, concise, reviewer-friendly, and every documented command and doc link works as written.
- Backend is completely verified and ready for the follow-up Angular frontend grilling pass (`riva_client` & `BookingClientTest`).

## Edge Cases & Required Verification Checks
1. **Cold start + restart smoke test:** Start the API twice against a fresh Docker Compose PostgreSQL volume and verify `GET /v1/rooms` returns 5 rooms and `GET /v1/users` returns 15 users both times.
2. **Live HTTP walkthrough across all 10 `/v1` routes:** Verify `200`, `201` + `Location` dereference, `204` (both parent cancel and single-slot cancel), `400` (`+00:00`, off-grid `:07`, `< 15 min`, `> 14 days`, past booking), `404` (unknown room/user/booking), and `409` (verifying `conflicts` array present and booker name/ID absent).
3. **Documentation accuracy check:** Verify every command in `README.md` executes cleanly and all relative links to `docs/` resolve to real files.

---

# [RIVA-9] Follow-Up Refactor: Result<T> Pattern for Expected Domain Errors (400/404/409) & Deduplicated Logging

## Description
Refactor expected domain outcomes (validation `400`, missing/inactive references `404`, and occupancy/already-cancelled `409`) across services and controllers from control-flow exceptions to an explicit typed `Result<T>` pattern, reserving exceptions and `GlobalExceptionHandler` strictly for unexpected server faults (`500`). Also eliminate duplicate warning logs across Service, Controller, and `GlobalExceptionHandler` so each failure is logged once with full context.

## Expected Outcome
- Services return typed `Result<T>` values (e.g., `Success`, `ValidationError`, `NotFound`, `Conflict`) for all expected business/client errors instead of throwing `BookingValidationException` / `EntityNotFoundException` / `BookingConflictException` during normal control flow.
- Controllers translate `Result<T>` outcomes via a single shared `ProblemDetails` helper into identical RFC 7807 `400`/`404`/`409` responses (preserving exact HTTP contracts and all existing tests).
- Unexpected infrastructure or runtime failures remain wrapped in `try/catch` and handled gracefully by `GlobalExceptionHandler` as sanitized `500 ProblemDetails`, logged once.
- `AGENTS.md` updated to document the finalized `Result<T>` + `GlobalExceptionHandler` boundary.

---
