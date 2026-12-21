# Riva Meeting Room Booking Backend

## Overview and Quickstart

Riva is a **.NET 10 ASP.NET Core Web API** backed by **PostgreSQL 16**, using **Npgsql and Dapper** with explicit, parameterized SQL. It manages seeded meeting rooms and users, multi-day bookings, cancellation, and database-enforced overlap prevention.

### Prerequisites

- .NET 10 SDK
- Docker with Compose
- For the Angular apps and Playwright tests only: **Node.js 22.22.3+, 24.15.0+, or 26.0.0+** with npm (see [Frontend Prerequisites](#frontend-prerequisites))
- Optional for manual verification: `curl` and `jq`

Run all commands from the **repository root**.

Start PostgreSQL, then run the API:

```sh
docker compose up -d
```

```sh
dotnet run --project riva_BookingService
```

Start PostgreSQL **before** the API. If it is still starting, startup schema initialization retries transient connection failures (up to 10 attempts, 2 seconds apart, logging each retry) and then fails with the last error; non-transient failures such as bad credentials fail immediately. `docker compose up -d` alone does not wait for the healthcheck, so prefer this health-waiting alternative before starting the API:

```sh
docker compose up -d --wait
```

The API listens at **http://localhost:5050**. In Development, Swagger UI is at **http://localhost:5050/swagger** (which redirects to the UI page), and the v1 OpenAPI document is at **http://localhost:5050/swagger/v1/swagger.json**. Compose publishes PostgreSQL on **localhost:5440** (container port 5432).

Build and test with:

```sh
dotnet build
```

```sh
dotnet test
```

Testcontainers automatically provisions an isolated PostgreSQL 16 instance for `dotnet test`. Setting the existing `TEST_DB_CONNECTION_STRING` environment variable overrides that database selection and uses a unique, fixture-owned test schema. Both modes keep tests isolated from the manual Compose data: neither mode shares or modifies it.

The following reset is **destructive to the disposable local Compose data only**; it removes the `riva_postgres_data` Compose volume and recreates the service:

```sh
docker compose down -v && docker compose up -d --wait
```

The reviewer-oriented live execution record (captured on 2026-12-17; see its note on later changes), including cold start, restart, seeded single-day/few-hours/midnight-crossing/multi-day verification, all 10 routes, error/privacy checks, and live 100-request concurrency checks, is in [docs/E2E-Verification.md](docs/E2E-Verification.md), backed by the reusable E2E booking seed script in [riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql](riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql).

## Frontend Quickstart (Two Angular Apps)

### Frontend Prerequisites

| Tool | Required version | Notes |
|---|---|---|
| Node.js | **22.22.3 or later 22.x**, **24.15.0 or later 24.x**, or **26.0.0+** | Required by Angular CLI 22.3. Older versions, such as Node 22.15, fail with `The Angular CLI requires a minimum Node.js version`. Verified with Node 24.15.0. |
| npm | 11.x (ships with the Node versions above) | The workspace declares `npm@11.20.0`; the npm bundled with Node 24.15.0 (11.12.1) also works. |
| Angular | **22.3** (`@angular/core` 22.3.4, `@angular/cli` and `@angular/build` 22.3.2) | Installed **locally** by `npm install` and pinned by `package-lock.json`. Do **not** install Angular CLI globally; the npm scripts use the local CLI. |
| TypeScript / RxJS | 6.0.2 / 7.8.2 | Installed locally by `npm install`. |

Check your Node version first:

```sh
node -v
```

If it is below the minimum, install a supported version. A version manager lets you switch without replacing a Node install that other projects need:

- **Windows** ([nvm-windows](https://github.com/coreybutler/nvm-windows/releases)): install it, open a new terminal, then:

  ```sh
  nvm install 24.15.0
  nvm use 24.15.0
  ```

  `nvm use` switches the Node version for the whole machine (it may need an administrator terminal). To use it only in the current PowerShell session instead, prepend it to `PATH`, for example `$env:Path = "$env:LOCALAPPDATA\nvm\v24.15.0;" + $env:Path`. The folder depends on where nvm-windows is installed.
- **macOS / Linux** ([nvm](https://github.com/nvm-sh/nvm#installing-and-updating)): install it, open a new terminal, then:

  ```sh
  nvm install 24.15.0
  nvm use 24.15.0
  ```

- **Without a version manager:** download the Node.js 24 LTS installer from [nodejs.org](https://nodejs.org/en/download). This replaces your system Node version.

Confirm with `node -v` (expect `v24.15.0` or another supported version) and `npm -v`. After `npm install` (below), `npx ng version` in `riva_client` shows the local Angular CLI 22.3.2.

### Run the Apps

Start the live API prerequisites from the repository root. The API must be available at **http://localhost:5050** before either Angular application is used:

```sh
docker compose up -d --wait
dotnet run --project riva_BookingService
```

Install the Angular workspace dependencies:

```sh
cd riva_client
npm install
```

Run the applications in two separate terminals from `riva_client` so both remain available simultaneously:

```sh
npm run start:timeline
```

Resource Timeline is served at **http://localhost:4200**.

```sh
npm run start:stays
```

Riva Stays is served at **http://localhost:4201**. Both applications call the API directly at **http://localhost:5050**; no Angular development proxy is used.

Run all Angular unit and component tests from `riva_client`:

```sh
npm run test:all
```

For the Playwright end-to-end suite, leave PostgreSQL, the API, and both Angular applications running, then use a separate terminal:

```sh
cd riva_test/BookingClientTest
npm install
npx playwright install chromium
npm test
```

The E2E suite uses real HTTP and the shared live PostgreSQL database, runs serially with one Chromium worker, and cleans up the bookings it creates. It does not start or mock any required service.

## Seed Data and Scope

Startup creates exactly these five superhero rooms: **Iron Man, Batman, Superman, Wonder Woman, and Spider-Man**. Room GUIDs are deterministic: `10000000-0000-0000-0000-000000000001` through `10000000-0000-0000-0000-000000000005`, respectively.

It also creates exactly 15 active, single-first-name users: **Alice, Bob, Carol, David, Emma, Frank, Grace, Henry, Ivy, Jack, Karen, Liam, Maya, Noah, and Olivia**. Their deterministic GUIDs are `20000000-0000-0000-0000-000000000001` through `20000000-0000-0000-0000-000000000015`, respectively.

The initializer uses idempotent schema creation and `INSERT ... ON CONFLICT DO NOTHING`, so an API-only restart does not duplicate reference data. See [ADR 0004](docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md).

Adding users, user management, and authentication are intentionally out of scope. Consequently, cancellation has **no caller-identity or ownership check**; any caller with an eligible booking ID can cancel it. This is not secure authorization. See [ADR 0003 — seeded users without authentication](docs/adr/0003-seeded-users-without-authentication.md) and the [domain glossary](docs/GLOSSARY.md).

## Concurrency Architecture and Trade-offs

A **Booking** is the parent reservation; a **BookingSlot** is its per-UTC-day occupancy unit. Multi-day bookings split at UTC midnight into ordered daily slots. This makes day-scoped reads and unstarted single-slot cancellation native operations. See the [glossary](docs/GLOSSARY.md) and [ADR 0001](docs/adr/0001-split-bookings-into-per-day-slots.md).

The authoritative non-overlap invariant is a **partial PostgreSQL GiST exclusion constraint on active `booking_slots`**. It combines room equality with overlap of half-open `tstzrange(slot_start_utc, slot_end_utc, '[)')` ranges. Half-open ranges permit adjacent bookings, while `WHERE (cancelled_at_utc IS NULL)` permits cancel-and-rebook without deleting audit rows. PostgreSQL enforces this across clients and API instances.

An in-process `SemaphoreSlim`, application queue, or cache cannot provide equivalent multi-instance correctness; a global application lock would also serialize unrelated rooms. Check-then-insert alone has a race between checking and committing. The room-scoped `FOR UPDATE` creation lock gives same-room multi-row GiST inserts one lock order, preventing multi-day deadlocks while unrelated rooms proceed independently; it does **not** replace the exclusion constraint.

Creation is a single SQL statement: it takes the room lock, checks the user, and writes the parent and all ordered daily slots atomically in one database round trip. Cancellation uses parent-row locking, guarded updates restricted to active rows, transactions, and last-active-slot parent rollup. `bookings` intentionally has **no duplicate GiST constraint**: active daily slots are the sole occupancy source of truth, so a second parent-range constraint would duplicate writes and enforcement and break single-day partial cancellation of multi-day bookings.

On creation conflict, SQLSTATE `23P01` causes rollback and translation to `409 Conflict`. Occupied windows are queried **after rollback on the same open connection**, avoiding a nested connection-pool checkout. The complete rationale and consequences are recorded in:

- [ADR 0001 — split bookings into per-day slots](docs/adr/0001-split-bookings-into-per-day-slots.md)
- [ADR 0002 — PostgreSQL GiST exclusion constraint for concurrency](docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md)
- [ADR 0003 — seeded users without authentication](docs/adr/0003-seeded-users-without-authentication.md)
- [ADR 0004 — explicit SQL and idempotent startup initializer](docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md)

## API Reference and Validation Contract

All booking list responses are unpaginated JSON arrays. Room lookup is the exception: it returns a paginated envelope.

| Method | Route | Success behavior and purpose |
|---|---|---|
| GET | `/v1/rooms` | `200`; paginated room envelope (`items`, paging metadata) |
| GET | `/v1/users` | `200`; unpaginated active-user array |
| GET | `/v1/bookings?date=YYYY-MM-DD&roomId={guid}` | `200`; active bookings with optional, combinable date/room filters |
| GET | `/v1/bookings/{id}` | `200`; persisted booking by ID, including cancelled state/slots when present |
| GET | `/v1/bookings/past?roomId={guid}&userId={guid}&date=YYYY-MM-DD` | `200`; past bookings with optional, combinable filters |
| POST | `/v1/bookings` | `201`; complete booking body and relative `Location: /v1/bookings/{id}` |
| DELETE | `/v1/bookings/{id}` | `204`; all-or-nothing upcoming-parent cancellation |
| DELETE | `/v1/bookings/{bookingId}/slots/{slotId}` | `204`; unstarted single-slot cancellation and possible last-slot parent rollup |
| GET | `/v1/rooms/{id}/bookings?date=YYYY-MM-DD` | `200`; active bookings for one room, optionally filtered by UTC date |
| GET | `/v1/users/{userId}/bookings` | `200`; active/upcoming bookings for one user |

Bare `GET /v1/rooms` defaults to `page=1&pageSize=2`; with current seed data it returns **two items**, `totalCount=5`, and `totalPages=3`. `pageSize=50` returns all five rooms. Page size is limited to 50. Invalid paging returns `400`, including `page < 1`, `pageSize < 1`, or `pageSize > 50`. A page beyond the available range returns `200` with empty `items`.

The small default page size deliberately demonstrates pagination with only five seeded rooms. Both Angular apps need every room at once (timeline rows and per-room availability), so they request `page=1&pageSize=50` and use only `items`; this assumes at most 50 rooms.

Creation requires strictly future timestamps. ISO-8601 values must end in uppercase `Z`, have zero seconds/fractional seconds, and align to `:00`, `:15`, `:30`, or `:45`. `+00:00`, offset-less values, non-UTC offsets, and off-grid values such as `:07` are rejected. Durations are half-open `[startUtc,endUtc)` ranges, with a **15-minute minimum and 14-day maximum**; multi-day bookings split at UTC midnight.

Domain and client errors use RFC 7807 `application/problem+json`. Contracted behavior includes `400` for malformed/invalid input and lifecycle validation, `404` for missing referenced/route entities, and `409` for occupancy or already-cancelled conflicts **where applicable to that route**; not every route supports every status.

A creation conflict (`409`) includes a readable detail and:

```json
{
  "conflicts": [
    { "startUtc": "2027-02-07T10:00:00Z", "endUtc": "2027-02-07T11:00:00Z" }
  ]
}
```

Conflict errors contain no `bookedByUserId`, `bookedByUserName`, booker GUID, or booker name. Booking read DTOs may include booker identity; the privacy restriction is specifically for conflict errors.

## Using AI

- **Gemini Neon:** grilling, domain modeling, architecture planning, two-axis code review, and orchestration of the custom Python `run_harness.py` TDD harness.
- **Kimi K3.1 Pro:** execution inside `run_harness.py` for each agent step—researcher, planner, tester, coder, and evaluator.

The repository records how outputs were checked and changed rather than treating generated output as self-certifying. Each harness cycle used executable tests in red/green cycles, independent evaluation against a held-out rubric, and Standards/Spec review axes. Examples of accepted hardening include extracting shared SQL/error-translation helpers, correcting validation and slot-boundary behavior, adding the room-scoped creation lock after a real multi-day deadlock race, and reusing the post-rollback connection for conflict reads. Rejected designs include application-only locking, queue/cache-based correctness, check-then-insert, and duplicate parent GiST enforcement. The supporting design and process evidence is in [docs/Coding-Requirements/Exploratory-Chat.md](docs/Coding-Requirements/Exploratory-Chat.md), [docs/Coding-Requirements/Grilling-Session.md](docs/Coding-Requirements/Grilling-Session.md), [docs/Dev_Riv1_Riv6_process.md](docs/Dev_Riv1_Riv6_process.md), [the RIVA-7 evaluation](docs/Development-Process-communication/RIVA-7/evals/evaluation.json), [docs/improvements/Improvements-Roadmap.md](docs/improvements/Improvements-Roadmap.md), and the ADRs linked above.

## What I'd Improve Next

- Replace startup-only schema creation with forward-only SQL migrations using **DbUp or Flyway**.
- Add **JWT/SSO authentication** and user/admin cancellation-ownership authorization.
- Support **room-level IANA timezones** for room-local presentation and scheduling rules.
- Extend pagination beyond the already-paginated rooms endpoint and add rate limiting.
- Add structured telemetry and observability, including metrics and distributed tracing.
- Add read-side caching for reference and booking reads, while writes continue directly to PostgreSQL. Use explicit invalidation and document bounded staleness; the database constraint remains authoritative even if cached booking reads are briefly stale.

These and other tracked ideas are detailed in the [Improvements Roadmap](docs/improvements/Improvements-Roadmap.md).
