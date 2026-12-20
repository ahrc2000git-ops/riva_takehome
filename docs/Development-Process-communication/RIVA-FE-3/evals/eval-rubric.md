# Eval Rubric — RIVA-FE-3 Riva Stays

## Evaluation method and mandatory gates

Judge Riva Stays as a working API-backed application, not merely a scaffold or a collection of passing assertions. Inspect production code and the complete diff, exercise important interactions with controlled occupancy and clock values, and run the workspace commands from `riva_client/`. Live API exploration may supplement but must not replace deterministic checks of partial availability, cancelled nights, conflicts, and lifecycle boundaries.

Failure of any mandatory gate means the ticket is incomplete regardless of visual polish:

1. `npm exec -- ng build riva-stays`, `npm exec -- ng test riva-stays --watch=false`, `npm run build:all`, and `npm run test:all` all succeed with zero errors/failures; existing `booking-api` and Resource Timeline builds/tests remain green.
2. `npm run start:stays` serves an independently bootstrapped app on port 4201, using direct `API_BASE_URL` requests to `http://localhost:5050` and no development proxy.
3. No backend source/test/configuration, Air Fleet, FE-4 E2E, or unrelated application behavior is changed.
4. Rooms, users, and bookings are API-driven; asynchronous state uses RxJS rather than Angular Signals; production contains no hardcoded room/user presentation data.
5. Availability is genuinely slot-based and half-open. A partially occupied room is not rejected wholesale, a fully occupied room is omitted, and cancelled nights reopen.
6. Complete Reserve submissions are not blocked by invented frontend domain/overlap errors. API ProblemDetails and conflict windows are surfaced without booker identity leakage.
7. My Stays is strictly active-user scoped and full cancellation of an InProgress stay cannot be invoked.

## 1. Workspace integration and regression integrity — 10 points

- Riva Stays has complete standalone bootstrap, index/styles, strict app/spec TypeScript configuration, build/serve/test targets, and dialog-capable test setup.
- Port 4201 and aggregate build/test wiring are correct, while existing project commands and contracts remain intact.
- All Riva Stays production code is outside `src/tests/`; all specs are under `projects/riva-stays/src/tests/`.
- The solution does not weaken strictness, skip suites, delete existing coverage, reintroduce a proxy, or require a live database for its unit/component runs.

## 2. Shell, search controls, clock, and presets — 15 points

- The exact brand, API-backed Active User selector, live UTC clock, Find a Stay/My Stays navigation, selected states, and usable retry experience are present.
- Initial check-in/check-out dates and times are all blank with the exact required prompt; no availability conclusion is drawn from blank input.
- Past UTC dates and today times at or before actual now are genuinely unselectable, while future 15-minute choices remain accessible. Behavior uses UTC rather than browser-local calendar fields.
- Tonight, Weekend, and Day-Use generate future-valid dynamic ranges according to their product meanings, including exact-quarter-hour and late-evening boundaries. They do not contain fixed prototype dates or disable custom selection.
- Finder search remains within the 90-day UI horizon without turning that horizon into a client-side Reserve error.

## 3. Availability mathematics and suite presentation — 20 points

- Finder occupancy comes from unfiltered `GET /v1/bookings` and rooms from the exact shared rooms service route.
- Occupancy is built from every active non-cancelled child BookingSlot for each room, not parent continuous bounds. Omitted/cancelled slots create real free space.
- Clipping, merging, subtraction, and half-open endpoint behavior are correct across midnight and multi-day ranges. Adjacent slots do not block one another.
- Exactly 15 minutes of free space qualifies; a smaller remainder does not. Every displayed open window is accurate and ordered.
- A card appears iff at least one bookable interval remains. Fully occupied rooms produce no card and contribute to an accurate singular/plural count; partial rooms expose their remaining windows.
- Card titles/badges come exactly from room API data, and accents remain stable under filtering/reordering. Zero-room and all-booked states are not conflated.
- No availability text, hidden tooltip, accessible label, or conflict presentation reveals another booker's identity.

## 4. Reserve dialog and no-availability recovery — 20 points

- Reserve is a real accessible native dialog with correct modal opening, labelling, light-dismissal behavior/fallback, pending dismissal protection, focus usability, and retained values.
- A fully open card prefills the selected range; a partial card prefills its earliest bookable open interval. The selected suite and active user produce the exact creation DTO and UTC serialization.
- Past, reversed, off-grid, duration/horizon-invalid, and locally overlapping but structurally complete submissions can reach the API. Pending requests cannot duplicate.
- Success closes and refreshes both occupancy and user stays. Failure retains the dialog and inputs; body-provided 400/404/409/5xx title/detail appear exactly, all conflict windows appear in order, and retry works for transport/server failures.
- The jump control appears only for a valid all-booked search with loaded rooms. It finds the globally earliest same-duration conflict-free range across rooms in 15-minute steps, applies deterministic ties, respects the horizon, updates all controls, and produces the expected availability.
- Horizon exhaustion leaves the current range intact and gives honest neutral feedback; the implementation neither shortens the stay nor searches only one arbitrary room.

## 5. My Stays lifecycle and cancellation — 15 points

- Active is the default and uses the current user's active endpoint; Past uses the past endpoint with that same user. Rapid user/mode changes cannot display stale or foreign content.
- Active content is limited to InProgress/Upcoming stays ending after now, with useful parent and returned night/slot details. Past is read-only.
- Multi-day structure is derived from the original parent UTC range, so filtered child slots do not collapse a multi-day stay into a single-day one.
- Upcoming single/multi-day stays expose the appropriate full and night actions. The shared dialog receives the correct parent, optional selected slot, and explicit now, and owns the actual DELETE operation.
- InProgress multi-day stays visibly lock full cancellation with an explanation while retaining only future-night Drop This Night actions. Current/past nights and InProgress single-day stays expose no invalid cancellation.
- Successful night/full cancellation refreshes finder and My Stays, reopening only the appropriate occupancy. Failures remain visible without optimistic data loss.

## 6. Resilience, accessibility, and UX fidelity — 10 points

- Initial/load failures for users, rooms, occupancy, and scoped stays are neither swallowed nor misleading; supplied API text is retained and retry performs real work.
- Semantic labelled controls, keyboard operation, visible focus, alert/status semantics, readable UTC windows, and non-color-only state cues are present.
- Both native dialogs behave accessibly on supporting and fallback browsers, with no redundant dialog ARIA roles.
- The responsive boutique-stay presentation is recognizably based on v5 without copying its mock data, fixed dates, obsolete availability behavior, or client-generated booking errors.

## 7. Architecture, DRY, and maintainability — 10 points

- Existing `booking-api` DTOs, endpoint services, active-user store, UTC helpers, ProblemDetails parser, and cancellation component are reused rather than reimplemented.
- App-specific availability subtraction, next-window search, presets, deterministic clock, and reactive user/mode state are separated into readable, testable responsibilities rather than concentrated in an opaque component.
- Stale request handling, pending mutation protection, refresh dependencies, and subscription teardown are deliberate and correct.
- Strict templates, one type/class/component per file, file/method documentation, human-readable code, and production/test folder discipline are consistently followed.

### Mandatory full-diff convention audit

The Evaluator must explicitly audit the **entire git diff** against the Target Workspace `AGENTS.md` and any applicable `CLAUDE.md` or other repository instructions. This audit must verify DRY compliance, reuse of existing shared helpers/services/components and booking/HTTP/dialog test fixtures, documented coding and comment conventions, one-class-per-file organization, RxJS-only state, native-dialog accessibility, and the prohibition on backend or unrelated changes. Report any unjustified duplication, fixture reinvention, convention violation, scope creep, or cosmetic unrelated edit even if all builds and behavioral checks pass.

## Completion standard

Award full credit only when every mandatory gate passes and all categories are substantively satisfied. A polished shell with parent-range occupancy, missing partial availability, a per-room or duration-changing jump, client-blocked API submissions, paraphrased errors, identity leakage, stale user data, nonfunctional cancellation, or failing aggregate commands does not satisfy the ticket. Partial credit may recognize isolated working pieces but must not treat them as end-to-end completion.
