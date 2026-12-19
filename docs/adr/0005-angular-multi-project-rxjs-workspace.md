# ADR-0005: Angular Multi-Project Workspace with RxJS Observables and Dev Proxy

- **Status:** Accepted
- **Date:** 2026-12-19
- **Context:** `riva_client/`, `riva_test/BookingClientTest/`, `docs/UI-requirements/Frontend-Grilling-Session.md`

## Context
The Riva `.NET 10` Booking API is domain-agnostic exclusive-resource booking infrastructure (15-minute UTC slots, multi-day splitting, PostgreSQL GiST overlap prevention, two-tier soft cancellation). To demonstrate that a single backend can power completely different industry experiences without API changes, we are building two distinct Angular applications:

1. **Resource Timeline** (`v4` UX — horizontal multi-room 24h UTC slider + live-preview slide-over drawer).
2. **Riva Stays** (`v5` UX — date-range hotel/accommodation availability finder + My Stays manager).
*(A third flavor, Air Fleet Dispatcher `v7`, is archived in `docs/UI-requirements/` and deferred for a later phase.)*

We also need a consistent, idiomatic Angular reactive architecture and zero-friction local execution against `http://localhost:5050` without altering the already-verified `.NET` backend CORS policy (which allows `http://localhost:4200`).

## Decision
1. **Single Angular CLI Multi-Project Workspace in `riva_client/`:**
   - Initialize an Angular CLI workspace (`ng new --no-create-application`) containing:
     - `projects/booking-api/` — shared Angular library owning typed DTOs matching `riva_BookingService` (`camelCase` JSON), RxJS `HttpClient` services for all booking/room/user endpoints, UTC/15-minute/14-day/90-day validation helpers, RFC 7807 `ProblemDetails` / `409 Conflict` parser, and a reusable native `<dialog>` two-tier Cancel component.
     - `projects/resource-timeline/` — independent Angular application served on `http://localhost:4200`.
     - `projects/riva-stays/` — independent Angular application served on `http://localhost:4201`.
   - Each application builds and runs independently with its own `main.ts`, `index.html`, styles, and tests while sharing one `package.json` and `node_modules/`.
2. **RxJS Observables Over Signals:**
   - Use **Angular standalone components + RxJS Observables** (`HttpClient`, `BehaviorSubject`, `switchMap`, `combineLatest`, `async` pipe, and `takeUntilDestroyed` / explicit teardown) as the sole reactive state mechanism.
   - Do **not** introduce Angular Signals (`signal()`, `computed()`, `effect()`) so all async HTTP loading, cancellation of stale in-flight requests via `switchMap`, and view bindings follow one consistent reactive paradigm.
3. **Direct API URLs via `API_BASE_URL` Token & Explicit CORS (No Dev Proxy):**
   - Expose an `API_BASE_URL` Angular `InjectionToken<string>` in `projects/booking-api/` defaulting to `'http://localhost:5050'` (normalized without trailing slash) so `RoomsApiService`, `UsersApiService`, and `BookingsApiService` call `http://localhost:5050/v1/...` directly without an Angular dev proxy (`proxy.conf.json` removed).
   - Permit both `http://localhost:4200` and `http://localhost:4201` in `riva_BookingService/appsettings.json` (`Cors:AllowedOrigins`) so both Angular applications can run simultaneously side-by-side against the live `.NET` backend directly from the browser.
4. **Modern HTML & Accessibility Discipline:**
   - All modals use native `<dialog>` (`showModal()`, `closedby="any"` with pointer outside-click fallback, `overscroll-behavior: contain`, no redundant `role="dialog"` / `aria-modal`).
   - All room and user lists are fetched dynamically from the API (`GET /v1/rooms?page=1&pageSize=50`, `GET /v1/users`) — never hardcoded.

## Consequences
- **Positive:**
  - Evaluators can run both apps side-by-side (`npm run start:timeline` & `npm run start:stays`), create a booking in one industry app, and immediately verify occupancy blocking and `409 Conflict` enforcement in the other.
  - Shared `booking-api` keeps HTTP contracts, UTC math, and RFC 7807 conflict parsing strictly DRY across apps while keeping each app's UX cleanly decoupled.
  - Adding Air Fleet (`v7`) later requires only `ng generate application air-fleet` wired to the existing `booking-api` library.
- **Negative / Trade-offs:**
  - Slightly more initial workspace setup (`angular.json` multi-project configuration and library build/path mapping) than a single-app SPA.
  - Developers must run `ng build booking-api` (or configure TypeScript path mapping to `projects/booking-api/src/public-api.ts`) cleanly for dev/test ergonomics; path mapping in `tsconfig.json` resolves this cleanly.
