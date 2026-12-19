# Frontend Grilling & Design Session — Riva Angular Clients

> **Source Inputs:** `docs/UI-requirements/Initial Requirements.rtf`, `docs/UI-requirements/v4-multi-room-timeline-drawer.html`, `docs/UI-requirements/v5-boutique-stay-finder.html`, live `.NET 10` backend contract (`docs/Coding-Requirements/Grilling-Session.md`, `docs/GLOSSARY.md`, `docs/adr/0001`–`0004`).  
> **Backend API Base:** `http://localhost:5050` (called directly from Angular via `API_BASE_URL` token; `riva_BookingService/appsettings.json` permits both `http://localhost:4200` and `http://localhost:4201` via CORS — no dev proxy).  
> **Scope:** Two separate Angular applications (`projects/resource-timeline` and `projects/riva-stays`) plus one shared `projects/booking-api` library inside a single Angular CLI multi-project workspace in `riva_client/`, plus Playwright E2E tests in `riva_test/BookingClientTest/`.  
> **Deferred Scope:** Air Fleet Dispatcher (`v7-fleet-charter-rental.html`) is explicitly paused/deferred for a future phase.

---

## Round 1 — Architecture, Data Access & Cross-App Behavior

### Q1 — App Packaging (`riva_client/`)
- **Decision:** Build **separate Angular client applications** inside one **Angular CLI Multi-Project Workspace** (`ng new --no-create-application`) in `riva_client/`:
  - `projects/booking-api/` — shared Angular library containing typed DTOs, RxJS `HttpClient` services for all `.NET` endpoints, UTC/15m/14d/90d validation helpers, RFC 7807 `ProblemDetails` / `409 Conflict` parsing, and a reusable native `<dialog>` two-tier Cancel component.
  - `projects/resource-timeline/` — **App 1** (`http://localhost:4200`, based on `v4-multi-room-timeline-drawer.html`).
  - `projects/riva-stays/` — **App 2** (`http://localhost:4201`, based on `v5-boutique-stay-finder.html`).
- **Rationale:** Proves that multiple independent industry frontends can operate simultaneously side-by-side against the exact same `.NET` booking engine without `3×` `node_modules` duplication and with zero backend CORS changes (via shared `proxy.conf.json`).

### Q2 — Active User Switcher & Occupancy Visibility
- **Decision (Option A):**
  - **Booking lists** (*Bookings* in Resource Timeline, *My Stays* in Riva Stays) display **only** bookings belonging to the user selected in the top dropdown (`GET /v1/users/{userId}/bookings`, plus `GET /v1/bookings/past?userId=...` when viewing Past).
  - **Availability surfaces** (timeline tracks, suite availability checks) show the active user's own bookings with full details + cancel actions, while rendering **other users' bookings as muted/anonymous "Occupied" blocks** (hiding booker identity and cancel controls) so rooms stay visibly blocked across all booked days and users cannot accidentally double-click an occupied slot.
  - Changing the active user in the header immediately refreshes all user-scoped lists and updates ownership styling on availability views.

### Q3 — Resource Timeline (`v4`) Ruler Density & Unique Rooms
- **Decision:**
  - Each room fetched from PostgreSQL (`GET /v1/rooms?page=1&pageSize=50`) appears **exactly once** on the left sticky column (zero duplicates).
  - Declutter the horizontal ruler by displaying **hourly labels (`00:00`, `01:00`, `02:00` ... `24:00`)** with subtle 30-minute tick marks and a spacious default 8-hour slider viewport (plus `Fit 24h` toggle), while **snapping all clicks, drags, and drawer time pickers to 15-minute UTC increments** (`:00`, `:15`, `:30`, `:45`).

### Q4 — Riva Stays (`v5`) Availability & "My Stays" Filtering
- **Decision:**
  - **Find a Stay** uses rooms exclusively from `GET /v1/rooms?page=1&pageSize=50` (never hardcoded) and renders a card **only when a room has at least one bookable 15-minute UTC slot open** on the selected day/range; rooms that are 100% booked are **not rendered as cards** (show a subtle unavailable count instead).
  - **My Stays** lists **only `InProgress` and `Upcoming` bookings** (`endUtc > nowUtc`) for the user selected in the top bar (fetched via `GET /v1/users/{userId}/bookings`), with an optional secondary toggle to inspect `Past` stays (`GET /v1/bookings/past?userId=...`).

### Q5 — Air Fleet Dispatcher (`v7`)
- **Decision:** **Paused / deferred** for now (`v7-fleet-charter-rental.html` remains archived under `docs/UI-requirements/` for future use).

### Q6 — Angular Stack, RxJS Observables, Guardrails & Testing
- **Decision:**
  - **Angular standalone components + RxJS Observables (`HttpClient`, `BehaviorSubject`, `switchMap`, `async` pipe) — NO Signals.**
  - **API-only data access:** Zero hardcoded rooms or users; all data fetched via `GET /v1/rooms?page=1&pageSize=50`, `GET /v1/users`, `GET /v1/bookings`, `GET /v1/users/{userId}/bookings`, `GET /v1/bookings/past`, `POST /v1/bookings`, `DELETE /v1/bookings/{id}`, and `DELETE /v1/bookings/{bookingId}/slots/{slotId}`.
  - **API-Driven Errors & Resilience:** All validation, overlap/conflict (`400`, `404`, `409`), and cancellation error messages must come **directly from the API's RFC 7807 `ProblemDetails` response** (`title`, `detail`, `conflicts`) — do not display frontend-generated overlap/validation error banners or block API submissions with client-invented error text (only use a fallback transport message when offline/`status === 0`). Keep `409 Conflict` rendering privacy-safe (no booker identity) and show a friendly retry banner on network/`5xx` errors.
  - **Testing:** Angular unit/component tests per project in `riva_client/` + cross-app Playwright E2E suite in `riva_test/BookingClientTest/`.

---

## Round 2 — Deep-Dive UX Decisions per Application

### App 1 — Resource Timeline (`projects/resource-timeline`, `:4200`)
- **R1 (Multi-Day Blocking & Cancellation):** Multi-day bookings block every covered UTC day on the timeline with a subtle multi-day indicator (e.g., `Day 2/3 · 00:00–24:00`). Clicking an active user's unstarted segment opens the two-tier native `<dialog>` (**Cancel Only This Day** vs. **Cancel Entire Booking**; full cancellation locked with clear explanation once `InProgress`).
- **R2 / R2-b (Now Marker, Past Shading & Drag Label):**
  - On Today's UTC date, draw a vertical **"Now (UTC)"** marker snapped to the current **15-minute mark** (`:00`, `:15`, `:30`, `:45`) and advance it only at each **15-minute boundary** (never continuously moving/jittering).
  - Shade elapsed past intervals (`<= nowUtc`) as muted and non-clickable.
  - Show the snapped 15-minute UTC range tooltip **only while actively clicking/dragging** (quiet on plain mouse hover).
- **R3 (Bookings Tab):** Scoped strictly to the active user; defaults to **Active (`InProgress` + `Upcoming`)** with a **Past** toggle (`GET /v1/bookings/past?userId=...`), displaying per-day slot badges (`Past`, `InProgress`, `Upcoming`) and individual **Cancel Day** actions on unstarted days.

### App 2 — Riva Stays (`projects/riva-stays`, `:4201`)
- **S1 / S1-S2b (Blank Default, Immediate Today Cards & Past Disabling):**
  - Check-in Date/Time and Check-out Date/Time default to **blank** on initial load, **while immediately displaying suite cards for all DB rooms that have at least one open 15-minute UTC slot remaining today (UTC)** (still omitting any room 100% booked for today). Once the user selects Check-in / Check-out dates, cards filter dynamically to that chosen range.
  - **Past dates are greyed out and unselectable** (`min` attribute / disabled past date cells); when Today is selected, **past UTC times (`<= nowUtc`) are disabled/unselectable**.
  - Quick presets (`Tonight`, `Weekend · 2 Nights`, `Day-Use · 4h`) remain available as one-click helpers, and 15-minute UTC time selectors are always accessible.
- **S2 / S1-S2b (Dynamic Cards for Partial/Full Availability):**
  - Every card is generated dynamically from DB rooms (deterministic visual styling from `roomName`, title `The <roomName> Suite`, subtle `room: <roomName>` badge).
  - A room card renders **if and only if at least one 15-minute UTC slot is open** for the selected day/range; if partially booked, the card displays its remaining open UTC window(s). **100%-booked rooms do not generate cards.**
- **S3 (No-Availability Recovery):** When all DB rooms are fully booked for the chosen dates, show a clear empty state with a 1-click **"Jump to Next Available Window"** button computed from live `GET /v1/bookings` data.

---

## Shared Understanding Summary (Locked)
1. **Workspace:** `riva_client/` multi-project Angular CLI workspace with `projects/booking-api`, `projects/resource-timeline` (`:4200`), and `projects/riva-stays` (`:4201`), calling `http://localhost:5050` directly via `API_BASE_URL` (no dev proxy; CORS allows `:4200` and `:4201`).
2. **State & HTTP:** Angular standalone components + **RxJS Observables** (`HttpClient`, `BehaviorSubject`, `switchMap`, `async` pipe) — **no Signals**.
3. **API-Only & Zero Hardcoding:** All rooms (`GET /v1/rooms?page=1&pageSize=50`), users (`GET /v1/users`), and bookings come strictly from the `.NET` API.
4. **Modern Web Standards:** Native `<dialog>` (`showModal()`, `closedby="any"` + pointerdown/pointerup fallback, `overscroll-behavior: contain`, no redundant `role="dialog"`/`aria-modal`), semantic HTML, zero inline event handlers, accessible focus & contrast.
5. **Delivery Plan:** 4 vertical-slice ClickUp tickets (`[RIVA-FE-1]` through `[RIVA-FE-4]`) delegated to Kimi via `run_harness.py`.
