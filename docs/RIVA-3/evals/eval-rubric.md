# Eval Rubric — RIVA-3 Reference APIs, Pagination, CORS, and Reusable HTTP Infrastructure

## Evaluation Standard

Evaluate the finished workspace independently against observable HTTP behavior, real PostgreSQL state, dependency-injection wiring, and source architecture. Do not infer correctness from test names, DTO names, or a green suite alone. Use independent HTTP requests, direct SQL probes, and DI resolution where useful.

Approval requires at least **90/100** and satisfaction of every critical gate. A critical failure cannot be offset by points elsewhere. Later booking endpoints are not required and cannot compensate for missing RIVA-3 behavior.

## Critical Gates

1. The complete .NET 10 solution builds and its full existing-plus-new suite passes against real PostgreSQL without disabling, skipping, or weakening earlier schema, SQL, validation, serialization, or middleware checks.
2. `GET /v1/rooms` is genuinely paginated: the default response contains only Batman and Iron Man, subsequent pages contain the specified items, out-of-range pages succeed with empty items, and count/metadata come from database queries rather than constants.
3. Invalid page boundaries produce RFC 7807 `400` responses through `BookingValidationException` and the existing global error pipeline; `GET /v1/users` returns only active users in exact alphabetical order.
4. Controllers are thin, services/repositories are scoped and interface-backed, all data access is explicit parameterized Dapper SQL, and both reusable lookup helpers exhibit their required missing/inactive behavior.
5. CORS is driven by `Cors:AllowedOrigins` with the required localhost fallback. A standards-compliant preflight receives the exact allowed-origin header, while an untrusted origin is not authorized by the policy.
6. `BookingApiFactory` starts the real application against `PostgresFixture.DataSource`, not localhost, and replaces the system clock with its exposed shared `FakeTimeProvider` before startup.

## Scored Criteria — 100 Points

### 1. Paginated Rooms End-to-End Behavior — 24 points

- **8 points:** Independent requests with default page size produce exactly `[Batman, Iron Man]`, `[Spider-Man, Superman]`, and `[Wonder Woman]` on pages 1, 2, and 3 respectively. Ordering is by `room_name ASC`, not insertion or GUID order.
- **5 points:** Page 4 and other pages beyond the end return `200 OK`, an actual empty JSON array, the requested page number, `totalCount=5`, and `totalPages=3`; no clamping, error, or repeated final page occurs.
- **4 points:** Every room has the correct deterministic GUID and only `roomId`/`roomName`. The envelope exposes exactly `items`, `page`, `pageSize`, `totalCount`, and `totalPages` in camelCase.
- **4 points:** Custom valid sizes and boundary size 50 calculate offsets and total pages correctly. Omitted parameters default independently to page 1 and size 2.
- **3 points:** Totals remain dynamic under a safe temporary direct-SQL room insertion/deletion probe; items and `COUNT(*)` reflect current PostgreSQL data rather than a cached seed snapshot.

### 2. Active Users Contract — 12 points

- **5 points:** The unchanged database yields exactly the 15 named users in Alice-through-Olivia alphabetical order with intact deterministic GUIDs.
- **3 points:** The response is an unpaginated top-level array; every element has only camelCase `userId` and `name`, with no `active`, pagination, or internal persistence fields.
- **4 points:** A committed, uniquely identified `active=FALSE` row inserted directly into PostgreSQL is excluded even when its name would sort first, while all 15 active seeds remain present. Restart/idempotent initialization does not reactivate it.

### 3. Pagination Validation and Error Fidelity — 8 points

- **4 points:** Page zero/negative values and page-size zero/negative/51 values each return `400`, rather than being clamped, treated as defaults, or causing a server error.
- **3 points:** Responses have `application/problem+json`, status/title `400`/`Bad Request`, useful detail, and the request path as instance. No stack trace or ad hoc controller error envelope is introduced.
- **1 point:** Source inspection confirms domain-range failures originate as `BookingValidationException` outside the controller and flow through the existing handler; malformed integer binding also remains a normal `400`.

### 4. Architecture, SQL, and Reusable Lookup Helpers — 18 points

- **4 points:** `RoomsController` and `UsersController` use `[ApiController]` and `/v1` routes and only bind/delegate/return. Validation, mapping, sorting, pagination arithmetic, and persistence are absent from controllers.
- **4 points:** Separate room/user services and repositories are interface-backed and registered scoped; the data source and time provider remain singleton. DTO mapping and response construction have clear ownership.
- **4 points:** Repositories use explicit snake_case Dapper SQL with parameters for GUIDs, `LIMIT`, and `OFFSET`; room ordering/count SQL and user `WHERE active = TRUE ORDER BY name ASC` are visible and no ORM/in-memory substitute appears.
- **4 points:** Independent DI-scoped helper probes show `RoomExistsAsync` returns true/false appropriately, while `GetActiveUserAsync` returns an active domain user and null for both unknown and inactive IDs. Ordinary misses do not throw and the locked signatures/cancellation support are present.
- **2 points:** One production class per file, clear file/method comments, readable mapping/calculation code, and no duplicated controller/repository business logic.

### 5. CORS Configuration and Middleware — 12 points

- **4 points:** `appsettings.json` contains a string-array `Cors:AllowedOrigins` value for `http://localhost:4200`; missing/empty/whitespace-only configuration falls back to that same single origin, and normal configuration overrides are not bypassed.
- **4 points:** `OPTIONS /v1/rooms` with both `Origin: http://localhost:4200` and `Access-Control-Request-Method: GET` returns `204` and exactly `Access-Control-Allow-Origin: http://localhost:4200`.
- **2 points:** A preflight from an untrusted origin receives no allow-origin header. The policy does not use wildcard origin or credentials.
- **2 points:** The named policy permits normal headers/methods and its middleware runs before controller mapping without displacing exception handling or Development Swagger.

### 6. Reusable HTTP/PostgreSQL/Fake-Time Harness — 16 points

- **3 points:** The test project references a compatible `Microsoft.AspNetCore.Mvc.Testing`, and `BookingApiFactory` is a real reusable `WebApplicationFactory<Program>` integrated with the existing shared PostgreSQL collection.
- **5 points:** Resolved application `NpgsqlDataSource` is the fixture instance and startup initialization targets that database. Replacement occurs before first-client startup, and the factory does not own/dispose the fixture’s data source.
- **4 points:** Resolved `TimeProvider` and the factory-exposed fake are the same instance, initially `2026-01-01T00:00:00Z`; multiple clients observe explicit `SetUtcNow`/`Advance` changes and client creation performs no hidden reset.
- **2 points:** The nonparallel collection and mutation cleanup/unique-ID approach prevent inactive-user and other committed probes from contaminating exact seed assertions.
- **2 points:** The harness contains no room/user-specific shortcuts and can be consumed unchanged by later booking, cancellation, and concurrency scenarios.

### 7. Build Health, Swagger, and Scope Discipline — 10 points

- **4 points:** `dotnet build RivaBooking.sln` and `dotnet test RivaBooking.sln --nologo` complete cleanly with substantive test discovery and no failures or skipped existing tests.
- **2 points:** Swagger is operational in Development and describes both reference endpoints, room query parameters, paginated room response, user response, and validation behavior without an unnecessary additional Swagger dependency.
- **2 points:** Existing schema, deterministic seeds, GiST constraints, JSON conventions, initializer behavior, and RIVA-2 components remain intact; no unrelated migration or booking-ticket implementation was introduced.
- **2 points:** Submitted verification inspects raw JSON metadata and error bodies, exercises multiple pages and invalid boundaries, checks actual inactive-row behavior, and uses the real application pipeline rather than mocks or tautological assertions.

## Independent Holdout Verification Guidance

From a clean checkout, run the full build/test commands, then issue raw HTTP requests independently of the submitted tests. Inspect the default room body to ensure it is an envelope with two items rather than the former five-item array. Traverse pages 1–4 and vary `pageSize`; inspect actual JSON property names and numeric metadata. Temporarily insert a uniquely named room to verify totals and ordering are database-driven, then remove it.

For users, insert a committed inactive row with a non-seed GUID and verify both its HTTP exclusion and `GetActiveUserAsync` null result. Resolve repositories from a fresh application scope for helper probes rather than invoking controller actions. For rooms, check both known and random GUIDs.

For CORS, send a genuine preflight containing both required headers and separately probe an untrusted origin. Where practical, host with the CORS section removed to verify the fallback instead of merely seeing localhost hard-coded in the default configuration.

Inspect service descriptors and resolved instances to prove scoped repositories/services, fixture-owned PostgreSQL, and shared fake time. Confirm no hidden per-client clock/database reset makes later ticket reuse misleading. Do not require RIVA-4 through RIVA-8 booking behavior, authentication, frontend code, or final README work.
