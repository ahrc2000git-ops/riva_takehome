# Spec — RIVA-3 Reference Read Endpoints, Room Pagination, CORS, and HTTP Test Harness

## 1. Goal and Scope

Implement the reference lookup APIs through thin ASP.NET Core controllers, scoped services, and scoped Dapper repositories backed by the existing real PostgreSQL schema. Add configurable CORS support for the Angular client and establish the reusable HTTP integration-test infrastructure required by RIVA-4 through RIVA-7.

The pagination requirement in this Spec supersedes the ticket’s original unpaginated `GET /v1/rooms` wording. The five seeded rooms are distributed across pages; they are not all returned by the default request.

In scope:

- Paginated `GET /v1/rooms`.
- Unpaginated, active-only `GET /v1/users`.
- Reusable `RoomExistsAsync` and `GetActiveUserAsync` repository helpers.
- Configurable CORS with a safe Angular-development fallback.
- Reusable `BookingApiFactory` using the existing `PostgresFixture` and `FakeTimeProvider`.
- HTTP and repository integration tests against real PostgreSQL.
- Automatic Swagger discovery of the new endpoints and their contracts.

Out of scope:

- Authentication, user/room mutation endpoints, and Angular implementation.
- Booking creation, booking queries, cancellation, or concurrency work belonging to later tickets.
- Changes to existing tables, constraints, seeds, or the GiST exclusion constraint.

## 2. Paginated Rooms Contract

### Request

`GET /v1/rooms?page={page}&pageSize={pageSize}`

| Parameter | Required | Default | Rules |
|---|---:|---:|---|
| `page` | No | `1` | One-based page number; must be at least 1. |
| `pageSize` | No | `2` | Must be between 1 and 50 inclusive. |

Omitted parameters independently use their defaults. Valid values must not be silently clamped or normalized. Calculate the offset without 32-bit multiplication overflow, conceptually `(long)(page - 1) * pageSize`.

### Successful response

Return `200 OK` with a JSON object serialized from a reusable `PagedResponse<RoomResponse>` DTO. Its complete camelCase contract is:

| JSON field | C# type | Meaning |
|---|---|---|
| `items` | `IReadOnlyList<RoomResponse>` | Rooms on the requested page; always a JSON array, including when empty. |
| `page` | `int` | The requested one-based page number. |
| `pageSize` | `int` | The effective requested page size. |
| `totalCount` | `int` | Total number of room rows, independent of the requested page. |
| `totalPages` | `int` | `0` when `totalCount` is 0; otherwise the ceiling of `totalCount / pageSize`. |

Each item has exactly the existing `RoomResponse` contract: `roomId` and `roomName`. Do not wrap users in this DTO and do not return rooms as a top-level array.

Order every page by PostgreSQL `room_name ASC`. Retrieve the page with explicit parameterized `LIMIT`/`OFFSET` SQL and obtain `totalCount` with a real `COUNT(*)` query. Neither items nor metadata may be hard-coded from seed knowledge.

With the unmodified five-room seed and default `pageSize=2`, the required results are:

| Request | `items` in order | `page` | `pageSize` | `totalCount` | `totalPages` |
|---|---|---:|---:|---:|---:|
| `GET /v1/rooms` or `?page=1&pageSize=2` | Batman, Iron Man | 1 | 2 | 5 | 3 |
| `?page=2&pageSize=2` | Spider-Man, Superman | 2 | 2 | 5 | 3 |
| `?page=3&pageSize=2` | Wonder Woman | 3 | 2 | 5 | 3 |
| `?page=4&pageSize=2` | Empty array | 4 | 2 | 5 | 3 |

A page beyond `totalPages` is not an error and must not be redirected or clamped to the last page. It returns `200 OK`, an empty `items` array, the originally requested `page`, and accurate totals.

The deterministic room GUIDs must remain intact:

- Batman: `10000000-0000-0000-0000-000000000002`
- Iron Man: `10000000-0000-0000-0000-000000000001`
- Spider-Man: `10000000-0000-0000-0000-000000000005`
- Superman: `10000000-0000-0000-0000-000000000003`
- Wonder Woman: `10000000-0000-0000-0000-000000000004`

For example, `pageSize=50` is valid and returns all five seeded rooms on page 1 with `totalPages=1`.

### Pagination validation

The room service, not the controller, must throw `BookingValidationException` with a clear caller-facing message when:

- `page < 1`.
- `pageSize < 1`.
- `pageSize > 50`.

The existing global exception pipeline must convert this exception to `400 Bad Request` with `application/problem+json`, `title: Bad Request`, the validation message in `detail`, and the request path in `instance`. Controllers must not catch the exception or construct this error manually. Normal `[ApiController]` model-binding failures, such as a non-integer `page`, must also remain `400` ProblemDetails responses.

## 3. Active Users Contract

`GET /v1/users` remains unpaginated and takes no pagination parameters.

Return `200 OK` with a top-level JSON array containing every and only active user. Repository SQL must explicitly include `WHERE active = TRUE` and `ORDER BY name ASC`. Each element contains only `userId` and `name`; the domain `active` property is not exposed.

For an unchanged database, return exactly these 15 users in this order, retaining deterministic GUID suffixes `001` through `015` respectively:

1. Alice — `20000000-0000-0000-0000-000000000001`
2. Bob — `20000000-0000-0000-0000-000000000002`
3. Carol — `20000000-0000-0000-0000-000000000003`
4. David — `20000000-0000-0000-0000-000000000004`
5. Emma — `20000000-0000-0000-0000-000000000005`
6. Frank — `20000000-0000-0000-0000-000000000006`
7. Grace — `20000000-0000-0000-0000-000000000007`
8. Henry — `20000000-0000-0000-0000-000000000008`
9. Ivy — `20000000-0000-0000-0000-000000000009`
10. Jack — `20000000-0000-0000-0000-000000000010`
11. Karen — `20000000-0000-0000-0000-000000000011`
12. Liam — `20000000-0000-0000-0000-000000000012`
13. Maya — `20000000-0000-0000-0000-000000000013`
14. Noah — `20000000-0000-0000-0000-000000000014`
15. Olivia — `20000000-0000-0000-0000-000000000015`

If an additional user row has `active = FALSE`, it must be absent regardless of its alphabetical name. Existing seed initialization must not reactivate it.

## 4. Layering and Repository Interfaces

Add separate, interface-backed components following the existing namespaces and one-class-per-file convention:

- `RoomsController` and `UsersController` in `Controllers/`.
- `IRoomService`/`RoomService` and `IUserService`/`UserService`.
- `IRoomRepository`/`RoomRepository` and `IUserRepository`/`UserRepository` in `Repositories/`.
- Generic `PagedResponse<T>` in `Models/Dtos/`, reusing `RoomResponse` and `UserResponse`.

Controllers must use `[ApiController]`, expose the `/v1` route prefix, bind inputs, delegate to their service, and return the service result. They must contain no SQL, ordering, pagination arithmetic, validation rules, existence checks, or domain-to-DTO mapping.

Services own pagination validation, page metadata calculation, orchestration, and DTO mapping. Repositories own all SQL and return domain models or an internal page result containing domain items and total count. All services and repositories are registered as scoped; the existing `NpgsqlDataSource` and `TimeProvider` registrations remain singleton.

The service contracts must provide behavior equivalent to:

- `IRoomService.GetRoomsAsync(int page, int pageSize, CancellationToken cancellationToken = default)` returning `Task<PagedResponse<RoomResponse>>`.
- `IUserService.GetUsersAsync(CancellationToken cancellationToken = default)` returning an ordered read-only collection of `UserResponse`.

Lock the reusable repository helper signatures as follows:

- `IRoomRepository.RoomExistsAsync(Guid roomId, CancellationToken cancellationToken = default)` returning `Task<bool>`.
- `IUserRepository.GetActiveUserAsync(Guid userId, CancellationToken cancellationToken = default)` returning `Task<User?>`, where `User` is `RivaBookingService.Models.User`.

Helper behavior:

- `RoomExistsAsync` returns `true` for an existing room and `false` for an unknown ID.
- `GetActiveUserAsync` returns the user for an existing active ID and `null` for either an unknown or inactive ID.
- Missing/inactive rows are normal lookup outcomes, not exceptions. Actual database failures must not be disguised as `false` or `null`.
- Both helpers use parameterized SQL and are suitable for direct constructor/DI reuse by RIVA-4 and RIVA-5.

All queries must use explicit snake_case PostgreSQL SQL through Dapper and `NpgsqlDataSource`. Values, including limit, offset, and GUID predicates, must be parameters rather than interpolated SQL text. Use explicit column aliases where needed for Dapper mapping. Propagate cancellation tokens through asynchronous database calls.

Every new production file must begin with a comment explaining its purpose. Every method must have an explanatory comment covering its summary, inputs, and output. Keep implementations human-readable and avoid duplicating mapping or pagination logic across controllers and repositories.

## 5. CORS Configuration

Add this configuration shape to `riva_BookingService/appsettings.json`:

`Cors:AllowedOrigins` is a string array whose default configured value is `http://localhost:4200`. Standard .NET configuration overrides, including environment variables, must continue to work.

In `Program.cs`:

1. Read `Cors:AllowedOrigins` as `string[]`.
2. Ignore null/whitespace entries. If the section is missing, empty, or contains no usable origin, fall back to the single origin `http://localhost:4200`.
3. Register one named CORS policy using `WithOrigins` for the configured origins, `AllowAnyHeader`, and `AllowAnyMethod`.
4. Do not enable credentials and do not replace the explicit origin list with `AllowAnyOrigin`.
5. Add CORS middleware with that named policy before `MapControllers`, while retaining the existing exception-handler and Development Swagger setup.

An actual CORS preflight consisting of:

- `OPTIONS /v1/rooms`
- `Origin: http://localhost:4200`
- `Access-Control-Request-Method: GET`

must return `204 No Content` and `Access-Control-Allow-Origin: http://localhost:4200`. An untrusted origin must not receive an `Access-Control-Allow-Origin` header; CORS need not convert the request into a `403`.

## 6. Reusable HTTP Integration Harness

Add a compatible `Microsoft.AspNetCore.Mvc.Testing` package reference to `riva_test/BookingServiceTest/BookingServiceTest.csproj`.

Create a reusable `BookingApiFactory : WebApplicationFactory<Program>` that participates in the existing PostgreSQL collection/fixture arrangement. Before the first client starts the application, its service configuration must:

- Remove/replace the application’s `NpgsqlDataSource` registration with the singleton `PostgresFixture.DataSource` instance.
- Remove/replace `TimeProvider.System` with the factory’s `FakeTimeProvider`.
- Leave normal controller, repository, service, initializer, ProblemDetails, JSON, Swagger, and CORS registration intact.

The application’s startup `DatabaseInitializer` must consequently run against the fixture database, never the localhost connection string. The factory must not dispose the externally owned fixture data source.

Time semantics are locked as follows:

- Each `BookingApiFactory` owns one `FakeTimeProvider`, publicly exposed for later tests.
- Its initial UTC value is `2026-01-01T00:00:00Z`.
- The exposed fake and the `TimeProvider` resolved from application services are the same object.
- All clients created by that factory observe that same clock.
- Creating a client does not reset or advance time. Tests explicitly use `SetUtcNow` or `Advance` and must restore time when sharing a factory.

There is no automatic database reset between requests or tests. The existing nonparallel PostgreSQL collection remains the isolation boundary. Tests that mutate data must use non-seed GUIDs, avoid changing shared seed rows where possible, and clean up committed mutations in `finally` blocks. In particular, the inactive-user scenario must insert a new random/non-seed GUID with `active = FALSE`, commit it before the HTTP request, and delete it afterward; an uncommitted transaction on another connection is not sufficient.

The factory and fixture must remain general enough for RIVA-4 through RIVA-7 rather than embedding room/user response setup or endpoint-specific behavior.

## 7. Required Verification

Add meaningful xUnit coverage using the shared factory and real PostgreSQL for:

1. Default rooms response: exact envelope fields, two ordered items, camelCase names, and deterministic GUIDs.
2. Default-size pages 2 and 3, plus a page beyond the end with empty items and unchanged accurate metadata.
3. Custom valid `pageSize`, including the maximum 50, proving parameterized limit/offset and total-page calculation.
4. Every invalid numeric boundary (`page=0`, negative page, `pageSize=0`, negative page size, and `pageSize=51`) returning the required RFC 7807 `400` response.
5. The exact ordered 15-user response and its two camelCase properties per item.
6. Directly inserted inactive-user exclusion without changing the expected active count.
7. `RoomExistsAsync` true/false behavior and `GetActiveUserAsync` active/missing/inactive behavior.
8. The allowed-origin CORS preflight using both required headers; also verify an untrusted origin receives no allow-origin header.
9. Factory wiring proving application services use the fixture data source and exposed fake clock.

Retain all RIVA-1 and RIVA-2 checks. From the repository root, `dotnet build RivaBooking.sln` and `dotnet test RivaBooking.sln --nologo` must complete with no build errors, no failed tests, and no skipped or weakened existing tests. Swagger must discover both new controllers, including the room query parameters and paginated response schema, without adding another Swagger package.
