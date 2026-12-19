# Riva Meeting Room Booking — Agent Instructions

## Stack & Structure
- **Runtime:** .NET 10 (`net10.0`) single ASP.NET Core Web API in `riva_BookingService/` (`Controllers/`, `Exceptions/`, `Models/`, `Models/Dtos/`, `Infrastructure/`, `Repositories/`); xUnit integration tests in `riva_test/BookingServiceTest/`.
- **Data access:** `Npgsql` (`NpgsqlDataSource` singleton) + `Dapper` with explicit parameterized `snake_case` SQL; `PascalCase` C# models and `camelCase` JSON DTOs; scoped services and repositories.
- **Database & tests:** Real PostgreSQL via `Testcontainers.PostgreSql` (with optional `TEST_DB_CONNECTION_STRING` env override) and `FakeTimeProvider`; verify DB constraints directly with standalone `.sql` scripts in `riva_test/BookingServiceTest/SqlTests/`.

## Engineering Discipline (SOLID & DRY)
- **Thin controllers:** Controllers bind inputs and delegate all business rules to services; surface validation and domain errors as RFC 7807 `ProblemDetails` via `[ApiController]` and global `IExceptionHandler`.
- **Error handling & logging:** Wrap controller actions and service methods in `try/catch` blocks with injected `ILogger<T>` so domain errors (`LogWarning`) and unexpected failures (`LogError`) are logged with contextual parameters, then rethrow (`throw;`) so `GlobalExceptionHandler` / `UseExceptionHandler` communicates consistent RFC 7807 `ProblemDetails` to the frontend without swallowing exceptions.
- **SOLID design:** Separate validation (`BookingValidator`), UTC day-splitting (`BookingSlotSplitter`), orchestration (`BookingService`), SQL persistence (`BookingRepository`), and schema seeding (`DatabaseInitializer`) into focused, interface-backed classes wired through DI.
- **DRY design:** Centralize shared SQL projections, DTO mapping, UTC/15-minute validation, and PostgreSQL SQLSTATE translation (`23P01` → `409`, `23503` → `404`) in reusable helpers; share one Testcontainers + `WebApplicationFactory` fixture across integration tests.
- **Time & occupancy invariants:** Inject `TimeProvider` everywhere (`GetUtcNow()`); enforce non-overlapping occupancy strictly via the PostgreSQL GiST exclusion constraint on `booking_slots` only; keep `409 Conflict` payloads free of user identity (`bookedByUserId`, `bookedByUserName`).
- **Class convention** each class should be defined separately in its own file. Do not add multiple classes in the same file 
- **Comments** Add a comment at the start of the file explainig what the file/class is about. Also add a comment at the start of each method explaining providing a summary, input and output of each method 
- **coding convention** keep the implementation human readable and easy to understand 

## Context Pointers (Read Before Acting)
- **Domain vocabulary & lifecycle states:** Read `docs/GLOSSARY.md` before naming types, routes, DTOs, or statuses.
- **Finalized API contract, validation & edge cases:** Read `docs/Grilling-Session.md` (Shared Understanding Summary) before planning, writing tests, or implementing endpoints.
- **Architectural trade-offs & guardrails:** Read `docs/adr/0001-split-bookings-into-per-day-slots.md` through `0004-explicit-sql-and-idempotent-startup-initializer.md` before changing schema, concurrency, users, or startup SQL.
- **Ticket sequence & scope boundaries:** Read `docs/Task-Breakdown.md` when checking prerequisite tickets or deliverable boundaries.
- **Swagger:** Keep Swagger UI (`/swagger` & `/swagger/v1/swagger.json`) enabled in Development so endpoints can be tested manually. Do **not** add per-ticket Swagger/OpenAPI schema test suites — the single existing `SwaggerSmokeTests` `200 OK` check is sufficient.

## Frontend Stack & Angular Conventions (`riva_client/` & `riva_test/BookingClientTest/`)
- **Multi-project workspace (`ADR-0005`):** Single Angular CLI workspace in `riva_client/` containing shared library `projects/booking-api/` and two independent standalone applications: `projects/resource-timeline/` (`http://localhost:4200`) and `projects/riva-stays/` (`http://localhost:4201`), sharing `proxy.conf.json` (`/v1` → `http://localhost:5050`).
- **RxJS Observables only (no Signals):** Use Angular standalone components with RxJS Observables (`HttpClient`, `BehaviorSubject`, `switchMap`, `combineLatest`, `async` pipe). Do **not** use Angular Signals (`signal()`, `computed()`, `effect()`).
- **API-only data:** Never hardcode rooms or users; load exclusively from `GET /v1/rooms?page=1&pageSize=50`, `GET /v1/users`, and `/v1/bookings*` endpoints.
- **UTC, API-driven errors & privacy:** Format all API timestamps as uppercase trailing-`Z` UTC (`YYYY-MM-DDTHH:mm:00Z`). **All validation, overlap/conflict, and cancellation error messages must come directly from the API's RFC 7807 `ProblemDetails` response (`title`, `detail`, `conflicts`)** — do not generate frontend validation/overlap error banners or block `POST`/`DELETE` submissions with client-invented error messages (fall back to a generic transport message only when no HTTP response body exists, e.g. network offline). Surface `409 Conflict` occupied UTC windows without exposing booker identity; render other users' bookings on availability views as anonymous `"Occupied"` blocks.
- **Modern HTML & accessibility:** Use native `<dialog>` (`showModal()`, `closedby="any"` + pointerdown/pointerup fallback, `overscroll-behavior: contain`, no redundant `role="dialog"` or `aria-modal`), semantic HTML, and zero inline event handlers.
- **File, class & comment discipline:** One class/component/service/interface per `.ts` file, with a top-of-file summary comment and JSDoc comments on each method describing summary, inputs, and output.
- **Frontend test organization:** Keep Angular's standard `*.spec.ts` naming, and place all unit/component tests inside a dedicated `projects/<project>/src/tests/` folder (keeping `src/lib/` and `src/app/` strictly production code). Cross-app Playwright E2E tests live in `riva_test/BookingClientTest/`.
- **Frontend Context Pointers:** Read `docs/UI-requirements/Frontend-Grilling-Session.md`, `docs/adr/0005-angular-multi-project-rxjs-workspace.md`, and `docs/UI-requirements/Frontend-Task-Breakdown.md` before planning or implementing any frontend ticket.