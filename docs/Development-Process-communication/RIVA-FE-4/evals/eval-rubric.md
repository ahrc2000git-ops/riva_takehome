# Eval Rubric — RIVA-FE-4

## Evaluation standard

Acceptance requires every critical behavior below, successful live execution, safe cleanup, and a clean scoped diff. A green command alone is insufficient if a journey is skipped, mocked, asserted only through implementation details, dependent on stale fixed dates, or made reliable by deleting unrelated coverage. No polling, SQL verification, cross-browser matrix, or automatic service startup is required.

## 1. Tonight behavior and regression safety — critical

- Independently evaluate Tonight with unaligned, quarter-hour-aligned, and late-evening UTC instants. Check-in is always the first quarter-hour strictly after the supplied instant, including a 15-minute advance from an aligned instant.
- Checkout is noon (`12:00:00Z`) on the UTC day after the supplied instant. The former 15:00 minimum start and 11:00 checkout no longer influence the result.
- At a late-evening instant whose next start is after midnight, the start and noon checkout are on the same following UTC date and form a valid future interval.
- Clicking Tonight in Riva Stays populates all four finder controls with that exact interval, and an already-open Reserve dialog follows the same authoritative selection.
- Weekend, Day-Use, remaining-Today, availability, Reserve, and cancellation behavior has not regressed. Existing expectations were updated to the new rule rather than weakened; occupancy fixtures still prove their stated full-open-window conditions.

## 2. E2E project authenticity and runtime discipline — critical

- `riva_test/BookingClientTest/` is independently installable from its own manifest and lockfile and provides a working Playwright configuration and test command.
- Execution is Chromium-only, UTC, serial/one-worker, and uses a stable viewport. It targets live services on ports 4200, 4201, and 5050 without auto-starting them.
- The browser journeys use real HTTP end to end. No route interception, response stubbing, fake API, hardcoded room/user fixture, or alternate backend replaces the live system.
- API-created occupancy fixtures are limited to scenario setup, inspection, and cleanup; the principal create/cancel journeys occur through visible UI controls and native dialogs.
- Every required scenario runs and reports meaningful assertions. There are no skipped required tests, unconditional passes, assertion-free waits, or retries used to mask first-run failures.

## 3. Exact API-driven boot — critical

- Independently compare live API and UI data. Both applications show exactly the 15 unique active users returned by `/v1/users`, with no duplicate or invented option.
- Timeline displays exactly the five unique API rooms from `/v1/rooms?page=1&pageSize=50`, with matching IDs/names and no hardcoded extras.
- Stays consumes the same room source; its rendered cards are a unique, availability-filtered subset of those API rooms. The evaluation must not incorrectly demand five cards when occupancy makes a room unavailable.
- All four Stays finder controls are blank on boot, while qualifying cards can still appear immediately.

## 4. Resource Timeline end-to-end lifecycle — critical

- A real pointer drag opens the drawer for a free dynamic UTC interval, and submitting the drawer creates a booking through the live API.
- The captured created booking is independently readable by ID with the intended room, user, UTC bounds, and active persisted slots.
- After switching to a second user, the same occupancy is visibly anonymous **Occupied** content. Creator identity is absent from visible text, tooltips, and accessibility labels, and the booking is absent from that user's Bookings view.
- Switching back to the creator restores the ability to cancel through the native dialog. Cancellation immediately removes the exact block and reopens the slot without a page reload; persisted state agrees.

## 5. Riva Stays availability and multi-day lifecycle — critical

- Native date minimums and disabled elapsed time options genuinely prevent past UTC selection; this is evaluated from browser control state, not merely the presence of text or attributes copied into a mock.
- For a selected future range, available suite cards reflect live occupancy. A room occupied for the entire range is omitted, while the independently selected wholly free room offers the complete open interval.
- The multi-day stay is reserved through the UI and appears in Active My Stays with the expected per-day nights.
- Dropping one night cancels only the chosen slot. The parent and all other nights remain active and visible.
- Cancelling the entire stay removes the remaining Active stay content and cancels every remaining slot. No unrelated booking is changed.

## 6. Cross-app consistency and 409 privacy — critical

- A stay created through Stays is visible as occupied at the same room/time after fresh Timeline navigation. This proves cross-application reads of the same live occupancy; background push is not expected.
- The Timeline conflict attempt is submitted through the drawer after a legitimate open-track drag and produces a real API `409`, not a frontend-invented validation error.
- The raw ProblemDetails response includes occupied UTC conflict bounds and contains no `bookedByUserId`, `bookedByUserName`, creator GUID, or creator name.
- The rendered alert presents the API conflict detail/window and is equally free of booker identity in text and accessibility content. The failed request creates no additional booking.
- Cancelling the original booking in Timeline followed by explicit Stays Refresh or reload makes the exact suite available again for the same range. A failure to reappear without that refresh is not grounds for failure because automatic synchronization is out of scope.

## 7. Isolation, cleanup, and repeatability — critical

- Booking windows are generated dynamically in valid future UTC quarter-hour form, within API and finder limits, and are checked/partitioned to avoid shared-data collisions. No fixed prototype date can expire.
- Every UI- and API-created booking is tracked, including IDs captured from browser `201` responses, and teardown runs on failure as well as success.
- Cleanup touches only test-owned records and accepts the legitimate already-cancelled conflict path. There is no database wipe, reset endpoint, SQL dependency, or cancellation of unrelated records.
- After a run, no active test-owned booking remains. Soft cancellation audit retention is acceptable.
- Run the complete E2E command twice consecutively without manual database intervention. Both runs must pass, demonstrating that fixtures and cleanup are genuinely idempotent.

## 8. Documentation and generated artifacts — mandatory

- README contains a concise **Frontend Quickstart (Two Angular Apps)** covering database/API startup, frontend dependency installation, both serve commands and ports, direct API use without a proxy, `npm run test:all`, E2E dependency installation, Chromium installation, and E2E execution.
- Follow the documented commands in the stated directories. They must match actual package scripts and succeed with the three live services running.
- The documentation clearly states that Playwright expects manually running/reused live services and uses the real shared database with serial tests and cleanup.
- Playwright reports/results and other generated diagnostics are ignored and absent from the committed diff. Source configuration, specs, helpers, and lockfile remain tracked.

## 9. Build and runtime verification — mandatory

With dependencies installed, independently obtain successful exit statuses for:

- `npm run build:all` from `riva_client`
- `npm run test:all` from `riva_client`
- `npm test` from `riva_test/BookingClientTest` while PostgreSQL, the API, Timeline, and Stays are running

There must be zero build errors, unit-test failures, unhandled request errors, E2E failures, or missing required scenario groups. Installation and browser setup must work from the new E2E project's own dependency manifest.

## 10. Full-diff architecture and Target Workspace instruction audit — mandatory

The Evaluator must audit the **entire git diff** against the Target Workspace `AGENTS.md` and any applicable `CLAUDE.md`, not merely the files believed to implement the main scenarios. Confirm all of the following:

- **Scope:** changes are limited to the Tonight implementation and its existing Riva Stays tests, `riva_test/BookingClientTest/`, README quickstart documentation, and Playwright artifact ignores. Every backend C#/SQL/config/test file is unchanged. Resource Timeline and shared `booking-api` production code are unchanged.
- **DRY compliance:** Tonight reuses `nextStart()` and existing UTC formatting/application flows. E2E API access, UTC interval construction, response capture, selectors/drivers, resource tracking, and teardown are centralized rather than copied into divergent per-test implementations.
- **Helper and fixture reuse:** existing Angular booking fixtures and HTTP-testing setup remain in use where applicable; no unrelated fixture is duplicated or weakened. E2E helpers derive live room/user identities from API responses rather than maintaining a second reference-data source.
- **Coding conventions:** Angular remains standalone and RxJS-only, with no Signals or zone.js. Each TypeScript class/interface is in its own file. New/modified TypeScript files have summary comments, and new/modified methods and test helpers have JSDoc describing summary, inputs, and output. Production code remains under `src/app`; Angular tests remain under `src/tests`.
- **Readability and accessibility:** Playwright uses stable accessible/native locators where practical, readable drag geometry, and existing native dialog interactions. There are no production changes that weaken dialog semantics, add inline handlers, or expose user identity.
- **Human-readable scope control:** no unrelated refactoring, generated dependency output, API proxy, backend workaround, polling mechanism, or out-of-scope feature was introduced.

Any unresolved workspace-instruction violation, backend modification, missing critical live behavior, or failed consecutive live run is a failure even if some individual commands pass.