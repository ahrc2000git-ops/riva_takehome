# Spec

## RIVA-8 — Backend End-to-End Verification and README Documentation

### Goal

Verify the existing backend end to end against the real ASP.NET Core process and local Docker Compose PostgreSQL, then provide reviewer-friendly backend documentation and an auditable live-verification record. Completion requires a fresh-volume cold start, an API-only restart, a zero-warning build and test run, repeated concurrency-suite stability, live HTTP coverage of every `/v1` route and required error behavior, live HTTP concurrency checks, and accurate README commands and links.

This is a verification and documentation ticket. Existing green tests or archived RIVA-7 results are supporting history, not substitutes for new RIVA-8 execution evidence.

## Locked Decisions and File Scope

- Change the default API URL from port `5000` to **`http://localhost:5050`** in `riva_BookingService/Properties/launchSettings.json`. A reviewer must be able to run the literal command `dotnet run --project riva_BookingService` without specifying `--urls` and without conflicting with macOS ControlCenter/AirTunes.
- The user explicitly authorizes `docker compose down -v` for this verification, limited to the disposable local Compose volume `riva_postgres_data`, followed by `docker compose up -d --wait`. Do not remove unrelated Docker volumes, containers, networks, or databases.
- Verify both room-pagination interpretations: bare `GET /v1/rooms` has default `page=1`, `pageSize=2`, `totalCount=5`, and two items; `GET /v1/rooms?page=1&pageSize=50` returns all five items. Never document the bare route as a five-element array.
- The README must name **Gemini Neon** and **Kimi K3.1 Pro** with the roles specified below. Do not substitute generic AI wording or invent additional products, models, or claims.
- The final workspace diff must be cleanly limited to exactly these three files:
  1. `riva_BookingService/Properties/launchSettings.json`
  2. `README.md`
  3. `docs/E2E-Verification.md` (new)
- Do not change production C#, SQL, schemas, DTOs, tests, project files, Compose configuration, frontend files, or existing documentation. If verification exposes a real backend defect, record it and report the ticket as blocked rather than hiding it or expanding this ticket into a production fix.

Read and follow `docs/GLOSSARY.md`, the Shared Understanding Summary and post-RIVA-3 refinements in `docs/Grilling-Session.md`, ADRs `0001` through `0004`, `docs/improvements/Improvements-Roadmap.md`, and `AGENTS.md`.

## Deliverable 1 — Portable Launch Configuration

Update the `http` profile's `applicationUrl` in `riva_BookingService/Properties/launchSettings.json` to exactly:

```text
http://localhost:5050
```

Preserve the existing Development environment, Swagger launch behavior, and all other settings unless mechanically necessary. The literal `dotnet run --project riva_BookingService` command must bind to port `5050`; README examples and all live verification must consistently use `http://localhost:5050`.

## Deliverable 2 — README.md

Replace the placeholder README with concise, accurate backend documentation containing the following sections and information.

### 1. Overview and Quickstart

- Identify the project as the Riva Meeting Room Booking backend: .NET 10 ASP.NET Core Web API, Npgsql/Dapper, and PostgreSQL 16.
- List practical prerequisites: .NET 10 SDK and Docker with Compose; `curl`/`jq` may be identified as optional manual-verification tools.
- State that commands run from the repository root.
- Include the literal reviewer commands, each valid as written:
  - `docker compose up -d`
  - `dotnet run --project riva_BookingService`
  - `dotnet build`
  - `dotnet test`
- Explain that PostgreSQL must be healthy before starting the API because startup initialization has no database-readiness retry. Document `docker compose up -d --wait` as the health-waiting alternative and/or instruct the reader to wait for the Compose healthcheck.
- Give the API base URL `http://localhost:5050`, Compose PostgreSQL host port `5433`, and Development Swagger URLs `/swagger` and `/swagger/v1/swagger.json`.
- Explain that `dotnet test` uses Testcontainers PostgreSQL automatically and supports the existing `TEST_DB_CONNECTION_STRING` override; tests are isolated from the manual Compose data.
- If a reset command is shown, label it destructive and limit its warning to the disposable local Compose data. Show `docker compose down -v && docker compose up -d --wait` only with that warning.
- Link the live evidence document as `docs/E2E-Verification.md`.

### 2. Seed Data and Scope

Document:

- Exactly five superhero rooms: Iron Man, Batman, Superman, Wonder Woman, and Spider-Man.
- Exactly 15 active, single-first-name users: Alice, Bob, Carol, David, Emma, Frank, Grace, Henry, Ivy, Jack, Karen, Liam, Maya, Noah, and Olivia.
- Deterministic GUID families `10000000-0000-0000-0000-000000000001` through `...0005` for rooms and `20000000-0000-0000-0000-000000000001` through `...0015` for users.
- Startup uses idempotent schema creation and `ON CONFLICT DO NOTHING` seeding, so restarting the API does not duplicate reference data.
- Adding users, user management, and authentication are intentionally out of scope. Cancellation therefore has no caller-identity/ownership check; do not imply that secure authorization already exists.
- Link `docs/GLOSSARY.md` and `docs/adr/0003-seeded-users-without-authentication.md` where relevant.

### 3. Concurrency Architecture and Trade-offs

Accurately summarize:

- `Booking` is the parent reservation and `BookingSlot` is the per-UTC-day occupancy unit; link `docs/GLOSSARY.md` and ADR `0001`.
- The authoritative non-overlap invariant is the partial PostgreSQL GiST exclusion constraint on active `booking_slots`, using room equality and half-open `tstzrange(..., '[)')` overlap. Its partial predicate permits cancel-and-rebook while retaining audit rows.
- PostgreSQL enforcement works across clients and API instances. An in-process `SemaphoreSlim`, application queue, or cache cannot provide equivalent multi-instance correctness; a global application lock would also serialize unrelated rooms. Check-then-insert alone has a race between checking and committing.
- `bookings` intentionally has no duplicate GiST constraint: active daily `booking_slots` are the occupancy source of truth, so a second parent-range constraint would duplicate enforcement without protecting a separate occupancy unit.
- Creation writes parent and ordered daily slots in one transaction. The room-scoped `FOR UPDATE` creation lock prevents multi-row GiST deadlocks while allowing unrelated rooms to proceed independently; it does not replace the exclusion constraint.
- Cancellation uses parent locking, guarded updates, transactions, and last-active-slot parent rollup.
- SQLSTATE `23P01` is rolled back and translated to `409`; conflicting windows are queried after rollback on the same open connection to avoid nested pool checkout.
- Link all four ADRs individually:
  - `docs/adr/0001-split-bookings-into-per-day-slots.md`
  - `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
  - `docs/adr/0003-seeded-users-without-authentication.md`
  - `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`

### 4. API Reference and Validation Contract

Provide one concise table covering all ten routes, with success behavior and purpose:

| Method | Route | Required success documentation |
|---|---|---|
| GET | `/v1/rooms` | `200`; paginated room envelope |
| GET | `/v1/users` | `200`; unpaginated active-user array |
| GET | `/v1/bookings?date=YYYY-MM-DD&roomId={guid}` | `200`; active bookings, optional filters |
| GET | `/v1/bookings/{id}` | `200`; persisted booking by ID |
| GET | `/v1/bookings/past?roomId={guid}&userId={guid}&date=YYYY-MM-DD` | `200`; past bookings, optional combinable filters |
| POST | `/v1/bookings` | `201`; body plus relative `Location: /v1/bookings/{id}` |
| DELETE | `/v1/bookings/{id}` | `204`; all-or-nothing parent cancellation |
| DELETE | `/v1/bookings/{bookingId}/slots/{slotId}` | `204`; single-slot cancellation and possible parent rollup |
| GET | `/v1/rooms/{id}/bookings?date=YYYY-MM-DD` | `200`; active room bookings |
| GET | `/v1/users/{userId}/bookings` | `200`; active/upcoming user bookings |

Also state:

- Bare room lookup defaults to `page=1&pageSize=2`, currently returns two items with `totalCount=5` and `totalPages=3`; `pageSize=50` returns all five. Page size is limited to 50 and invalid paging returns `400`.
- Creation requires strictly future timestamps, ISO-8601 values ending in uppercase `Z`, zero seconds/fractional seconds, and `:00`, `:15`, `:30`, or `:45` alignment. `+00:00`, offset-less values, non-UTC offsets, and off-grid values such as `:07` are rejected.
- Durations use half-open `[startUtc,endUtc)` ranges, with a 15-minute minimum and 14-day maximum. Multi-day bookings split at UTC midnight.
- Domain/client errors use RFC 7807 `application/problem+json`; include the contracted `400`, `404`, and `409` behavior without claiming every route supports every status.
- A creation `409` includes `conflicts: [{ "startUtc": "...Z", "endUtc": "...Z" }]` and a readable detail, but no `bookedByUserId`, `bookedByUserName`, booker GUID, or booker name. It is valid for schedule read DTOs to include booker identity; the privacy restriction is specifically for conflict errors.

### 5. Using AI

Use the user-supplied names and roles exactly:

- **Gemini Neon:** grilling, domain modeling, architecture planning, two-axis code review, and orchestration of the custom Python `run_harness.py` TDD harness.
- **Kimi K3.1 Pro:** execution inside `run_harness.py` for each agent step—researcher, planner, tester, coder, and evaluator.

Describe, using repository evidence rather than unsupported claims, how outputs were checked and changed through executable tests, independent evaluation, and review; include examples of accepted hardening and rejected designs such as application-only locking, queue/cache correctness, check-then-insert, and duplicate parent GiST enforcement. Link `docs/Exploratory-Chat.md` and `docs/Grilling-Session.md`. `docs/Dev_Riv1_Riv6_process.md` and archived RIVA evaluations may also be linked when the accompanying statement is supported by those files.

### 6. What I'd Improve Next

Include all of the following:

- Forward-only SQL migrations with DbUp or Flyway.
- JWT/SSO authentication and user/admin cancellation-ownership authorization.
- Room-level IANA timezones.
- Pagination extended beyond the already-paginated rooms endpoint, plus rate limiting.
- Structured telemetry/observability.
- Read-side caching for reference and schedule reads, with writes still going directly to PostgreSQL and appropriate invalidation/staleness considerations.
- A working link to `docs/improvements/Improvements-Roadmap.md`.

## Deliverable 3 — docs/E2E-Verification.md

Create a factual live-verification log based on commands and HTTP requests actually executed against the running `riva_BookingService` at `http://localhost:5050` and Compose PostgreSQL. Do not use xUnit, `WebApplicationFactory`, TestServer, or Testcontainers requests as substitutes for this live log.

### Evidence Format

- Record execution date, repository revision, platform, relevant tool versions, base URL, and the fact that the database was the fresh local Compose instance.
- Keep non-HTTP setup/build commands and their summarized actual outcomes in separate command logs.
- Number every live HTTP verification step consecutively across cold start, restart, functional walkthrough, Swagger, and concurrency. Include setup HTTP calls as well; do not hide unlogged fixture creation.
- For each ordinary step record: step number, phase, exact method/URL, relevant headers and JSON body, expected status/headers/body invariants, actual observed status and salient headers/body or concise response excerpt, and `PASS` or `FAIL`.
- For error responses, preserve enough actual body to audit RFC 7807 fields, `conflicts`, and privacy. For `201`, record the actual booking ID and `Location`. For `204`, record that the body was empty.
- For each concurrency scenario, use one or more numbered steps containing the exact request templates and varying inputs, request count, simultaneous-launch method, complete observed status histogram, privacy/content checks, and pass/fail result.
- End with totals: live steps executed, passed, failed; routes covered (`10/10`); concurrency scenarios covered (`4/4`); required status/privacy matrix coverage; Swagger coverage; and any unexpected `500` count. Do not mark an unexecuted or failed check as passing.

## Required Execution Phases

### Phase A — Fresh-Volume Cold Start and API-Only Restart

1. From the repository root, run the explicitly approved reset:

   ```sh
   docker compose down -v && docker compose up -d --wait
   ```

   Confirm the PostgreSQL container is healthy and only the disposable Compose volume was affected.

2. Start with the literal command:

   ```sh
   dotnet run --project riva_BookingService
   ```

   Confirm successful startup at `http://localhost:5050` with no initializer/startup error.

3. As separately numbered live steps, verify:
   - Bare `GET /v1/rooms`: `200`, two default items, `page=1`, `pageSize=2`, `totalCount=5`, `totalPages=3`.
   - `GET /v1/rooms?page=1&pageSize=50`: `200`, exactly five items and `totalCount=5`.
   - `GET /v1/users`: `200`, an array of exactly 15 users.

4. Stop only the API, leaving Compose PostgreSQL and its data running. Start it again with the same literal command, without recreating the database. Repeat all three smoke checks and require identical seed counts. Record both startup outcomes and both complete smoke-check sets.

### Phase B — Build and Automated Verification

Run and capture actual summaries for:

```sh
dotnet build RivaBooking.sln --nologo
dotnet test RivaBooking.sln --nologo --verbosity minimal
```

Requirements:

- Build has zero errors and zero warnings.
- Complete tests pass with zero failed or skipped tests and no warnings/errors. The existing baseline is 225 tests; because this ticket adds no committed tests, a reduced discovery/pass count requires investigation.
- All unit, standalone SQL constraint, HTTP integration, and concurrency coverage remains included.

Then run the following command three consecutive times, without test retries or rebuilding between runs:

```sh
dotnet test RivaBooking.sln --nologo --no-build --filter FullyQualifiedName~BookingServiceTest.ConcurrencyTests
```

Each run must discover and pass all 13 concurrency cases. Record all three actual outcomes. Historical 225/225 and 13/13 results do not replace these executions.

### Phase C — Live Functional HTTP and Swagger Walkthrough

Using unique, strictly future, 15-minute-aligned UTC windows and real HTTP requests to port `5050`:

1. Verify Development Swagger:
   - `GET /swagger` returns `200` HTML.
   - `GET /swagger/v1/swagger.json` returns `200` JSON for the v1 document.

2. Exercise all ten `/v1` routes successfully. Use API-created bookings for realistic list/single-booking/cancellation checks:
   - Room and user reads as in Phase A.
   - A valid `POST /v1/bookings` returns `201`, a complete `BookingResponse`, and exact relative `Location`; dereference that header with `GET /v1/bookings/{id}` and require `200` with the same ID.
   - `GET /v1/bookings` with a relevant date/room filter returns `200` and the created active booking.
   - `GET /v1/rooms/{id}/bookings` and `GET /v1/users/{userId}/bookings` return `200` with the relevant active booking.
   - `GET /v1/bookings/past` returns `200` with the contracted JSON array; an empty array is acceptable on the fresh database and must not be misreported as proof of a nonempty historical record.
   - Parent `DELETE /v1/bookings/{id}` returns `204` and an empty body.
   - Create a separate upcoming multi-day booking through the live API, select an unstarted returned slot, and call `DELETE /v1/bookings/{bookingId}/slots/{slotId}`; require `204` and an empty body. Verify the persisted parent/remaining-slot behavior with a logged follow-up GET.

3. Verify each required creation validation failure as a separate numbered step. Each must return `400` RFC 7807 ProblemDetails:
   - Timestamp using `+00:00` instead of trailing `Z`.
   - Off-grid minute such as `:07`.
   - Duration below 15 minutes.
   - Duration greater than 14 days.
   - Booking whose start is in the past.

4. Verify `404` ProblemDetails for:
   - A well-formed unknown room ID.
   - A well-formed unknown user ID.
   - A well-formed unknown booking ID.

5. Create an occupied upcoming window and submit an overlapping creation. Require `409` with `application/problem+json`, a meaningful detail, and a present, nonempty `conflicts` array whose entries contain timestamp windows. Inspect the raw body and require absence of `bookedByUserId`, `bookedByUserName`, the booker's actual GUID, and the booker's name. Do not accept a status-only conflict check.

6. Check the declared content type and ProblemDetails fields for representative `400`, `404`, and `409` responses. Any unexpected `500` is a failure.

### Phase D — Live HTTP Concurrency Verification

Run these races directly against `http://localhost:5050` and the same Compose PostgreSQL, not through xUnit or an in-memory host. Use unique future windows so earlier scenarios cannot affect results. Prepare all requests first and release them together with a real barrier or equivalent simultaneous-launch mechanism; do not use sequential batches, sleeps, retries, or reduced counts to manufacture the expected histogram. Log every setup request and every scenario with actual histograms.

1. **Overlapping single-day POST burst:** At least 20 simultaneous, pairwise-overlapping `POST /v1/bookings` calls for one room. For exact request count `N`, require exactly `1 × 201`, `(N-1) × 409`, `0 × 500`, no transport-fault omission, and no other statuses. Every conflict must be RFC 7807 and privacy-safe against participant names/IDs; its `conflicts` array must be present and nonempty because a winner remains committed.
2. **Different rooms, identical window:** Simultaneously POST the same valid window to two different rooms. Require exactly `2 × 201`, `0 × 409`, and `0 × 500`.
3. **Adjacent same-room windows:** Simultaneously POST contiguous half-open windows such as `10:00–11:00Z` and `11:00–12:00Z` on one room. Require exactly `2 × 201`, `0 × 409`, and `0 × 500`.
4. **Duplicate parent DELETE:** Create one upcoming booking through the live API, then simultaneously issue two identical `DELETE /v1/bookings/{id}` calls. Require exactly `1 × 204`, `1 × 409`, and `0 × 500`; the `204` body must be empty and the `409` must be RFC 7807 and free of booker identity. Cancellation conflicts need not contain occupied windows.

### Phase E — Documentation and Final Workspace Validation

1. Execute every command shown in README exactly as documented, including the literal forms `docker compose up -d`, `dotnet run --project riva_BookingService`, `dotnet build`, and `dotnet test`. It is acceptable for an idempotent Compose command to report that the existing service is running. Do not claim execution for commands that were only inspected.
2. Extract every relative Markdown target in README and `docs/E2E-Verification.md` and assert local file existence. At minimum, links to the E2E document, Glossary, Exploratory Chat, Grilling Session, Improvements Roadmap, and ADRs `0001`–`0004` must resolve.
3. Review README against actual controllers, initializer, Compose settings, launch settings, ADRs, and observed responses. Remove contradictions, stale port `5000` instructions, unsupported AI claims, and incorrect pagination statements.
4. Confirm the final diff contains only the three permitted files and that no temporary harness, response dump, test, or script remains in the repository.

## Tester Red / Implementation Guidance

No new committed automated test files are required or permitted for this documentation-only diff. `tester_red` may establish Red with temporary/read-only shell checks that initially fail because:

- `launchSettings.json` does not yet contain `http://localhost:5050`;
- README lacks the required commands, sections, route entries, AI roles, and documentation links; and
- `docs/E2E-Verification.md` does not yet exist or lacks the required numbered evidence fields.

Keep those checks outside the committed diff. Green requires the three deliverables plus all live and automated execution evidence above; shell presence checks alone are not sufficient.

## Acceptance Criteria

- Literal startup works on port `5050` on a fresh Compose volume and on API-only restart, with correct room pagination and 15 users both times.
- Build and full test execution pass with zero warnings/errors; all three concurrency-only runs pass 13/13.
- All ten routes, Swagger, required `200`/`201 + Location`/both `204` paths, five `400` cases, three `404` entity cases, and privacy-safe `409` behavior are actually exercised live and logged.
- All four live concurrency scenarios produce their exact required histograms and privacy outcomes.
- README satisfies every documentation topic, every command works, and every relative documentation link resolves.
- `docs/E2E-Verification.md` has complete observed evidence and an accurate pass/fail summary with zero unresolved failures.
- The final diff is limited to the three authorized files and complies with all Target Workspace instructions.
