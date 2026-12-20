# Spec — RIVA-FE-2 Resource Timeline

## 1. Goal and locked decisions

Deliver a standalone Angular application at `riva_client/projects/resource-timeline/`, served on `http://localhost:4200`, that implements the API-backed Resource Timeline experience from `docs/UI-requirements/v4-multi-room-timeline-drawer.html` with the refinements locked in `docs/UI-requirements/Frontend-Grilling-Session.md` and ADR-0005.

The application must use the existing `booking-api` library and live `.NET` API through the shared `/v1` proxy. It must provide the Timeline Board and active-user-scoped Bookings views, direct 15-minute timeline selection, a non-modal live-preview booking drawer, privacy-safe occupancy, and two-tier cancellation.

Locked defaults for otherwise unspecified behavior:

- Initially select the current UTC date; the seven-day strip shows today through today +6 days.
- A plain click on open timeline space proposes a one-hour booking, shortened only when clamping is necessary; a drag must cover at least 15 minutes.
- Refresh data after local creation/cancellation and on relevant view, selected-date, or active-user changes. Do not add polling, websockets, or a background synchronization requirement.
- `Slider` is the default zoom and presents an eight-hour viewport over a 24-hour canvas; `Fit 24h` fits the entire UTC day into the available viewport.

The ticket and locked grilling decisions take precedence over literal prototype details such as hardcoded data, prototype dates, extra filters, or its ruler labels.

## 2. Scope boundaries

### In scope

- Resource Timeline application source, styles, configuration, startup script, and unit/component tests.
- Moving the eight existing `booking-api` specs into the mandated test directory.
- Integration with the existing shared API services, helpers, active-user store, and cancellation component.
- Reusable app-owned timeline state, UTC clock, selection/clamping, and view-model logic where needed.

### Out of scope

- Any modification to backend C# files, backend tests, SQL, database schema, or API behavior.
- Building or changing `riva-stays`, Air Fleet Dispatcher, or the FE-4 Playwright suite.
- New backend endpoints, authentication, persistent user selection, periodic polling, or websockets.
- Duplicating shared DTOs, HTTP endpoint services, RFC 7807 parsing, UTC/validation helpers, or cancellation-dialog behavior inside the application.

## 3. Workspace, configuration, and file organization

1. Register `resource-timeline` as an Angular application in `riva_client/angular.json`, with its own `main.ts`, `index.html`, application configuration, production source/styles, application/test TypeScript configs, build target, serve target, and `@angular/build:unit-test` test target.
2. Configure standalone bootstrap with Angular `HttpClient`; no router or forms package is required. Use native controls and simple Observable-backed tab state unless a new dependency is genuinely justified.
3. Add `npm run start:timeline`, serving `resource-timeline` on port `4200` with `riva_client/proxy.conf.json`. Preserve the existing `/v1` → `http://localhost:5050` proxy behavior.
4. Extend `build:all` and `test:all` so they include both `booking-api` and `resource-timeline`; retain `build:api` and `test:api` as working independent commands.
5. Move exactly these existing specs from `projects/booking-api/src/lib/` to `projects/booking-api/src/tests/`:
   - `active-user-store.spec.ts`
   - `booking-validation-helper.spec.ts`
   - `bookings-api.spec.ts`
   - `cancel-booking-dialog.component.spec.ts`
   - `problem-details-error-parser.spec.ts`
   - `public-api-contract.spec.ts`
   - `rooms-users-api.spec.ts`
   - `utc-time-helper.spec.ts`
6. Preserve their behavior and imports through the `booking-api` public entry point. Existing `../testing/booking-fixtures` and `../testing/http-testing` imports remain valid at the same directory depth. Leave `src/lib/` strictly production code.
7. Place every new Resource Timeline spec under `projects/resource-timeline/src/tests/`; keep `src/app/` strictly production code. Configure jsdom/test setup as required, including the existing native-dialog shim behavior or an equivalent for cancellation tests.
8. Follow all workspace conventions: standalone components, one class/component/service/interface per file, a top-of-file summary comment, JSDoc on every method describing summary/input/output, strict templates, readable code, and no inline DOM event handlers.
9. Use RxJS Observables and Angular template `async` bindings for asynchronous state. Do not introduce `signal()`, `computed()`, `effect()`, or other Angular Signals APIs.

## 4. Shared application state and error handling

- Load users through `ActiveUserStoreService.loadUsers()` and render its `users$` in the Active User dropdown. Use its automatic first-user selection and `selectUser(userId)`; do not persist the selection or maintain a second independent user store.
- Load rooms through `RoomsApiService.getAllRooms()` and bookings through `BookingsApiService`; never hardcode room or user names/IDs in production markup or logic.
- Maintain app state with focused Observable-backed services/components using `BehaviorSubject`, `combineLatest`, and `switchMap` as appropriate. User-scoped requests must use `switchMap` or an equivalent guaranteed cancellation mechanism so a slow response for a previously selected user cannot overwrite the current user's Bookings view.
- Provide a shared refresh mechanism so successful creation and cancellation reload both timeline occupancy and the relevant Active/Past booking data. Ownership styling on the timeline must react immediately to active-user changes.
- For timeline occupancy and drawer conflict checks, load all active bookings with `getActiveBookings()` without a date filter, then project/filter them for the visible UTC day. This is required so edits spanning or moving outside the visible day still detect known conflicts. The server `409` remains authoritative.
- Normalize failures with `ProblemDetailsErrorParser`. Initial/load failures and network or `5xx` failures must produce a friendly, accessible error/retry banner. Retry must retrigger the failed operation without requiring a page reload. Contextual validation, not-found, conflict, creation, and cancellation errors may be shown near their owning controls, but must not be silently swallowed.
- Prevent duplicate create submissions while a request is pending and clean up app-owned subscriptions/requests on destruction.

## 5. Header and navigation

Render:

- Brand text `Riva Workspace — Resource Timeline`.
- An accessible Active User dropdown populated only from the API-backed store.
- A live UTC clock pill. Its display may update frequently, but timeline Now-marker emissions must follow the stricter rule below.
- Exactly the two primary views, `Timeline Board` and `Bookings`, with clear selected state and keyboard-operable controls.
- The friendly error/retry banner described above.

Changing the active user must immediately update ownership presentation and reload the user-scoped Bookings content. It must never cause another user's booking details to appear in that user's Bookings list.

## 6. Date navigation, filtering, ruler, and synchronized grid

### Date navigation

- Show seven consecutive UTC dates. Initial selection and anchor are the current UTC date.
- `‹` and `›` shift the strip and selected date backward/forward by seven days while keeping the strip coherent.
- The native date input selects an arbitrary UTC date and reanchors the strip so that date is visible/selected.
- All date calculations use UTC calendar fields, not the browser's local timezone.
- Provide a room search filter that filters the rendered API room list, using a readable case-insensitive name match. Filtering must not create duplicate rows or change occupancy data.
- Provide `Slider` and `Fit 24h` zoom controls, defaulting to `Slider`.

### Ruler and scrolling

- Render one shared 24-hour UTC ruler for all room tracks, with exactly the hourly labels `00:00` through `24:00`, including the terminal label, plus visually subtle unlabeled 30-minute ticks.
- Pair the grid with one horizontal scrubber and `‹`/`›` pan controls underneath. The ruler, every room track, Now marker, occupancy blocks, selection, and ghost must use the same time-to-position mapping and horizontal scroll offset.
- Scrubber and pan controls must update the same bounded scroll position; independent row drift is not acceptable. In `Slider` mode the canvas represents an eight-hour viewport; in `Fit 24h` the full day is visible.
- Pointer/position calculations must support the exclusive `24:00` endpoint and must not produce selections beyond the selected UTC day.

### Rooms

- The sticky left room column and corresponding tracks contain every room returned by the API exactly once, subject only to the user's search filter.
- Defensively deduplicate by `roomId` if necessary. No prototype/seed names may be embedded as fallback production rows.
- Keep each room label aligned with its track while the shared timeline scrolls horizontally.

## 7. UTC clock, Now marker, and past shading

- Introduce an injectable/deterministic app clock so tests can supply `nowUtc`; do not scatter direct `Date.now()`/`new Date()` reads through components.
- Use actual `nowUtc` for validation, lifecycle, elapsed shading, and clickability. An interval whose start is equal to `nowUtc` is past/non-clickable and invalid for creation.
- On the current UTC date only, render a vertical `Now (UTC)` marker at `UtcTimeHelper.floorNowToQuarterHour(nowUtc)`.
- Advance/render the marker only when that floored quarter-hour value changes, using quarter-hour emissions plus `distinctUntilChanged` or equivalent. Seconds ticking within the same 15-minute interval must not move it.
- Do not show the Now marker on other selected dates.
- Shade elapsed intervals through `nowUtc` as muted and non-clickable. The shaded boundary and the quarter-hour marker may differ within the current 15-minute interval because they intentionally use actual now versus floored now.

## 8. Occupancy, ownership, and multi-day behavior

- Project active bookings into visible room/day occupancy using their non-cancelled API booking slots and half-open UTC intervals. Cancelled slots must not continue blocking a room.
- A booking belonging to the active user displays useful full details, including its UTC time range and active-user-owned styling.
- A booking belonging to any other user displays only a muted anonymous `Occupied` treatment. Do not expose `bookedByUserId`, `bookedByUserName`, or equivalent identity in visible text, tooltip/title attributes, ARIA labels, or cancel controls. Other users' blocks have no cancellation action.
- Switching the active user reverses owned versus anonymous presentation using the already loaded booking data and current active user, without losing occupied coverage.
- For a parent booking spanning multiple UTC days, display `Day X/Y` on each visible owned segment. Derive `X` and `Y` from `UtcTimeHelper.projectToUtcDaySlots(booking.startUtc, booking.endUtc)`, never from a date-filtered `slots.length`.
- Multi-day occupancy must block every still-active covered UTC day, including `00:00–24:00` middle days. Half-open endpoint-touching bookings do not overlap.
- Only an active user's unstarted (`Upcoming`) segment is clickable for cancellation. It opens the shared `CancelBookingDialogComponent` with the parent `booking`, the corresponding `selectedSlot`, and explicit `nowUtc`. InProgress, Past, Cancelled, and other users' segments expose no cancel action.
- Handle `cancelCompleted` by refreshing both timeline occupancy and Bookings data so cancelled space immediately reopens.

## 9. Direct selection and clamping

- Open-space pointer interaction supports both plain click and click-and-drag in either direction.
- Convert pointer positions to UTC using the shared ruler/track geometry, then snap to 15-minute increments with `UtcTimeHelper`. Seconds/milliseconds must not leak into proposed timestamps.
- Plain click proposes one hour. A drag proposes the snapped covered range and must be at least 15 minutes. Selection starts strictly after actual `nowUtc` and never intersects an occupied interval.
- Clamp a proposed selection at the nearest preceding/following occupied or past boundary as appropriate and at `00:00`/`24:00`. If less than 15 minutes remains, do not open a valid booking proposal.
- Endpoint-touching occupied intervals are allowed; genuine overlaps are not.
- Show the snapped UTC range tooltip only during the active click/drag gesture. Plain hover, focus without an active selection, and the completed resting grid must not leave a drag tooltip visible.
- A valid resulting selection opens the booking drawer with its room/start/end values.

## 10. Live-preview slide-over booking drawer

- Implement a non-modal, right-hand slide-over drawer, such as a semantic `<aside>`, rather than a blocking modal. The timeline remains visible on the left. The native `<dialog>` requirement applies to the shared cancellation component, not this drawer.
- Provide editable room, start date/time, and end date/time controls using UTC labels and 15-minute options/steps. Values may cross UTC dates and must support durations through 14 days subject to the 90-day horizon.
- On every edit, compute the proposed range and render a ghost on the selected room's timeline track(s), using the same shared geometry:
  - green when the complete range passes validation and has no known active occupancy overlap;
  - red when it overlaps known occupancy;
  - incomplete/otherwise invalid input must show readable validation feedback and must not be presented as a valid green booking.
- Perform ghost overlap checks against all loaded active bookings/slots for the selected room, including off-visible-day portions. Use half-open overlap semantics and exclude cancelled data. Local ghost results are advisory; they do not replace server conflict handling.
- Validate with `BookingValidationHelper.validateBooking(startUtc, endUtc, nowUtc)`: exact uppercase trailing-`Z` UTC format, real calendar instants, `startUtc > nowUtc`, 15-minute grid, positive 15-minute-to-14-day duration, and end no later than 90 days after now.
- Submit exactly one `CreateBookingRequest` containing the selected `roomId`, current active `userId`, and exact `YYYY-MM-DDTHH:mm:00Z` start/end strings through `BookingsApiService.createBooking()`.
- On `201`, clear the ghost/pending state, close the drawer, and refresh timeline plus user-scoped booking data so the new occupancy is visible.
- On `409`, keep the drawer and entered values open. Show a clean conflict alert with the normalized title/detail and every returned `conflicts[{startUtc,endUtc}]` UTC window. Never render booker identity.
- On validation failure, network/`5xx`, or other creation failure, do not silently close the drawer or discard the user's input. Network/server failures must offer a usable retry path. A later edit or retry must clear stale errors appropriately.
- Closing/cancelling the drawer without success removes its temporary selection/ghost and sends no create request.

## 11. Bookings view and two-tier cancellation

- Default to `Active`, scoped strictly to the current active user via `getUserBookings(userId)`. Active content represents `InProgress` plus `Upcoming` bookings returned by that endpoint.
- The `Past` toggle uses `getPastBookings({ userId })`; do not simulate past scoping by displaying another user's data or by relying only on client-side filtering of Active.
- Rapid user or Active/Past changes must not allow stale responses to replace the current selection's content.
- Render booking room/time information and per-day slot chips labelled `Past`, `InProgress`, or `Upcoming`, preserving the API's parent/slot relationship and using explicit `nowUtc` where lifecycle must be derived.
- For an unstarted individual day, open `CancelBookingDialogComponent` with that `selectedSlot`. For an unstarted full booking, open it without a selected slot as appropriate. Supply parent `booking` and explicit `nowUtc`, call `open()`, and let the shared component own native-dialog behavior, full-cancel locking, pending state, and DELETE calls.
- Preserve the shared lifecycle rules: single-day Upcoming allows full cancellation; multi-day Upcoming allows selected-day or entire-booking cancellation; an InProgress multi-day parent disables full cancellation with explanation while an unstarted future day remains cancellable; Past/Cancelled content is read-only.
- On `cancelCompleted`, immediately refresh both the timeline and current Bookings view. Errors remain visible through the shared dialog without removing occupancy optimistically.

## 12. Accessibility and presentation

- Use semantic buttons, labels, navigation, forms, tables/grid-like structures where appropriate, and visible keyboard focus. Icon-only pan/zoom/close controls need accessible names.
- Occupancy, ghost validity, selection, and lifecycle must not be communicated by color alone; pair colors with text/style cues.
- Keep occupied blocks and drawer conflict messages privacy-safe in all rendered and accessibility text.
- Reuse `CancelBookingDialogComponent` without weakening its native-dialog, outside-dismissal, focus, or pending behavior.
- Match the v4 visual hierarchy: sticky rooms, spacious horizontal tracks, synchronized scrubber, non-modal right drawer, muted anonymous occupancy, and green/red live ghost.

## 13. Required automated coverage

Add meaningful app tests under `projects/resource-timeline/src/tests/` using mocked API services/HTTP and deterministic clocks. At minimum cover:

1. API-driven rooms with defensive ID deduplication, no hardcoded extras, and room-search behavior.
2. All 25 hourly ruler labels, subtle half-hour ticks, shared geometry including `24:00`, and quarter-hour Now-marker alignment/no movement within a quarter-hour.
3. Actual-now past shading and rejection of `startUtc <= nowUtc`.
4. Active-user switching between owned full-detail blocks and anonymous `Occupied` blocks, including absence of identity in text/title/ARIA and absence of foreign cancel actions.
5. Multi-day `Day X/Y` calculated from parent UTC range even when returned slots are date-filtered.
6. Plain-click one-hour defaults, drag snapping in both directions, 15-minute minimum, occupied/past clamping, endpoint-touching ranges, `24:00` selection, and tooltip visibility only during an active gesture.
7. Drawer edits producing green open and red overlapping ghosts, including an overlap outside the currently visible day.
8. Exact create DTO/UTC formatting, pending duplicate-submit protection, success refresh/close, structured privacy-safe `409` windows with drawer retained, and retryable network/server errors.
9. Bookings Active/Past endpoint selection, strict active-user scoping, stale-response cancellation on rapid switching, per-day chips, and individual-day/full-booking cancellation setup plus refresh on completion.
10. Friendly API/network/`5xx` error banner and retry.

The eight moved library suites must remain green without weakening assertions or deleting coverage. Do not add Swagger/OpenAPI tests or FE-4 E2E tests as part of this ticket.

## 14. Acceptance commands and regression safety

From `riva_client/`, all of the following must complete with zero errors:

```sh
npm run test:api
npm run build:api
npm exec -- ng build resource-timeline
npm exec -- ng test resource-timeline --watch=false
npm run build:all
npm run test:all
```

Additionally, `npm run start:timeline` must launch the application on port `4200` with the shared proxy configuration. A live API is not required for mocked unit/component tests, but the production application must issue the documented relative `/v1` requests and work against the API at `http://localhost:5050` when it is running.

The final diff must not modify backend files or tests, must leave no specs in `booking-api/src/lib/` or `resource-timeline/src/app/`, and must preserve all existing library behavior.
