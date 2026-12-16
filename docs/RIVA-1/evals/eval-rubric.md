# Eval Rubric

## Evaluation standard

Evaluate the submitted workspace independently against RIVA-1, the ADRs, and observable PostgreSQL behavior. Do not infer correctness from file names, test names, or a green suite alone. Inspect the actual schema, initializer, seed definitions, fixture lifecycle, and SQL assertions. Later-ticket HTTP/domain functionality is neither required nor a substitute for missing foundation work.

**Approval requires at least 90/100 and satisfaction of every critical gate.** A critical failure cannot be offset by points elsewhere.

## Critical gates

1. `RivaBooking.sln` builds under .NET 10 and the complete automated suite runs successfully against real PostgreSQL without skipped or mocked constraint verification.
2. `booking_slots` has the required partial half-open GiST exclusion constraint; `bookings` has no GiST time-overlap exclusion.
3. Repeated initialization on a fresh schema is successful, deterministic, non-duplicating, and yields exactly five rooms and 15 active users.
4. Every required overlap, allowed-write, check-constraint, foreign-key, and cancel/rebook behavior is genuinely exercised. Empty discovery, swallowed errors, arbitrary-exception assertions, or unconditional passes do not count.
5. The external-database override performs no destructive cleanup outside a uniquely generated fixture-owned schema.

## Scored criteria — 100 points

### 1. Solution deliverables and build health — 10 points

- **4 points:** Traditional `RivaBooking.sln` exists and includes the correctly named service and test projects, both targeting `net10.0`; prescribed folder separation is present.
- **3 points:** `dotnet build RivaBooking.sln` completes without errors and without avoidable template/sample remnants.
- **3 points:** Dependencies align with the architecture: Web SDK, Npgsql, Dapper, xUnit, and Testcontainers.PostgreSql; no ORM/migration stack or premature API-test framework is introduced.

### 2. Compose, configuration, DI, and actual startup initialization — 15 points

- **4 points:** Compose runs plain `postgres:16-alpine` with the specified local database, credentials, port, persistent volume, health check, and no initdb schema/seed mount.
- **3 points:** `ConnectionStrings:BookingDatabase` matches Compose and `ConnectionStrings__BookingDatabase` can override it through normal configuration; missing configuration fails clearly.
- **4 points:** Singleton `NpgsqlDataSource`, singleton `TimeProvider.System`, and scoped `IDatabaseInitializer`/`DatabaseInitializer` are correctly registered and constructor-injected.
- **4 points:** A normal application start awaits the initializer before serving. Cold start and a second start against the same Compose volume complete without duplicate-seed or already-exists errors. Absence of HTTP endpoints is acceptable at this stage.

### 3. Schema fidelity and ADR guardrails — 25 points

Independently inspect PostgreSQL catalogs or `\d+` output, not only C# source.

- **8 points:** All four tables exist with the exact required snake_case columns, UUID/date/timestamptz/boolean types, nullability, primary keys, room-name uniqueness, and active-user default.
- **5 points:** All required foreign keys exist, and both parent and slot ranges have `end > start` check constraints.
- **7 points:** The slot exclusion uses `room_id WITH =`, `tstzrange(slot_start_utc, slot_end_utc, '[)') WITH &&`, and `WHERE (cancelled_at_utc IS NULL)`. `btree_gist` is enabled.
- **3 points:** Occupancy is enforced only on `booking_slots`; there is no duplicate parent exclusion or unique time-window constraint that would prevent cancelled history.
- **2 points:** Schema and seed SQL live in the idempotent C# initializer, with inline constraints and no hidden Docker/EF migration path.

### 4. Seed fidelity and initializer idempotency — 15 points

- **5 points:** The five specified superhero room names and 15 specified single-first-name users are present with the exact stable GUID assignments and active flags.
- **5 points:** Consecutive initialization leaves counts, GUIDs, and names unchanged. `ON CONFLICT DO NOTHING` is used and runtime GUID generation or destructive reseeding is absent.
- **3 points:** Initialization is asynchronous, Dapper/Npgsql-based, cancellation-aware, and avoids intentionally committing partial setup on failure.
- **2 points:** Seed definitions have one production source of truth and the implementation remains focused and readable.

### 5. Direct PostgreSQL behavioral coverage — 25 points

Award these points only where the SQL itself distinguishes the required outcome and SQLSTATE.

- **9 points:** All six same-room overlaps produce `23P01`: exact, partial start, partial end, contained, wrapping, and one-minute overlap. Each shape is independent; one failed insert must not prevent subsequent shapes from running.
- **4 points:** Adjacent same-room `[)` intervals and identical windows on different rooms both persist successfully, with positive state/count confirmation.
- **4 points:** Zero-length and reversed ranges on both `bookings` and `booking_slots` produce `23514`, covering all four cases and the empty-range trap.
- **3 points:** Unknown booking `room_id` and unknown `booked_by_user_id` independently produce `23503`.
- **5 points:** Book → cancel → book → cancel → book succeeds on the same room/window, leaving two cancelled historical slots and one active third slot without hard deletion or uniqueness collisions.

### 6. Test fixture, standalone scripts, isolation, and maintainability — 10 points

- **3 points:** By default, one reusable fixture provisions and disposes an ephemeral Testcontainers PostgreSQL instance and initializes it before use; Compose is not a test prerequisite.
- **3 points:** `TEST_DB_CONNECTION_STRING` bypasses container creation, uses an isolated generated schema/search path, supports repeat runs, and cleans up only fixture-owned objects.
- **2 points:** All five SQL files are copied to output, discovered as a nonempty expected set, and executed intact against PostgreSQL with filename-rich failures. They contain no psql-only commands and roll back temporary DML.
- **2 points:** Shared tests are serialized where necessary, resources are reliably disposed, and failures are not silently ignored. Scripts are also credible for manual `psql -v ON_ERROR_STOP=1` execution against an initialized database.

## Independent verification guidance

Run `dotnet build RivaBooking.sln` and `dotnet test RivaBooking.sln` from the root with Docker available. Use `docker compose config` to validate Compose and, where practical, perform a cold/restart application smoke check against a fresh Compose volume. Manual SQL inspection can use the PostgreSQL container's client if host `psql` is unavailable.

Review at least one expected-failure `DO` block to confirm that an unexpected successful insert fails the script and that only the intended SQLSTATE is caught. Confirm that all script files are actually discovered. For override safety, inspect both setup and disposal for broad `DROP`, `TRUNCATE`, public-schema mutation, or database deletion.

Do not deduct points for missing RIVA-2 through RIVA-8 models, endpoints, middleware, HTTP factories, concurrency suites, or final README. Conversely, extra later-ticket code does not waive any RIVA-1 schema, safety, or behavioral requirement.
