# Spec — RIVA-FE-4: Cross-App Playwright E2E Suite, Tonight Preset Refinement, and Frontend Quickstart

## 1. Goal and locked decisions

Deliver three focused outcomes:

1. Change Riva Stays' **Tonight** preset to begin at the first bookable quarter-hour strictly after the supplied UTC instant and end at noon UTC on the following day.
2. Add a self-contained, real-HTTP Playwright project under `riva_test/BookingClientTest/` that proves the required Resource Timeline, Riva Stays, and cross-app behavior against the live Angular applications, .NET API, and PostgreSQL.
3. Document reproducible frontend startup, unit-test, and E2E commands in `README.md`.

The following interpretations are fixed:

- **Chromium only** is required.
- Playwright targets manually started or already-running services at `http://localhost:4200`, `http://localhost:4201`, and `http://localhost:5050`. Do not add Playwright `webServer` auto-start, an Angular proxy, or new startup orchestration.
- Cross-app synchronization means a fresh Timeline navigation and an explicit Riva Stays **Refresh** or reload. Do not add polling, websockets, or other background synchronization.
- Shared-database scenarios run serially with one Playwright worker. Use UTC browser time and a stable desktop viewport suitable for timeline drag geometry.
- `GET /v1/bookings/{id}` after a UI `201 Created` is sufficient persistence proof. Direct SQL access is neither needed nor permitted as a test requirement.
- API-created bookings may be used only for controlled occupancy fixtures and cleanup. The principal booking journeys specified below must be performed through the UI.
- Playwright report/output ignores in `.gitignore` are in scope as supporting cleanup.

## 2. Scope and file boundaries

### In scope

- `riva_client/projects/riva-stays/src/app/finder/stay-presets.ts`
- The corresponding existing tests in:
  - `riva_client/projects/riva-stays/src/tests/stay-search.spec.ts`
  - `riva_client/projects/riva-stays/src/tests/app.component.spec.ts`
- A new self-contained Node/Playwright project, including its lockfile, configuration, specs, helpers, and fixtures, under `riva_test/BookingClientTest/`
- `README.md`
- `.gitignore`, only for Playwright-generated artifacts

### Out of scope

- Any backend C#, SQL, backend configuration, backend test, schema, endpoint, or seed-data change.
- Changes to Resource Timeline or `booking-api` production code.
- Unrelated Riva Stays production refactors. `AppComponent.applyPreset()` and `setRangeFromInterval()` already provide the required preset application path and should not need a new branch.
- New frontend dependencies in `riva_client`, API mocking, Angular Signals, zone.js, polling, authentication, room/user creation, test-database reset endpoints, or a cross-browser matrix.
- Air Fleet Dispatcher work.
- Committed Playwright reports, traces, screenshots, videos, downloads, or test-result output.

## 3. Tonight preset production behavior

Update `StayPresets.tonight(nowUtc)` so that:

- `startUtc` is exactly `StayPresets.nextStart(nowUtc)`, formatted through the existing UTC helper.
- `endUtc` is `12:00:00Z` on the UTC calendar day after `nowUtc`.
- The old `max(nextStart, today at 15:00Z)` rule and the old `11:00:00Z` checkout are removed.
- `nextStart()` retains its current strictly-after behavior, including advancing by 15 minutes when `nowUtc` is already quarter-hour aligned.
- Existing uppercase trailing-`Z`, minute-only formatting is retained.
- Weekend and Day-Use behavior remains unchanged.

Required deterministic examples include:

| Supplied now | Tonight check-in | Tonight check-out |
|---|---|---|
| `2026-12-17T10:07:44Z` | `2026-12-17T10:15:00Z` | `2026-12-18T12:00:00Z` |
| `2026-12-17T15:00:00Z` | `2026-12-17T15:15:00Z` | `2026-12-18T12:00:00Z` |
| `2026-12-17T23:50:00Z` | `2026-12-18T00:00:00Z` | `2026-12-18T12:00:00Z` |

The late-evening case intentionally uses the same following UTC calendar date for both start and checkout.

### Unit/component regression updates

- Update the Tonight cases in `stay-search.spec.ts` to cover unaligned, exactly aligned, and late-evening/midnight-crossing inputs with the new values. Do not weaken the existing strictly-after `nextStart()` coverage.
- Update the Tonight row in the `app.component.spec.ts` preset table to expect finder values `2026-12-17`, `10:15`, `2026-12-18`, `12:00`, and the corresponding exact UTC range.
- Adjust that row's occupancy fixture so it remains outside the new Tonight range and still proves the selected room has the entire requested range open. For example, a `09:45Z`–`10:15Z` implicit-Today booking ends at, rather than overlaps, the new start.
- Update the open-Reserve synchronization expectations around the existing Tonight interaction to `10:15` and `12:00` in both finder and dialog controls.
- Preserve all unrelated preset, availability, Reserve, cancellation, privacy, and late-evening regression coverage.

## 4. Self-contained Playwright project

Create a conventional project in `riva_test/BookingClientTest/` containing at minimum:

- `package.json` and its generated `package-lock.json`
- `playwright.config.ts`
- One or more `*.spec.ts` files covering every scenario in section 6
- Focused shared support for live API access, dynamic UTC windows, created-resource tracking/cleanup, and repeated UI operations

The project must declare its own compatible `@playwright/test` development dependency and must not rely on a dependency installed in `riva_client` or elsewhere. Provide an `npm test` script that runs Playwright. Additional readable scripts are optional.

### Configuration

`playwright.config.ts` must:

- Default the application and API endpoints to:
  - Timeline: `http://localhost:4200`
  - Stays: `http://localhost:4201`
  - API: `http://localhost:5050`
- Optionally permit environment-variable overrides without changing the defaults.
- Use a single Chromium project, `workers: 1`, and serial execution for scenarios sharing PostgreSQL state. Do not enable parallel workers.
- Use `timezoneId: 'UTC'` and a stable viewport, such as `1440x900` or larger.
- Avoid automatic application startup through `webServer`.
- Produce useful failure diagnostics, such as trace/screenshot retained on failure, while writing them only to ignored output directories.
- Fail clearly when a required live service is unavailable. A lightweight preflight is acceptable, but it must not replace scenario assertions.
- Avoid retry configurations that conceal non-idempotent behavior or turn a failing first run green.

### Real-network requirement

- Do not use `page.route()`, mocked `APIRequestContext`, fixture JSON substituted for HTTP responses, or a fake backend for the covered journeys.
- Browser interactions must reach the real Angular apps and real API. Playwright's API request context may query the API, create omission fixtures, inspect persistence/conflicts, and clean up tracked bookings.
- Use existing accessible names, control names, native dialogs, and stable `data-testid`/ID attributes. Do not add production test hooks solely to simplify these tests.
- Centralize repeated selectors and operations in readable helpers rather than copying long selector/action sequences between specs.

## 5. Dynamic fixtures, API support, and cleanup

### UTC window generation

All booking fixtures must be generated at runtime:

- Use future, quarter-hour-aligned UTC timestamps in `YYYY-MM-DDTHH:mm:00Z` format.
- Start sufficiently ahead of the current instant to avoid crossing the API's strictly-future boundary during a test.
- Keep every booking between 15 minutes and 14 days and every Stays finder checkout within its 90-day eligibility horizon.
- Use isolated, disjoint room/time windows for Timeline, Stays, and cross-app scenarios. A run-unique offset and an active-booking availability check should be combined so an accidental collision advances to another free aligned window rather than relying on luck.
- Use at least three per-UTC-day slots for the multi-day Stay scenario so dropping one night leaves multiple observable nights active.
- Never use fixed prototype dates.

### API helper responsibilities

Centralize the following rather than duplicating raw HTTP code in specs:

- Fetch all rooms with exactly `/v1/rooms?page=1&pageSize=50` and all users with `/v1/users`.
- Read active bookings when selecting an isolated free window.
- Create an explicitly identified occupancy fixture through `POST /v1/bookings` when required.
- Capture a booking ID from every UI-driven `201` response.
- Read persisted state through `GET /v1/bookings/{id}`.
- Cancel tracked parents or slots through the existing DELETE routes.

Do not hardcode room/user objects into tests. The required seeded cardinality of five rooms and 15 users may be asserted, but actual IDs, names, selected users, and selected rooms must come from the API responses.

### Resource tracking and teardown

- Register every API- or UI-created booking ID immediately after creation.
- Use fixture-level teardown that runs even when an assertion fails.
- Best-effort cancellation must target only resources created by that test/run. Never wipe tables, reset shared data, or cancel unrelated bookings.
- A parent DELETE result of `204` or an already-cancelled `409` is acceptable during cleanup. Other unexpected cleanup failures must be surfaced clearly.
- Track slot cancellations where useful, but a final parent cancellation may clean up all remaining active slots.
- Repeated runs must be safe. Soft-deleted audit rows may remain; no active test booking should remain after successful teardown.

## 6. Required Playwright scenarios

### A. API-driven boot for both applications

For each application, observe the real rooms and users responses and compare them with direct API results:

1. Assert the rooms response contains exactly five items with unique IDs and names, and the users response contains exactly 15 active users with unique IDs and names.
2. Assert each app's Active User options match the API users exactly in ID/value and visible name, with no duplicate or hardcoded extra option.
3. Assert Resource Timeline renders exactly five unique `[data-testid=room-row][data-room-id]` rows matching the API room IDs and names in API order.
4. Assert Riva Stays requests the same full room page and that any initially rendered suite card has a unique ID belonging to the API room set with matching room content. Do **not** require five initial Stays cards: cards are availability-filtered.
5. Assert all four Stays finder controls begin blank while currently qualifying suite cards may render immediately. Blank inputs must not be misinterpreted as a requirement for zero cards.

### B. Resource Timeline create, privacy scope, cancel, and reopen

Using a free dynamic single-day window and two distinct users returned by the API:

1. Load Timeline, select the dynamic UTC date, and use a real pointer drag on the chosen room's open timeline track. Stable geometry may use the existing Fit 24h mode and track bounding box.
2. Verify the slide-over drawer opens with the intended room and quarter-hour start/end controls; correct only through the existing drawer controls if necessary to express the intended valid selection.
3. Submit through the drawer, capture the real `201` response and booking ID, and verify `GET /v1/bookings/{id}` returns the same room, creator, start, and end with active persisted slot state.
4. Switch Active User to the second API user without reloading or mocking data.
5. Verify the created room/time block is visibly labelled **Occupied**, is anonymous in its text/title/ARIA representation, and exposes neither the creator's name nor creator ID.
6. Open the second user's Bookings view and verify the created booking is absent.
7. Switch back to the creator and cancel that booking through its existing Timeline cancellation action and native confirmation `<dialog>`.
8. Without reloading the page, verify the exact occupancy block disappears and the room/time is open again. Verify through the API that the booking/slots are cancelled.
9. Retain the ID for idempotent teardown even though the UI cancellation should already have completed it.

### C. Riva Stays availability, multi-day booking, and two-level cancellation

1. On initial load, assert Check-in Date, Check-in Time, Check-out Date, and Check-out Time are blank.
2. Prove past input restrictions using actual native state:
   - Both date inputs have the current UTC date as their `min`.
   - An attempted earlier date is invalid/unselectable under the native control constraints.
   - With Today selected, elapsed quarter-hour time options are disabled while the next eligible option remains enabled. Avoid a fragile exact-minute boundary.
3. Create an API occupancy fixture covering an entire selected future range for one API room. Use another wholly free room for the principal UI booking.
4. Enter a future multi-day range through the four finder controls and verify:
   - At least one available suite card renders from live data.
   - The fully occupied room has no suite card for that range.
   - The wholly free target room renders a card with the full selected open UTC window.
5. Open **Book Stay** for the free target room and reserve through the native dialog using the explicit selected range. Capture the UI `201` and persisted booking ID.
6. Verify the API booking spans the intended multi-day range and contains the expected active per-day slots.
7. Open **My Stays** and verify an active stay card with the captured booking ID and its active nights is shown.
8. Choose one unstarted night using **Drop This Night · <date>**, confirm with **Cancel Only Selected Day** in the shared native dialog, and verify:
   - The selected slot is cancelled.
   - All remaining nights remain active and visible.
   - The parent stay remains active.
9. Choose **Cancel Entire Stay**, confirm with **Cancel Entire Booking**, and verify the remaining stay is removed from Active My Stays and all remaining slots are cancelled through the API.
10. Leave teardown to tolerate the already-cancelled parent.

### D. Cross-app consistency and privacy-safe 409 proof

Use an isolated full-range booking whose cancellation will make its suite available again:

1. In Riva Stays, create the booking through the UI for a chosen room and exact future range; capture its `201` and ID.
2. Open/freshly navigate Resource Timeline to the same UTC date. Without requiring polling, verify that exact room/time is blocked by the newly created booking.
3. Begin a Timeline drag on a genuinely open part of that room's track to open the drawer. Then edit the drawer controls to overlap the Stays booking and submit. Do not start the drag on an occupancy block.
4. Capture the real failed `POST /v1/bookings` response and assert:
   - HTTP status is `409`.
   - The ProblemDetails body includes the occupied conflict window covering the known Stays booking bounds.
   - Neither the serialized response nor its conflict objects contain `bookedByUserId`, `bookedByUserName`, the creator's GUID, or the creator's name.
5. Assert the visible `.drawer-alert[role=alert]` renders API-supplied conflict title/detail and the occupied UTC window through the existing conflict list. The visible alert and conflict-window content must likewise contain no creator name/GUID or other booker identity.
6. Verify no booking was created for the rejected request.
7. Cancel the original booking in Resource Timeline through the native cancellation dialog.
8. Return to the existing Stays page with the same finder range and activate its explicit **Refresh** button, or reload it. Verify the exact suite card reappears with the relevant range open. No automatic background update is required.

## 7. Documentation and artifact hygiene

Add a concise `README.md` section headed **Frontend Quickstart (Two Angular Apps)**. It must document, from the repository root unless another directory is shown:

1. Live prerequisites:
   - `docker compose up -d --wait`
   - `dotnet run --project riva_BookingService`
   - API available at `http://localhost:5050`
2. Angular setup:
   - `cd riva_client`
   - `npm install`
3. Two separate terminals for simultaneous apps:
   - `npm run start:timeline` → `http://localhost:4200`
   - `npm run start:stays` → `http://localhost:4201`
4. Both apps call the API directly at `http://localhost:5050`; no Angular dev proxy is used.
5. Angular tests with `npm run test:all` from `riva_client`.
6. E2E setup and execution from `riva_test/BookingClientTest`:
   - `npm install`
   - `npx playwright install chromium`
   - `npm test`
7. State that the API/PostgreSQL and both Angular apps must already be running, that E2E uses real HTTP and a shared live database, runs serially in Chromium, and cleans up bookings it creates.

Add repository ignores for the E2E project's `playwright-report/`, `test-results/`, and any other generated Playwright report directory actually configured. Do not ignore source specs, helpers, configuration, or lockfiles.

## 8. Engineering conventions

- Follow all Target Workspace `AGENTS.md` instructions.
- Keep one class/component/service/interface per TypeScript file.
- Add a top-of-file summary comment to every new or modified TypeScript file and JSDoc to every new or modified method/helper describing summary, inputs, and output.
- Reuse the existing Angular UTC helper and Riva Stays preset flow. In Playwright, centralize API DTO handling, timestamp formatting, room/user selection, UI response capture, and cleanup rather than creating parallel divergent helpers.
- Keep tests deterministic, human-readable, and behavior-focused. Use accessible/native locators where practical and existing stable data attributes for room, booking, and slot identity.
- Do not relax application validation, expose booker identity, hardcode frontend data, suppress required assertions, or modify production behavior to accommodate a poorly isolated E2E fixture.

## 9. Acceptance and verification

The implementation is complete when all of the following succeed:

```sh
cd riva_client
npm install
npm run build:all
npm run test:all
```

With PostgreSQL, the API, and both Angular apps running:

```sh
cd riva_test/BookingClientTest
npm install
npx playwright install chromium
npm test
```

The Playwright run must execute all four required scenario groups with no skipped required journey, no real-network mocking, and no unexpected active bookings left after teardown. A consecutive second run must also pass without manual database cleanup. The README commands must match the commands actually used.

The final diff must contain only the scoped Tonight production/test changes, the new E2E project, README quickstart, and Playwright artifact ignores. Backend files and backend tests must be byte-for-byte unchanged.