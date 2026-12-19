# Eval Rubric — RIVA-FE-2 Resource Timeline

## Evaluation method and mandatory gates

Judge the delivered application as an end-to-end frontend slice, not merely by the presence of components or assertions. Inspect production code and rendered behavior, exercise important interactions with deterministic/mocked data where useful, and run the required commands from `riva_client/`.

The following are mandatory gates; failure of any one means the ticket is not complete:

1. `npm run test:api`, `npm run build:api`, `npm exec -- ng build resource-timeline`, `npm exec -- ng test resource-timeline --watch=false`, `npm run build:all`, and `npm run test:all` all succeed with zero errors.
2. `npm run start:timeline` is configured to serve Resource Timeline on port `4200` using `proxy.conf.json`.
3. No backend C#, backend test, SQL/schema, Riva Stays, Air Fleet, or unrelated FE-4 implementation is introduced.
4. Production behavior uses API data and RxJS Observables, with no Angular Signals and no hardcoded room/user presentation data.
5. Occupancy and conflict UI never exposes another booker's identity.

## 1. Workspace and regression integrity — 10 points

- `resource-timeline` is a genuine independently bootstrapped Angular application with complete build, serve, strict TypeScript, and unit-test configuration rather than a component added to the library.
- `build:all`/`test:all` include both library and application while the original library commands remain usable.
- Exactly the eight original top-level library specs now reside under `projects/booking-api/src/tests/`; `src/lib/` contains no spec files, and all Resource Timeline specs are under `projects/resource-timeline/src/tests/` with production code outside that folder.
- Existing shared-library contracts and coverage remain intact; success was not achieved by deleting tests, loosening TypeScript, skipping suites, or weakening assertions.

## 2. Header, state, navigation, and resilience — 10 points

- The brand, API-backed Active User selector, live UTC clock, Timeline Board/Bookings views, and selected states are present and usable.
- Active-user changes promptly affect ownership and user-scoped content. A slow response belonging to a previous user or Active/Past selection cannot overwrite newer content.
- Rooms, users, and bookings come from the established `booking-api` services and documented routes.
- API transport and server failures produce a comprehensible retry experience that actually reissues the failed work; failures are not silently swallowed and pending controls cannot issue duplicate creates.
- Relevant initial/view/date/user changes and successful local mutations refresh their dependent data. No polling mechanism is required or expected.

## 3. Timeline structure and UTC behavior — 15 points

- Every fetched room appears once, with stable room/track alignment, a sticky room column, working search, and no hardcoded extras. Defensive duplicate responses do not create duplicate rows.
- Initial dates are today UTC through +6 days; strip navigation, arbitrary native-date jump, and all rendering remain correct across UTC day/month/year boundaries regardless of browser locale.
- A single ruler has hourly labels `00:00` through `24:00` and subtle unlabeled half-hour ticks. All rows and overlays share one geometry/scroll position, and scrubber/pan controls remain synchronized and bounded.
- Slider defaults to an eight-hour viewport and Fit shows 24 hours.
- Now appears only on today's UTC date at the floored current quarter-hour and remains stationary within that quarter-hour. Actual now independently controls elapsed shading and prevents selection at or before now.
- Geometry supports the exclusive `24:00` endpoint without out-of-day selections.

## 4. Occupancy correctness, privacy, and lifecycle — 15 points

- Occupancy blocks reflect actual non-cancelled room/slot intervals and half-open semantics. Adjacent bookings are not treated as overlapping, and cancelled-day space reopens after refresh.
- Active-user-owned bookings show details and only their unstarted segments offer cancellation. InProgress/Past segments and every other user's booking lack cancellation actions.
- Other users' intervals consistently appear as muted `Occupied` blocks. Inspect visible text, title/tooltips, accessible names/descriptions, and conflict output: none may reveal booker name or ID.
- Switching users swaps owned/anonymous presentation without removing coverage or changing the underlying room availability.
- Multi-day reservations cover all active UTC days, including full middle days. `Day X/Y` is structurally derived from the parent start/end and remains correct when the API returns only a selected day's slots.

## 5. Selection and live drawer behavior — 20 points

- Plain clicks propose one hour where space permits; drags in either direction snap to 15-minute increments, enforce a 15-minute minimum, and clamp before occupied/past/day boundaries. Tiny unusable remainders do not become valid proposals.
- The snapped range tooltip exists only during active manipulation and stays quiet on ordinary hover or after the gesture.
- The right-hand drawer is non-modal and leaves the timeline visible. Room/start/end edits use UTC and immediately reposition/update the ghost.
- Green denotes a fully valid open range; red denotes a known overlap. Validation failures are not shown as valid green. Checks use all loaded active occupancy, so a conflict on an off-screen/off-selected day is still detected.
- Creation sends the current active user, chosen room, and exact minute-only uppercase-`Z` UTC timestamps while enforcing future start, 15-minute grid, 15-minute minimum, 14-day maximum, and 90-day horizon.
- A successful create clears temporary preview state, closes the drawer, and refreshes both occupancy and user bookings. A `409` preserves the open drawer and inputs and lists only structured occupied UTC windows. Network/server/other failures likewise do not silently discard input; retry is available where appropriate.
- Dismissing without success creates nothing and removes the ghost.

## 6. Bookings and cancellation — 15 points

- Active is the default and uses only the current user's active-bookings endpoint; Past uses the past endpoint with the current `userId`. Neither view can display another selected user's stale or unscoped data.
- Booking cards/rows provide useful room and UTC range information plus accurate per-day `Past`, `InProgress`, and `Upcoming` chips.
- Individual unstarted days and eligible full bookings open the existing shared cancellation component with the correct parent, optional slot, and explicit now value.
- Lifecycle rules are genuinely enforced: full cancellation of an InProgress multi-day parent is locked with explanation, future days remain individually cancellable, and historical/cancelled content is read-only.
- Successful day or parent cancellation refreshes both views and reopens the appropriate occupancy. Failed cancellation leaves data intact and exposes the shared error state.

## 7. Accessibility, UX fidelity, and code quality — 15 points

- Controls are semantic, labelled, keyboard operable, and visibly focusable; state is not communicated by color alone. The v4 hierarchy is recognizable without copying its hardcoded behavior.
- The implementation reuses shared API DTOs/services, UTC and validation helpers, problem parsing, active-user state, and cancellation UI rather than introducing parallel implementations.
- App-specific UTC projection, pointer geometry, clamping, clock, and refresh logic are separated into readable, testable responsibilities instead of concentrated in an opaque monolithic component.
- Code follows strict templates, explicit teardown, one type/class/component per file, required file/method comments, and no inline event handlers.

### Mandatory full-diff convention audit

The Evaluator must explicitly audit the **entire git diff** against the Target Workspace `AGENTS.md` (and any applicable `CLAUDE.md` or repository instructions). This audit must verify DRY compliance, reuse of existing shared helpers/services/components and test fixtures, preservation of the shared test organization, one-class-per-file and comment conventions, readable human-oriented implementation, and absence of prohibited Signals or backend changes. Any unjustified duplication, fixture reinvention, convention violation, or unrelated change must be reported even if all runtime checks pass.

## Completion standard

Award full credit only when all mandatory gates pass and the behavior in every category is substantively implemented. Partial credit may describe isolated working pieces, but a visually complete shell with incorrect UTC math, stale user data, incomplete conflict handling, identity leakage, nonfunctional cancellation, or failing regression commands does not satisfy the ticket.
