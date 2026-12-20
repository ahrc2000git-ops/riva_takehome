# Spec

## 1. Goal

Create the RIVA-1 foundation: a .NET 10 ASP.NET Core Web API solution, local PostgreSQL 16 Compose service, exact four-table schema, deterministic seed data, an idempotent startup `DatabaseInitializer`, and real PostgreSQL constraint verification through reusable xUnit/Testcontainers infrastructure and standalone SQL scripts.

The current workspace is documentation-only. This ticket creates the initial backend and backend-test projects; later-ticket domain and HTTP behavior must not be pulled into this work.

## 2. Required deliverables and project structure

Create at the repository root:

- `RivaBooking.sln`, in traditional `.sln` format, containing both projects.
- `riva_BookingService/RivaBookingService.csproj`.
- `riva_test/BookingServiceTest/BookingServiceTest.csproj`.
- `docker-compose.yml`.

The service project must:

- Use `Microsoft.NET.Sdk.Web` and target `net10.0`.
- Enable nullable reference types and implicit usings.
- Reference compatible stable versions of `Npgsql` and `Dapper`.
- Contain `Program.cs`, `appsettings.json`, `Repositories/IDatabaseInitializer.cs`, and `Repositories/DatabaseInitializer.cs`.
- Establish `Controllers/`, `Models/`, `Models/Dtos/`, `Infrastructure/`, and `Repositories/`. Empty future-ticket folders may use `.gitkeep` files if needed.
- Avoid template sample weather endpoints, models, and unrelated boilerplate.

The test project must:

- Target `net10.0`, be non-packable, and reference the service project.
- Use xUnit, `Microsoft.NET.Test.Sdk`, the Visual Studio xUnit runner, and `Testcontainers.PostgreSql`.
- Contain a reusable `PostgresFixture`, an xUnit collection definition that shares it, initializer verification, SQL-script execution infrastructure, and `SqlTests/*.sql`.
- Copy all `SqlTests/**/*.sql` files to the test output directory with at least `PreserveNewest` semantics so automatic execution uses the current scripts.

Both of these commands must succeed from the repository root under .NET 10:

```text
dotnet build RivaBooking.sln
dotnet test RivaBooking.sln
```

No EF Core, EF migrations, DbUp, Flyway, Docker initialization SQL, Angular work, or client-test work is in scope.

## 3. Local PostgreSQL and application configuration

### Compose

`docker-compose.yml` must define one plain PostgreSQL service named `postgres` using exactly `postgres:16-alpine`, with:

- Database: `riva_booking`.
- Username: `riva`.
- Password: `riva` as an explicitly local-development-only default.
- Host port mapping `5432:5432`.
- Named volume `riva_postgres_data` mounted at `/var/lib/postgresql/data`.
- A `pg_isready` health check targeting the configured user and database.
- No schema or seed files mounted into `docker-entrypoint-initdb.d`; C# owns initialization.

The API itself does not need a Compose service in this ticket.

### Application connection string

In `riva_BookingService/appsettings.json`, configure:

- Key: `ConnectionStrings:BookingDatabase`.
- Value: `Host=localhost;Port=5432;Database=riva_booking;Username=riva;Password=riva`.

Standard ASP.NET Core environment configuration must permit an override through `ConnectionStrings__BookingDatabase`. Startup must fail with a clear configuration error if the effective value is absent or blank rather than silently connecting to an unintended database.

`TEST_DB_CONNECTION_STRING` is exclusively the test-fixture override described below; it is not the application configuration key.

## 4. Dependency injection and startup behavior

`Program.cs` must register:

- One singleton `NpgsqlDataSource`, constructed from the effective `BookingDatabase` connection string.
- `TimeProvider.System` as the singleton `TimeProvider`.
- `IDatabaseInitializer` to `DatabaseInitializer`, using scoped lifetime consistent with repository/service conventions.

`DatabaseInitializer` must depend on the injected `NpgsqlDataSource`. Its public contract is:

```csharp
Task InitializeAsync(CancellationToken cancellationToken = default);
```

After building the application and before `app.RunAsync()`/blocking run, startup must create a DI scope, resolve `IDatabaseInitializer`, and await initialization. Thus a normal API process start creates the schema and seeds it without a separate migration command.

Initialization must be asynchronous end to end, honor cancellation where practical, and use Npgsql plus Dapper explicit SQL. Schema and seed statements should execute through one open connection and transaction so a failed initialization does not intentionally commit a partially seeded schema.

## 5. Database schema

The initializer must execute `CREATE EXTENSION IF NOT EXISTS btree_gist;` and create tables in dependency order with `CREATE TABLE IF NOT EXISTS`. Constraints must be inline in those table definitions. Names may be assigned to constraints for readable database errors, but the following columns, types, nullability, relationships, and semantics are mandatory.

### `rooms`

- `room_id UUID PRIMARY KEY`.
- `room_name TEXT NOT NULL UNIQUE`.

### `users`

- `user_id UUID PRIMARY KEY`.
- `name TEXT NOT NULL`.
- `active BOOLEAN NOT NULL DEFAULT TRUE`.

### `bookings`

- `booking_id UUID PRIMARY KEY`.
- `room_id UUID NOT NULL REFERENCES rooms(room_id)`.
- `booked_by_user_id UUID NOT NULL REFERENCES users(user_id)`.
- `booking_start_utc TIMESTAMPTZ NOT NULL`.
- `booking_end_utc TIMESTAMPTZ NOT NULL`.
- `created_at_utc TIMESTAMPTZ NOT NULL`.
- `cancelled_at_utc TIMESTAMPTZ NULL`.
- `CHECK (booking_end_utc > booking_start_utc)`.

There must be no GiST exclusion constraint on `bookings`.

### `booking_slots`

- `booking_slot_id UUID PRIMARY KEY`.
- `booking_id UUID NOT NULL REFERENCES bookings(booking_id)`.
- `room_id UUID NOT NULL REFERENCES rooms(room_id)`.
- `slot_date_utc DATE NOT NULL`.
- `slot_start_utc TIMESTAMPTZ NOT NULL`.
- `slot_end_utc TIMESTAMPTZ NOT NULL`.
- `cancelled_at_utc TIMESTAMPTZ NULL`.
- `CHECK (slot_end_utc > slot_start_utc)`.
- Exactly this occupancy rule, using a half-open range and partial predicate:

```sql
EXCLUDE USING gist (
    room_id WITH =,
    tstzrange(slot_start_utc, slot_end_utc, '[)') WITH &&
) WHERE (cancelled_at_utc IS NULL)
```

The exclusion constraint belongs only on `booking_slots`, which is the single source of truth for occupancy under ADR-0001 and ADR-0002. Do not add a parent-booking time exclusion, a unique time-window index, an application replacement for the database invariant, or a 15-minute database constraint. The one-minute SQL scenario intentionally bypasses later API validation.

## 6. Deterministic seed data

Keep the production seed definitions in one C# source of truth used by `DatabaseInitializer`. Seed with parameterized Dapper inserts and `INSERT ... ON CONFLICT DO NOTHING`; never generate GUIDs randomly at runtime, delete existing rows, or require Docker initialization scripts.

Use these exact five Marvel/DC superhero rooms:

| GUID | `room_name` |
|---|---|
| `10000000-0000-0000-0000-000000000001` | Iron Man |
| `10000000-0000-0000-0000-000000000002` | Batman |
| `10000000-0000-0000-0000-000000000003` | Superman |
| `10000000-0000-0000-0000-000000000004` | Wonder Woman |
| `10000000-0000-0000-0000-000000000005` | Spider-Man |

Use these exact 15 active, single-first-name users:

| GUID suffix under `20000000-0000-0000-0000-0000000000xx` | `name` |
|---|---|
| `001` | Alice |
| `002` | Bob |
| `003` | Carol |
| `004` | David |
| `005` | Emma |
| `006` | Frank |
| `007` | Grace |
| `008` | Henry |
| `009` | Ivy |
| `010` | Jack |
| `011` | Karen |
| `012` | Liam |
| `013` | Maya |
| `014` | Noah |
| `015` | Olivia |

For example, Alice's full GUID is `20000000-0000-0000-0000-000000000001`, and Olivia's is `20000000-0000-0000-0000-000000000015`. Explicitly seed `active = TRUE`, or rely on the declared default while verifying that every seeded row is active.

Repeated initialization must be non-destructive. On a fresh initialized schema, two consecutive calls must complete without errors and leave exactly five total rooms, 15 total users, 15 active users, unchanged names, and exactly the deterministic GUID set above.

## 7. `PostgresFixture` and test isolation

Implement one shared asynchronous xUnit collection fixture named `PostgresFixture`.

### Default path

When `TEST_DB_CONNECTION_STRING` is absent or whitespace:

- Start an ephemeral `postgres:16-alpine` container using `Testcontainers.PostgreSql`.
- Obtain its connection string after startup.
- Create/open the required Npgsql resources and run `DatabaseInitializer.InitializeAsync()` before any collection test executes.
- Dispose Npgsql resources and stop/dispose the container during fixture disposal.

Tests must not require `docker compose up` and must not use the local development database.

### External database override

When `TEST_DB_CONNECTION_STRING` has a value, do not start a container. The supplied role must have permission to create the extension, schemas, tables, and seed data.

To avoid destructive use of an arbitrary shared database:

- Generate a unique fixture-owned schema name for each fixture run.
- Create only that schema and run the initializer and all SQL with unqualified table names under a connection/search path that resolves to this schema and can still resolve a pre-existing extension in `public`.
- Never drop or truncate the database, `public`, pre-existing application tables, or other schemas.
- During disposal, drop only the exact generated schema owned by that fixture run, then dispose its data source. Do not attempt to drop a shared pre-existing extension.
- Repeat runs against the same override connection string must therefore begin with clean seed counts without deleting another run's data.

Use an xUnit collection with parallelization disabled for these shared-database tests. Standalone scripts must be transactional and roll back their own temporary booking data, making execution order-independent and preventing transient rows from affecting seed counts.

Fixture setup, script discovery, connection failures, and cleanup failures must surface clearly; no required verification may be silently skipped because Docker, an override, or a file is unavailable.

## 8. Standalone SQL script contract and xUnit runner

Create these files under `riva_test/BookingServiceTest/SqlTests/`:

1. `01_gist_overlap_shapes.sql`.
2. `02_allowed_non_overlapping_slots.sql`.
3. `03_check_constraints.sql`.
4. `04_foreign_keys.sql`.
5. `05_cancel_rebook.sql`.

Each script must:

- Be readable, self-contained after fixture/application initialization, and use the deterministic seeded room/user IDs.
- Contain standard PostgreSQL SQL only, with no psql-only metacommands.
- Wrap its temporary DML in `BEGIN`/`ROLLBACK`, so successful automated or manual execution leaves no booking data behind.
- Use PL/pgSQL `DO` blocks with nested exception blocks for expected failures. Each failing insert must catch only the intended PostgreSQL condition/SQLSTATE. An insert that unexpectedly succeeds, or fails with another SQLSTATE, must cause the script to fail rather than being swallowed.
- Use unique fixed test UUIDs where useful; rollback makes those IDs reusable on subsequent runs.

The xUnit runner must discover and execute every expected script through Npgsql/Dapper against the real fixture database. Pass each complete file as SQL rather than naively splitting on semicolons inside `DO` bodies. Failures must identify the script filename. Discovery must assert the expected nonempty file set so a missing output-copy rule cannot produce a false green run.

The same scripts must be suitable for manual execution, for example with `psql -v ON_ERROR_STOP=1 -f <script>` against an initialized database. Host `psql` is not required for `dotnet test`.

## 9. Required database behavior and verification

Use a fixed UTC date and valid parent booking/user references. All occupancy probes operate directly on `booking_slots`.

### A. Idempotent startup

`DatabaseInitializerTests` must invoke `InitializeAsync()` twice consecutively, snapshotting seeded state between/after calls. Verify:

- Both calls succeed.
- Exactly five rooms and 15 users exist, all 15 users active.
- The exact room/user GUID and name sets match Section 6.
- The second snapshot is identical to the first, proving no duplication or regeneration.

### B. GiST exclusion: SQLSTATE `23P01`

With an active baseline slot for one room at `10:00–11:00Z`, `01_gist_overlap_shapes.sql` must independently prove rejection of all six inserts on the same room:

1. Exact match: `10:00–11:00Z`.
2. Partial start overlap: `09:30–10:30Z`.
3. Partial end overlap: `10:30–11:30Z`.
4. Contained inside: `10:15–10:45Z`.
5. Wrapping around: `09:00–12:00Z`.
6. One-minute overlap: `10:59–11:59Z`.

Each case must specifically verify `23P01`; merely expecting an arbitrary exception is insufficient.

### C. Allowed non-overlapping writes

`02_allowed_non_overlapping_slots.sql` must prove:

- Same room, adjacent half-open intervals `10:00–11:00Z` and `11:00–12:00Z` both insert successfully.
- Two different rooms with the identical `10:00–11:00Z` window both insert successfully.

Include row-count/state assertions so an unnoticed no-op cannot be treated as success.

### D. Check constraints: SQLSTATE `23514`

`03_check_constraints.sql` must prove all four cases:

- `bookings`: zero-length `10:00–10:00Z` is rejected.
- `bookings`: reversed `11:00–10:00Z` is rejected.
- `booking_slots`: zero-length `10:00–10:00Z` is rejected using otherwise-valid references.
- `booking_slots`: reversed `11:00–10:00Z` is rejected using otherwise-valid references.

The zero-length cases specifically guard against PostgreSQL's empty-`tstzrange` behavior. Each case must specifically verify `23514`.

### E. Foreign keys: SQLSTATE `23503`

`04_foreign_keys.sql` must prove, independently:

- A `bookings` insert with an unknown `room_id` and valid seeded user is rejected with `23503`.
- A `bookings` insert with a valid seeded room and unknown `booked_by_user_id` is rejected with `23503`.

### F. Partial exclusion and repeated cancellation

`05_cancel_rebook.sql` must perform two complete cycles on the exact same room and `10:00–11:00Z` window:

1. Insert booking/slot 1 successfully.
2. Soft-cancel slot 1 by setting `cancelled_at_utc`; soft-cancel its parent as well for domain-consistent audit data.
3. Insert booking/slot 2 with the same window successfully.
4. Soft-cancel slot 2 and its parent.
5. Insert booking/slot 3 with the same window successfully.

Assert that three historical slots remain, exactly two are cancelled, exactly one is active, and the active slot is the third insertion. No rows are hard-deleted. The script then rolls back its temporary data.

## 10. Scope boundaries and quality constraints

Do not implement in RIVA-1:

- `Room`, `User`, `Booking`, or `BookingSlot` C# domain models, DTOs, lifecycle status computation, or booking validators/splitters.
- Any `/v1` controller endpoint, CORS contract, `ProblemDetails` pipeline, booking service/repository, cancellation behavior, HTTP integration factory, or concurrency request suite.
- `WebApplicationFactory`, `FakeTimeProvider`, Angular files, or RIVA-8 README documentation.

Keep the initializer focused on schema and seed setup, the fixture focused on PostgreSQL lifecycle/isolation, and the SQL runner focused on discovery/execution. Use explicit snake_case SQL and asynchronous APIs. Do not weaken constraints, catch-all suppress script errors, replace PostgreSQL with an in-memory fake, or make tests conditional on a developer manually starting Compose.
