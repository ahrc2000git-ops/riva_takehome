# Spec — RIVA-FE-3 Riva Stays

## 1. Goal and governing requirements

Deliver a new standalone Angular application at `riva_client/projects/riva-stays/`, served on `http://localhost:4201`, implementing the v5 boutique-stay finder and active-user-scoped My Stays manager against the live .NET API at `http://localhost:5050`.

The ticket, `docs/UI-requirements/Frontend-Grilling-Session.md`, ADR-0005, and `docs/GLOSSARY.md` govern behavior. `docs/UI-requirements/v5-boutique-stay-finder.html` supplies visual language only. Its hardcoded users/resources, fixed dates, client-side booking validation, mock occupancy, and entirely-conflict-free-room availability rule are superseded.

The application must:

- Use the existing `booking-api` public exports and direct absolute API URLs through `API_BASE_URL`; no Angular development proxy.
- Use Angular standalone components and RxJS Observables only, with no Angular Signals.
- Load every room, user, and booking from the API.
- Calculate availability from active, non-cancelled **BookingSlots**, using half-open intervals, rather than treating each parent's continuous range as occupied.
- Keep booking creation and cancellation errors API-authoritative and privacy-safe.

### Locked resolutions of previously open decisions

1. **Partial-card reservation prefill:** If the entire selected range is open for a room, prefill that full range. Otherwise prefill the earliest displayed bookable open interval for that room. Do not deliberately prefill an occupied range to provoke a `409`.
2. **Jump semantics:** Find the globally earliest conflict-free window of the **same duration as the selected range** across all API rooms, searching in 15-minute increments. Resolve equal-time ties by original API room order.
3. **Dynamic presets:** Use the exact UTC rules in section 7. No prototype dates or fixed seed data may be copied.
4. **Ninety-day horizon:** This is a finder/search and next-window-search constraint only. It must not become a frontend booking-creation error or prevent a structurally complete Reserve submission from reaching `POST /v1/bookings`.
5. **Cancellation wording:** My Stays entry actions use `Drop This Night` and `Cancel Entire Stay`. Reuse the existing shared cancellation component unchanged where practical; its generic internal confirmation labels such as `Cancel Only Selected Day` and `Cancel Entire Booking` are acceptable.

## 2. Scope boundaries

### In scope

- Complete Riva Stays application bootstrap, production source, styles, build/serve/test configuration, and startup script.
- Find a Stay search controls, presets, suite availability cards, native Reserve dialog, no-availability recovery, and API error handling.
- My Stays Active/Past views, active-user switching, multi-day/night presentation, and two-tier cancellation through `CancelBookingDialogComponent`.
- Focused app-owned availability, search, clock, and reactive state logic.
- All Riva Stays unit/component tests under `projects/riva-stays/src/tests/`.
- Workspace scripts so aggregate builds/tests include Riva Stays without regressing `booking-api` or `resource-timeline`.

### Out of scope

- Any backend C# file, backend test, SQL/schema, API behavior, or backend configuration change. CORS already permits port 4201.
- Resource Timeline behavior changes, Air Fleet Dispatcher, FE-4 Playwright tests, README quickstart work, authentication, persistent user selection, polling, websockets, or new backend endpoints.
- Duplicating shared DTOs, API endpoint construction, active-user storage, UTC helpers, validation helpers, ProblemDetails parsing, or cancellation-dialog internals.
- Per-ticket Swagger/OpenAPI tests.

The existing shared library is sufficient. Shared-library changes are not expected; app-specific availability mathematics belong in Riva Stays, not in a parallel HTTP or cancellation implementation.

## 3. Workspace, bootstrap, and file organization

1. Register `riva-stays` as an Angular application in `riva_client/angular.json`, with:
   - `projects/riva-stays/src/main.ts` and standalone bootstrap.
   - `index.html`, global `styles.css`, and application configuration providing `HttpClient`.
   - Strict `tsconfig.app.json` and `tsconfig.spec.json`, extending the workspace strict configuration.
   - `@angular/build:application` build, `@angular/build:dev-server` serve, and `@angular/build:unit-test` test targets.
   - A test setup file reusing the existing native-dialog shim from `booking-api/src/test-setup.ts`.
2. Add this exact package script behavior:
   - `start:stays`: `ng serve riva-stays --port 4201`.
   - `build:all`: build `booking-api`, `resource-timeline`, and `riva-stays` in that order.
   - `test:all`: run `booking-api`, `resource-timeline`, and `riva-stays` tests with watch mode disabled.
   - Preserve the existing independent library and Resource Timeline commands.
3. Do not add `proxyConfig`, `--proxy-config`, or `proxy.conf.json`. Shared services must continue issuing absolute URLs based on the root-provided `API_BASE_URL` default of `http://localhost:5050`.
4. Keep `src/app/` strictly production code. Put every new spec in `src/tests/*.spec.ts`; nested folders beneath `src/tests/` are acceptable if useful.
5. Follow one class/component/service/interface/type per file, a top-of-file summary comment, JSDoc on every method describing summary/input/output, strict templates, readable code, and explicit subscription teardown or `takeUntilDestroyed`.
6. No new dependency is required. Prefer native controls and the established Angular/RxJS stack over introducing a forms, UI, date, or state-management package.

## 4. Application architecture and reactive state

Use focused responsibilities rather than one monolithic component:

- An injectable deterministic UTC clock for the header, past-time disabling, lifecycle derivation, and search horizon. Direct system-clock reads must be centralized there; tests must be able to supply a fixed `nowUtc`.
- App-specific pure availability/search logic for clipping, merging, subtracting, and formatting intervals, selecting reservation defaults, presets, and next-window search.
- Observable-backed My Stays state using `combineLatest` and `switchMap`, or an equivalent mechanism that cancels stale requests when the active user or Active/Past mode changes.
- Standalone components for the shell/finder, suite cards or finder results as useful, Reserve dialog, and My Stays presentation. Exact filenames are flexible, but responsibilities must remain understandable and independently testable.

Load and store data as follows:

- Users: `ActiveUserStoreService.loadUsers()`, its `users$`, `activeUser$`, automatic first-user selection, `selectUser(userId)`, and retry support.
- Rooms: `RoomsApiService.getAllRooms()` only, producing `GET /v1/rooms?page=1&pageSize=50`.
- Finder occupancy and next-window calculations: `BookingsApiService.getActiveBookings()` with **no `date` and no `roomId` filter**. A date-filtered response cannot support arbitrary ranges or future jump calculations.
- Active My Stays: `getUserBookings(activeUserId)`.
- Past My Stays: `getPastBookings({ userId: activeUserId })`.
- Creation and both DELETE operations: the corresponding shared `BookingsApiService` methods and, for deletion, the shared cancellation component.

Changing active user must immediately replace My Stays content and must not change underlying suite availability. A slow response for a previous user or mode must never overwrite the current view.

Successful creation, night cancellation, or full-stay cancellation must refresh both unfiltered finder occupancy and the current user-scoped My Stays data, even if one view is temporarily hidden. No background polling requirement is added.

## 5. Header, navigation, clock, and load failures

Render:

- Brand title exactly `Riva Stays — Boutique Suites`.
- An accessible `Active User` dropdown populated only from `ActiveUserStoreService`.
- A live UTC clock pill with an accessible current-UTC-time label.
- Exactly two primary views, `Find a Stay` and `My Stays`, with keyboard-operable controls and clear selected state.

Normalize HTTP failures with `ProblemDetailsErrorParser`. Users, rooms, finder occupancy, and My Stays load failures must not be swallowed:

- Show a friendly accessible error/retry banner for API, offline, and `5xx` loading failures.
- Preserve exact nonempty API `title` and `detail` when supplied.
- Retry must reissue the failed operation or a clearly defined refresh of all failed load categories without a page reload.
- Clear stale load errors on a successful retry/new load.

Reserve and cancellation failures remain near their owning dialog rather than being silently converted into generic finder validation messages.

## 6. Initial finder state and UTC input constraints

On initial load, all four finder controls must be blank:

- Check-in Date
- Check-in Time (UTC)
- Check-out Date
- Check-out Time (UTC)

Before a complete eligible range exists, show the exact clean prompt:

`Select Check-in and Check-out dates (UTC) to view available suites`

Do not render suite availability cards, a fully-booked count, or the jump empty state merely from the initial blank controls. Background API loading may occur, but it must not invent a default date range.

### Date/time behavior

- Use UTC calendar fields throughout, independent of browser locale/timezone.
- Native date controls have a minimum of the current UTC date; past dates are visibly muted by the native control where supported and cannot be selected. Programmatically supplied past/incomplete values must not produce availability results.
- Provide accessible 15-minute time choices (`00:00` through `23:45`) using selects or an equivalent control that supports individually disabled options. Labels must identify UTC.
- For either date control set to today UTC, disable every time option whose corresponding instant is `<= nowUtc`. At exactly 10:00, 10:00 is disabled; at 10:07, 10:00 is disabled and 10:15 is eligible.
- On future UTC dates, all 15-minute options remain available. Changing dates/times recalculates availability without losing the entered values.
- Finder eligibility requires a real complete range, `startUtc > nowUtc`, 15-minute alignment, `endUtc > startUtc`, duration from 15 minutes through exactly 14 days, and `endUtc <= nowUtc + 90 days`.
- Incomplete or ineligible finder input produces no availability calculation and no frontend validation/error banner. A neutral prompt or quiet helper is acceptable. These finder constraints do not gate Reserve submission.

## 7. Locked quick presets

Define `nextStart` as the first 15-minute boundary **strictly after** `nowUtc`: floor `nowUtc` to a quarter-hour and add 15 minutes. This also handles an exactly aligned now without producing `startUtc === nowUtc`.

Each preset fills all four controls and immediately refreshes results:

| Preset | Locked dynamic UTC range |
| --- | --- |
| `Tonight` | Start at the later of `nextStart` and today at `15:00` UTC; end at the next UTC day at `11:00`. At late evening, this naturally permits a start after midnight while retaining the upcoming `11:00` checkout. |
| `Weekend · 2 Nights` | Start at the earliest Friday `15:00` UTC that is at or after `nextStart`, including the current Friday when still future; otherwise use the following Friday. End the following Sunday at `11:00` UTC. |
| `Day-Use · 4h` | Start at `nextStart`; end exactly four hours later. |

Every result must be real, future-valid, 15-minute aligned, within the search horizon, and computed from the injected clock. Presets must not replace or disable the custom 15-minute selectors.

## 8. Slot-level availability and suite cards

For each API room, calculate availability independently over the selected half-open range `[startUtc, endUtc)`.

### Occupancy algorithm

1. Consider bookings for that `roomId` from the unfiltered active-bookings response. Ignore cancelled parents and cancelled slots; use every remaining active returned **BookingSlot**.
2. Never infer occupancy by filling the entire parent `startUtc`–`endUtc`. Cancelled nights omitted by the API, or returned as `Cancelled`, reopen naturally.
3. Clip each occupied slot to the selected range using half-open overlap: `slot.start < selected.end && selected.start < slot.end`. Endpoint-touching intervals do not conflict.
4. Sort and merge overlapping or touching occupied intervals before subtraction.
5. Subtract merged occupied intervals from the selected range and merge the resulting free intervals into ordered, non-overlapping UTC windows.
6. Only free intervals of at least 15 minutes are bookable and displayed as open windows. Tiny positive gaps below 15 minutes do not make a room available.

### Rendering rules

- Render one card for a room **if and only if** it has at least one bookable free interval of at least 15 minutes.
- A completely open room displays the selected range as its open window.
- A partially occupied room displays every remaining bookable open UTC window directly on its card.
- A room with no bookable interval renders **no card**, including no disabled/unavailable placeholder card.
- Show a subtle count of omitted rooms, with readable singular/plural wording, such as `1 room fully booked for these dates`.
- If API rooms exist but none has a bookable interval, show the no-availability empty state in section 10. If the API returns zero rooms, do not mislabel that as every room being booked and do not offer a meaningless jump.
- Card title is exactly `The <roomName> Suite`; include a subtle badge exactly `room: <roomName>` and a `Book Stay` action.
- Derive the visual theme accent deterministically from stable room identity/name, preferably `roomId` with name fallback. It must not depend on filtered card index, availability, or API reordering.
- Never hardcode prototype room names or add fallback cards. Availability presentation must not expose `bookedByUserId`, `bookedByUserName`, or other booker identity in text, tooltips, ARIA attributes, or data-driven labels.

## 9. Native Reserve dialog and API-authoritative creation

Clicking `Book Stay` opens a native `<dialog>` with `showModal()` and an accessible heading such as `Reserve The <roomName> Suite`.

### Prefill and submission

- Keep the chosen suite fixed and visible, together with the current active user context if useful.
- Provide editable check-in/check-out UTC date and 15-minute time controls.
- If the selected range is completely open for the room, prefill that full range.
- Otherwise prefill the room's earliest displayed free interval of at least 15 minutes, not the original partially occupied range and not a later interval chosen by card position.
- On submit, guard only duplicate pending requests, missing active user/room, and genuinely incomplete or unparseable controls. Such incomplete input may be a quiet no-op without an invented validation banner.
- Once room, active user, and parseable date/time values are present, call `createBooking()` even if the range is past, reversed/equal, off-grid, shorter than 15 minutes, longer than 14 days, beyond 90 days, or known to overlap. Do not call `BookingValidationHelper` or local occupancy as an early-return gate.
- Send exactly `{ roomId, userId, startUtc, endUtc }`, using the active user at submission time and uppercase trailing-`Z` minute-only UTC strings in `YYYY-MM-DDTHH:mm:00Z` form through `UtcTimeHelper.formatUtc`.
- Prevent duplicate POSTs and prevent dismissal while a request is pending.

### Results and errors

- On `201`, close the dialog, clear pending state, and refresh finder occupancy and My Stays. Retain the finder search values so the effect of the new booking is visible.
- On every failure, keep the dialog open and all entered values intact.
- For body-bearing `400`, `404`, `409`, and `5xx`, display the exact nonempty RFC 7807 `title` and `detail` returned by the API, without paraphrasing.
- For `409`, render every well-formed returned conflict in response order as `startUtc`/`endUtc` UTC windows. Never render booker identity, even if an untrusted payload includes extra fields.
- For offline or `5xx` errors, provide a working retry that resubmits the retained values. Bodyless offline responses use the shared parser's generic transport text.
- Editing or retrying clears stale creation errors appropriately. Idle dismissal closes without a POST.

The dialog must use `closedby="any"`, the same pointerdown/pointerup outside-dismissal fallback approach as the shared dialog, `overscroll-behavior: contain`, `aria-labelledby`, native focus behavior, and no redundant `role="dialog"` or `aria-modal`. Prevent Escape/outside dismissal while pending.

## 10. No-availability recovery and next-window jump

When at least one API room was loaded and every room lacks a bookable 15-minute interval for the eligible selected range:

- Show a clear empty state rather than blank results.
- Include one button labelled exactly `Jump to Next Available Window`.

On activation, use the currently loaded rooms and unfiltered live active BookingSlots:

1. Preserve the selected range's exact duration.
2. Begin at the selected start, raised to a 15-minute boundary if necessary and never earlier than `nextStart`.
3. Examine candidate starts in ascending 15-minute increments.
4. For each candidate, require the entire same-duration candidate range to be free for a room under the same non-cancelled-slot, half-open occupancy rules.
5. Select the globally earliest candidate across all rooms; if multiple rooms are free at that instant, use original API room order as a deterministic tie-breaker, although the finder controls only need the winning UTC range.
6. Require candidate end to be no later than `nowUtc + 90 days`.
7. On success, populate all four finder controls with the candidate start/end and immediately recalculate cards. The winning room must then have a fully open card for that range.
8. If no candidate fits, leave the current controls unchanged and show a neutral message that no same-duration conflict-free window exists within the 90-day horizon. This is search feedback, not an API booking-error banner.

Do not search only one preferred room, shorten the stay, return merely any 15-minute gap, issue date-filtered occupancy calls, or copy the prototype's per-room jump buttons.

## 11. My Stays and two-tier cancellation

### Active/Past data and presentation

- Default to `Active`, using `GET /v1/users/{userId}/bookings` for the selected active user.
- Active shows only non-cancelled `InProgress`/`Upcoming` stays with `endUtc > nowUtc`; no Past content and no other user's bookings.
- `Past` uses `GET /v1/bookings/past?userId=...`; it is read-only. Switching back restores Active endpoint behavior.
- Show useful suite/room, parent UTC range, lifecycle, and returned per-day/night slot information. Derive lifecycle from explicit `nowUtc` and timestamps, with cancelled data read-only.
- Render the returned active child slots so cancelled nights disappear after refresh while remaining nights stay visible.
- Determine whether a stay is structurally multi-day with `UtcTimeHelper.projectToUtcDaySlots(booking.startUtc, booking.endUtc).length > 1`, never from filtered `slots.length`.

### Actions and shared dialog

- For an Upcoming single-day stay, offer full cancellation through parent `DELETE /v1/bookings/{id}`.
- For an Upcoming multi-day stay, offer:
  - `Drop This Night` on each Upcoming returned slot, opening `CancelBookingDialogComponent` with parent `booking`, that `selectedSlot`, and explicit `nowUtc`.
  - `Cancel Entire Stay`, opening the shared component without a selected slot for parent deletion.
- For an InProgress multi-day stay:
  - Full cancellation is visibly locked/disabled with a clear explanation that the stay has started.
  - No enabled path may issue parent DELETE.
  - A future Upcoming night still offers `Drop This Night`; started, ended, or cancelled nights do not.
- An InProgress single-day stay and all Past stays have no cancellation action.
- Let the shared component own modal behavior, pending deduplication, lifecycle guards, actual DELETE calls, and API error rendering. Do not issue parallel DELETE requests from My Stays.
- On `cancelCompleted`, close through the shared component and refresh finder occupancy plus current My Stays. A cancelled night must reopen in Find a Stay without cancelling unrelated nights.
- Failed cancellation retains data and shows the shared parsed API title/detail; do not optimistically remove the stay or night.

## 12. Accessibility and visual presentation

- Follow the v5 ivory/sand/forest/terracotta boutique visual language, responsive suite grid, clear date-range controls, quiet unavailable count, and day/night itinerary hierarchy.
- Use semantic headings, navigation, forms, labels, buttons, lists/articles, and native dialogs. All controls must be keyboard operable with visible focus and accessible names.
- Do not communicate selected state, lifecycle, errors, availability, or locked cancellation by color alone.
- Ensure error alerts and status messages have appropriate live/alert semantics without unnecessarily announcing every clock tick.
- Keep layouts usable on narrow and wide screens; open windows and conflict ranges must remain readable rather than clipped.
- Use Angular template event bindings, never native inline DOM handlers such as `onclick`.

## 13. Required automated coverage

Use mocked API services or Angular HTTP testing with deterministic clocks. Reuse `booking-api/src/testing/booking-fixtures.ts`, `http-testing.ts`, and the shared test setup rather than recreating generic DTO/HTTP fixtures. Tests must not require a live database.

At minimum, add meaningful coverage for:

1. Workspace registration, strict build/test setup, exact port-4201 startup script, aggregate scripts, direct API configuration, and absence of proxy configuration.
2. Four blank initial controls, exact prompt, no initial cards/fully-booked/jump state, API-loaded users/rooms, and active-user selection.
3. UTC date minimum, disabling today times `<= nowUtc`, future-date choices, and all three dynamic presets at aligned and unaligned times, including late-evening and Friday boundary cases.
4. Availability with no occupancy, partial occupancy, fully occupied ranges, overlapping/adjacent busy slots, clipping, endpoint-touching intervals, exactly 15-minute versus sub-15-minute gaps, and stable accents.
5. Slot-level reopening when a parent spans the range but a cancelled night is omitted or marked Cancelled; no parent-continuous-span blocking.
6. Exact card titles/badges, omission and unavailable count, all partial open windows, and absence of other-booker identity in rendered and accessibility content.
7. Full-range and earliest-open-interval Reserve prefill, exact POST DTO/uppercase-`Z` timestamps, pending duplicate protection, success close/refresh, and retained inputs on failure.
8. Complete semantically invalid Reserve values reaching POST rather than being blocked by frontend validation or local overlap.
9. Exact body-provided `400`, `404`, `409`, and `500` title/detail, every privacy-safe conflict window, offline fallback, and retry. Include at least one real `BookingsApiService` + HTTP-testing request to establish the absolute creation URL.
10. Empty-state jump using same duration, globally earliest cross-room choice, deterministic tie behavior, 15-minute stepping, cancelled-slot reopening, horizon exhaustion, and immediate successful rerender.
11. My Stays Active default/Past endpoint selection, strict active-user scoping, stale-request cancellation, parent-end filtering, returned night rendering, and structural multi-day detection with filtered child slots.
12. Correct dialog inputs and parent/slot DELETE routes for Upcoming stays, InProgress full-cancel lock with future-night cancellation, Past read-only behavior, failure retention, and refresh after both cancellation scopes.
13. Friendly load-error banners and actual retry behavior for rooms/users/occupancy/My Stays failures.

Do not delete or weaken existing library/timeline tests to make aggregate commands pass.

## 14. Acceptance commands and regression safety

From `riva_client/`, all commands must complete with zero errors/failures:

```sh
npm run build:api
npm run test:api
npm exec -- ng build resource-timeline
npm exec -- ng test resource-timeline --watch=false
npm exec -- ng build riva-stays
npm exec -- ng test riva-stays --watch=false
npm run build:all
npm run test:all
```

`npm run start:stays` must launch Riva Stays on port 4201 and call `http://localhost:5050` directly. The production app must work with the live API; unit/component tests remain isolated and deterministic.

The final diff must contain no backend changes, no FE-4 implementation, no specs under `riva-stays/src/app/`, no Angular Signals, no proxy reintroduction, and no hardcoded production rooms/users.
