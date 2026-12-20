# Frontend Task Breakdown — Riva Angular Clients (`[RIVA-FE-1]` – `[RIVA-FE-4]`)

> **Reference Docs:** `docs/UI-requirements/Frontend-Grilling-Session.md`, `docs/adr/0005-angular-multi-project-rxjs-workspace.md`, `docs/GLOSSARY.md`, `AGENTS.md`.  
> **HTML Design References:** `docs/UI-requirements/v4-multi-room-timeline-drawer.html` (Resource Timeline) and `docs/UI-requirements/v5-boutique-stay-finder.html` (Riva Stays).  
> **Backend API:** Live `.NET 10` API at `http://localhost:5050` (do NOT modify any backend C# files or backend tests).  
> **Deferred:** Air Fleet Dispatcher (`v7-fleet-charter-rental.html`) is intentionally excluded from this phase.

---

## `[RIVA-FE-1]` — Angular Multi-Project Workspace & Shared `booking-api` Library
> **ClickUp:** [`1k5uf05rg3e`](https://app.clickup.com/t/1k5uf05rg3e)

### Goal
Initialize the Angular CLI multi-project workspace in `riva_client/` and build the shared `projects/booking-api/` library (DTOs, RxJS `HttpClient` services, UTC/validation helpers, RFC 7807 `ProblemDetails` / `409 Conflict` parser, and reusable two-tier native `<dialog>` Cancel component) with full unit test coverage.

### Scope & Deliverables
1. **Workspace Scaffold (`riva_client/`):**
   - Angular CLI multi-project workspace (`ng new --no-create-application` / `angular.json`, strict TypeScript, local `@angular/cli` devDependency — no global `ng` required).
   - Shared `riva_client/proxy.conf.json` forwarding `/v1` → `http://localhost:5050` (`changeOrigin: true`, `secure: false`).
   - Convenience `package.json` scripts: `build:api`, `test:api`, `start:timeline`, `start:stays`, `build:all`, `test:all`.
2. **Shared Library (`projects/booking-api/`):**
   - **Models/DTOs** (one interface/type per file, matching exact `.NET` camelCase JSON contracts):
     - `RoomResponse`, `PagedResponse<T>`, `UserResponse`, `BookingResponse`, `BookingSlotResponse`, `CreateBookingRequest`, `BookingConflictWindow`, `BookingStatus`, `ApiProblemError`.
   - **RxJS Services** (Observables only — zero Signals, zero hardcoded rooms/users):
     - `RoomsApiService`: `getAllRooms()` → `GET /v1/rooms?page=1&pageSize=50` (returns `Observable<RoomResponse[]>`).
     - `UsersApiService`: `getActiveUsers()` → `GET /v1/users` (returns `Observable<UserResponse[]>`).
     - `BookingsApiService`:
       - `getActiveBookings(date?: string, roomId?: string)` → `GET /v1/bookings`
       - `getUserBookings(userId: string)` → `GET /v1/users/{userId}/bookings`
       - `getPastBookings(filters?: { roomId?: string; userId?: string; date?: string })` → `GET /v1/bookings/past`
       - `createBooking(request: CreateBookingRequest)` → `POST /v1/bookings`
       - `cancelBooking(bookingId: string)` → `DELETE /v1/bookings/{bookingId}`
       - `cancelBookingSlot(bookingId: string, slotId: string)` → `DELETE /v1/bookings/{bookingId}/slots/{slotId}`
     - `ActiveUserStoreService`: `BehaviorSubject`-backed active user selection (`activeUser$`, `users$`, `selectUser(userId)`).
   - **Pure Helpers (1 class/module per file, JSDoc on every method):**
     - `UtcTimeHelper`: format uppercase trailing-`Z` UTC ISO strings (`YYYY-MM-DDTHH:mm:00Z`), quarter-hour snapping (`:00/:15/:30/:45`), 15-minute Now-line floor calculation, duration formatting, half-open overlap checks, day-slot projection helpers.
     - `BookingValidationHelper`: client-side enforcement of `startUtc > nowUtc`, 15-min UTC grid, 15m–14d duration, and 90-day future horizon guardrail.
     - `ProblemDetailsErrorParser`: normalizes `HttpErrorResponse` (`400`, `404`, `409` with `conflicts: [{ startUtc, endUtc }]` privacy-safe UTC windows, and network/`5xx` retryable errors).
   - **Reusable Native `<dialog>` Cancel Component (`CancelBookingDialogComponent`):**
     - Uses native `<dialog>` with `showModal()`, `closedby="any"` + pointerdown/pointerup outside-click fallback, `overscroll-behavior: contain`, no redundant `role="dialog"`/`aria-modal`.
     - Implements two-tier cancellation rules: single-day `Upcoming` → **Cancel Booking**; multi-day `Upcoming` → **Cancel Only Selected Day** + **Cancel Entire Booking**; multi-day `InProgress` → **full cancellation disabled with explanation**, unstarted future day still cancellable; `Past` → read-only.

### Expected Outcome & Tests
- `npm run build:api` and `npm run test:api` pass cleanly (`0` errors, headless Chrome/Vitest/Karma).
- Unit tests verify: `GET /v1/rooms?page=1&pageSize=50` query params, all booking HTTP routes, `409` conflict array parsing (verifying zero user identity fields), `5xx`/network error classification, UTC formatting/quarter-hour/14d/90d boundary validation, and two-tier Cancel `<dialog>` state transitions.

---

## `[RIVA-FE-2]` — App 1: Resource Timeline (`projects/resource-timeline`, port `4200`)
> **ClickUp:** [`1k5uf05rg3f`](https://app.clickup.com/t/1k5uf05rg3f)

### Goal
Build the **Resource Timeline** Angular application (`projects/resource-timeline`, served on `http://localhost:4200` with `proxy.conf.json`) implementing the `v4` horizontal multi-room timeline + live-preview slide-over drawer live against the `.NET` API using RxJS Observables.

### Scope & Deliverables
0. **Test Folder Alignment (`AGENTS.md`):** Move the existing 8 `projects/booking-api/src/lib/*.spec.ts` files into `projects/booking-api/src/tests/*.spec.ts` (updating relative imports so `src/lib/` contains strictly production code and `npm run test:api` stays 100% green), and place all new `resource-timeline` unit/component tests under `projects/resource-timeline/src/tests/*.spec.ts`.
1. **Header & Navigation:**
   - Brand title (`Riva Workspace — Resource Timeline`), Active User dropdown (loaded from `UsersApiService` via `ActiveUserStoreService`), live UTC clock pill, and 2 views: `Timeline Board` and `Bookings`.
   - Friendly error/retry banner on API/network/`5xx` errors.
2. **Timeline Board (`v4` UX + Grilling Refinements):**
   - **Date Navigation:** 7-day horizontal UTC date strip (`‹ ... ›`) + native date jump input + room search filter + zoom toggle (`Slider` default 8-hour viewport vs. `Fit 24h`).
   - **Synchronized Multi-Room Horizontal Grid:**
     - Sticky left room column showing every room from PostgreSQL (`RoomsApiService`) **exactly once** (zero duplicates, zero hardcoded names).
     - Single shared 24-hour UTC horizontal ruler with **hourly labels (`00:00`, `01:00`, ... `24:00`)** and subtle **30-minute tick marks** (uncluttered), paired with one synchronized horizontal scrubber slider + `‹`/`›` pan buttons underneath.
     - **Now (UTC) Marker:** On Today's UTC date, draw a vertical marker aligned to the current **15-minute mark** (`:00/:15/:30/:45`) updating only at each 15-minute boundary; shade elapsed past hours (`<= nowUtc`) as muted/non-clickable.
   - **Occupancy & Ownership Visibility (`Q2 Option A` + `R1`):**
     - Active user's own bookings render with full details, multi-day badge (`Day X/Y` when spanning multiple days), and clickable unstarted segments opening `CancelBookingDialogComponent`.
     - Other users' bookings render as muted, **anonymous `"Occupied"` blocks** (no booker name, no cancel button) blocking the room across every covered UTC day.
   - **Direct Manipulation & Live-Preview Slide-Over Drawer (`R2-b`):**
     - Clicking or click-and-dragging across open space snaps to **15-minute UTC increments**, clamping before booked/past intervals; displays the snapped UTC range tooltip **only while actively dragging** (quiet on plain hover).
     - Opens a **non-blocking right-hand Slide-Over Booking Drawer** (timeline remains visible on the left). Editing room/start/end date & time in the drawer renders a **live ghost highlight** on that room's timeline row (**green** when valid/open, **red** when overlapping).
     - Submitting calls `POST /v1/bookings`, refreshes live data on `201`, and displays structured `409 Conflict` UTC windows cleanly on overlap without closing the drawer.
3. **Bookings Tab (`R3`):**
   - Scoped strictly to the active user (`GET /v1/users/{userId}/bookings`), defaulting to **Active (`InProgress` + `Upcoming`)** with a **Past** toggle (`GET /v1/bookings/past?userId=...`).
   - Displays per-day slot chips (`Past`, `InProgress`, `Upcoming`) and triggers `CancelBookingDialogComponent` for individual unstarted days or full unstarted bookings; cancelling immediately refreshes both views.

### Expected Outcome & Tests
- `ng build resource-timeline` and `ng test resource-timeline --watch=false` pass with zero errors.
- Component/unit tests verify: unique DB room rows, hourly ruler + 15-min Now-marker alignment, active-user switch updating anonymous `"Occupied"` vs. owned blocks, drag-selection 15m snapping, live drawer ghost conflict detection, `POST /v1/bookings` + `409` banner, and Bookings tab Active/Past + two-tier cancellation.

---

## `[RIVA-FE-3]` — App 2: Riva Stays (`projects/riva-stays`, port `4201`)
> **ClickUp:** [`1k5uf05rg3g`](https://app.clickup.com/t/1k5uf05rg3g)

### Goal
Build the **Riva Stays** Angular application (`projects/riva-stays`, served on `http://localhost:4201`, calling `http://localhost:5050` directly via `booking-api`'s `API_BASE_URL` token — no dev proxy) implementing the `v5` boutique-stay date-range availability finder and My Stays manager live against the `.NET` API using RxJS Observables.

### Scope & Deliverables
1. **Header & Navigation:**
   - Brand title (`Riva Stays — Boutique Suites`), Active User dropdown (`ActiveUserStoreService`), UTC clock pill, and 2 views: `Find a Stay` and `My Stays`.
   - Friendly error/retry banner on API/network/`5xx` errors.
2. **Find a Stay (`S1`, `S2`, `S3`, `S1/S2-b`):**
   - **Blank Initial Inputs with Immediate Available Cards:** Check-in Date, Check-in Time (UTC), Check-out Date, and Check-out Time (UTC) start **blank** on initial load, **while immediately displaying suite cards for all DB rooms that have at least one open 15-minute UTC slot remaining today (UTC)** (still omitting any room 100% booked for today). Once the user enters Check-in / Check-out dates, cards filter dynamically to that chosen range.
   - **Past Disabling:** Past UTC dates are **greyed out and unselectable** (`min` attribute / disabled past dates); when Today is selected, past UTC times (`<= nowUtc`) are disabled/unselectable. Quick stay presets (`Tonight`, `Weekend · 2 Nights`, `Day-Use · 4h`) populate valid future UTC windows in one click; 15-minute UTC time selectors are always accessible.
   - **Dynamic DB Suite Cards (`S2`):**
     - Fetches rooms exclusively from `RoomsApiService` (`GET /v1/rooms?page=1&pageSize=50`) and active bookings from `GET /v1/bookings`.
     - Renders a card (`The <roomName> Suite` + subtle `room: <roomName>` badge + deterministic theme accent) **if and only if the room has at least one bookable 15-minute UTC slot open** for the selected day/range.
     - If a room is **100% booked** across the selected day/range, **do NOT render a card** (show a subtle count like *"1 room fully booked for these dates"*).
     - If a room is **partially booked**, display its remaining open UTC window(s) directly on the card so the user knows which slots are free.
   - **1-Click Reserve `<dialog>`:** Clicking **"Book Stay"** opens a native `<dialog>` pre-filled with the suite and selected (or first open) UTC window, calling `POST /v1/bookings` and displaying **all error responses (`400`, `404`, `409` with `conflicts`, `5xx`) directly from the API's RFC 7807 `ProblemDetails` payload** (no frontend-generated validation or overlap error banners).
   - **No-Availability Recovery (`S3`):** If all DB rooms are fully booked for the chosen dates, show an empty state with a 1-click **"Jump to Next Available Window"** button computed from live `GET /v1/bookings` data.
3. **My Stays (`Q4`):**
   - Lists **only `InProgress` and `Upcoming` bookings** (`endUtc > nowUtc`) for the active user selected in the top dropdown (`GET /v1/users/{userId}/bookings`), with an optional secondary toggle to view `Past` stays (`GET /v1/bookings/past?userId=...`).
   - Multi-day stays display each UTC day/night with **Drop This Night** (`DELETE /v1/bookings/{id}/slots/{slotId}`) and **Cancel Entire Stay** (`DELETE /v1/bookings/{id}`) via `CancelBookingDialogComponent` (enforcing the `InProgress` full-cancel lock).

### Expected Outcome & Tests
- `ng build riva-stays` and `ng test riva-stays --watch=false` pass with zero errors, with all unit/component tests placed in `projects/riva-stays/src/tests/*.spec.ts` (keeping `src/app/` strictly production code).
- Component/unit tests verify: blank initial date/time state + prompt, past date/time disabling, card generation for ≥ 1 open slot vs. complete omission for 100%-booked rooms, partial-day open window display, empty-state jump-to-next-available, Reserve `<dialog>` + `409` conflict handling, and My Stays Active-only default + Past toggle + two-tier cancel.

---

## `[RIVA-FE-4]` — Cross-App Playwright E2E Suite (`riva_test/BookingClientTest/`) & README Update
> **ClickUp:** [`1k5uf05rg3h`](https://app.clickup.com/t/1k5uf05rg3h)

### Goal
Create an automated Playwright E2E test suite in `riva_test/BookingClientTest/` that exercises **both live Angular apps** (`resource-timeline` on `:4200` and `riva-stays` on `:4201`) against the **live `.NET 10` API (`http://localhost:5050`) + PostgreSQL**, proving real end-to-end and cross-app concurrency/consistency behavior, and document frontend startup & test commands in `README.md`.

### Scope & Deliverables
0. **Riva Stays `Tonight` Preset Refinement (`projects/riva-stays/`):**
   - Update `StayPresets.tonight(nowUtc)` so clicking **Tonight** sets Check-in to the next bookable 15-minute UTC slot right now (`StayPresets.nextStart(nowUtc)`) and Check-out to **tomorrow at `12:00:00Z` (noon UTC)**, updating the corresponding `riva-stays` unit tests (`stay-search.spec.ts` / `app.component.spec.ts`).
1. **Playwright E2E Suite (`riva_test/BookingClientTest/`):**
   - Self-contained Node/Playwright project (`package.json`, `playwright.config.ts`, spec files) targeting `http://localhost:4200` (Resource Timeline) and `http://localhost:4201` (Riva Stays).
   - **Test Scenarios (against real API + PostgreSQL):**
     1. **API-Driven Boot:** Both apps load the exact 5 DB rooms and 15 active users from `/v1/rooms?page=1&pageSize=50` and `/v1/users` (zero duplicates, zero hardcoded extras).
     2. **Resource Timeline (`:4200`) E2E:** Drag/create a booking via slide-over drawer → persisted in DB → switch active user → booking appears as anonymous `"Occupied"` block and is hidden from the second user's Bookings tab → switch back → cancel via `<dialog>` → slot immediately re-opens.
     3. **Riva Stays (`:4201`) E2E:** Blank initial state → past dates unselectable → pick future dates → available suite cards render (100%-booked room omitted) → book multi-day stay → verify My Stays shows active stay → Drop-a-Night cancels single slot while remaining nights stay active → Cancel Entire Stay removes the rest.
     4. **Cross-App Live Sync & `409 Conflict` Proof:** Create a booking in **Riva Stays (`:4201`)** → open **Resource Timeline (`:4200`)** and verify that exact room/time is immediately blocked → attempt overlapping booking → verify privacy-safe `409 Conflict` banner renders with occupied UTC window and zero user identity → cancel in Resource Timeline → verify suite reappears as available in Riva Stays.
     5. **Cleanup:** Tests clean up any created bookings (or use isolated future test windows + API cleanup) so repeated runs are idempotent.
2. **Documentation (`README.md`):**
   - Add a concise **Frontend Quickstart (Two Angular Apps)** section documenting `npm install`, running `resource-timeline` (`:4200`) and `riva-stays` (`:4201`) simultaneously against `http://localhost:5050`, running Angular unit tests, and running Playwright E2E tests in `riva_test/BookingClientTest/`.

### Expected Outcome & Tests
- All Angular unit tests (`npm run test:all`) and Playwright E2E tests in `riva_test/BookingClientTest/` pass against the running `.NET` API + PostgreSQL.
- `README.md` commands verified end-to-end.
