# Spec — RIVA-FE-3c: Riva Stays Zoneless Refresh, Exact Reserve Synchronization, Close Preservation, and Header Refresh

## 1. Goal and precedence

Fix all five reported Riva Stays defects without changing the API or the other Angular projects:

1. Make every asynchronous UI update reliable under Angular 22 zoneless change detection, including initial suite-card rendering and post-cancellation refreshes.
2. Stop same-scope My Stays refreshes from transiently emitting an empty list and making unrelated bookings disappear.
3. Synchronize the finder and Reserve dialog in one direction, with exact explicit-range prefill even when the selected range is partially occupied.
4. Preserve the current finder results across every idle Reserve dismissal path and across successful booking completion, subject only to recalculated live availability.
5. Add an accessible top-bar **Refresh** action that reloads rooms, unfiltered active occupancy, and the current My Stays scope.

This ticket supersedes `docs/RIVA-FE-3/spec.md` only where its old partial-card rule redirected an **explicit** partially occupied selection to `earliestOpen`. The remaining-Today behavior in `docs/RIVA-FE-3b/spec.md`, including implicit earliest-open prefill, remains authoritative. All other existing Riva Stays behavior and regression coverage must be retained.

## 2. Scope and constraints

### In scope

Production and test changes only beneath:

- `riva_client/projects/riva-stays/src/app/`
- `riva_client/projects/riva-stays/src/tests/`

The principal files are `app.component.ts/.html`, `reserve-dialog.component.ts/.html`, `my-stays-state.service.ts`, and their existing specs. CSS or another focused app-owned helper may be changed only when needed for these requirements.

### Out of scope

- Backend C#, SQL, configuration, or backend tests.
- `projects/booking-api/`, `projects/resource-timeline/`, Playwright, package/workspace configuration, or unrelated documentation.
- New endpoints, polling, websockets, zone.js, Angular Signals, proxies, dependencies, hardcoded rooms/users, or frontend-generated booking validation/conflict messages.

Retain standalone components, RxJS Observables, direct shared-library API calls, native-dialog accessibility, pending dismissal guards, one class per file, top-of-file summary comments, and JSDoc on every new or modified method describing its summary, inputs, and output. Reuse shared fixtures, API services, ProblemDetails parsing, UTC helpers, and availability mathematics rather than duplicating them.

## 3. Locked interpretations of the ticket

1. **Preservation does not override live availability.** Closing a modal or starting a refresh must not itself blank cards or stays. After refreshed occupancy arrives, cards must be recalculated normally: a suite that no longer has any open interval of at least 15 minutes may legitimately disappear, while other available suites remain.
2. **Failed same-scope My Stays refresh retains prior rows.** Removing `startWith([])` is not sufficient if `catchError(...of([]))` still replaces previously loaded rows. A same-scope failure must publish the normalized load error but keep the last successfully loaded rows visible.
3. **Incomplete or ineligible nonblank finder edits are not an implicit-Today request.** The finder remains quiet with no availability cards, omitted-room count, or jump state. If Reserve is already open, it remains open with its last valid editable values; do not close it, clear it, or replace its values with remaining Today. A later complete eligible selection, or a return to all-four-blank state, synchronizes it again. Retained modal values remain submittable under the existing API-authoritative submission rules.
4. **Header Refresh does not reload users.** It performs exactly the three required refresh categories: rooms, active occupancy, and current user/mode-scoped My Stays. Startup and the existing category-specific retry behavior remain unchanged.
5. **All four controls blank is a valid implicit selection.** If an open Reserve dialog is showing a fixed suite and the user returns all finder controls to blank, synchronize that dialog using the current implicit remaining-Today range and that suite's currently calculated open windows, without populating the outer controls.

## 4. Zoneless change detection and initial rendering

### Required implementation behavior

- Keep the application zoneless; do not add zone.js or introduce Signals.
- Every asynchronous mutation of view-consumed state must reliably schedule Angular change detection. In `AppComponent`, this includes all `next`, `error`, and completion/finalization paths affecting:
  - `activeUser`
  - `scopedBookings`
  - My Stays and other load errors
  - `nowUtc`
  - `rooms`
  - `activeBookings`
  - `loadError` when clearing as well as setting an error
  - Reserve closure state and any header-refresh pending/busy state
- Use `ChangeDetectorRef.markForCheck()` on each applicable subscription/HTTP callback, or move the state to an Observable consumed with the `async` pipe. Existing synchronous `detectChanges()` calls used to prepare a native dialog do not replace the need to schedule asynchronous updates correctly.
- Apply the same rule inside `ReserveDialogComponent` to asynchronous creation success/failure, close notification, and any input-driven live synchronization. Pending state and retained error/input DOM must update without an unrelated click.
- Initial startup must render, immediately after the room and unfiltered occupancy responses are applied, every API room with at least one open 15-minute interval in the positive remaining-Today range. All four finder controls remain blank. No finder interaction, unrelated click, or manual application-wide change-detection nudge may be necessary.
- Preserve existing late-evening zero-duration behavior, partial/ineligible quiet states, API room order, slot-level availability, omitted counts, and no-availability/jump behavior.

### Regression coverage

Use behavioral DOM assertions, not merely a spy on `markForCheck()`. A startup test may call `fixture.detectChanges()` once to instantiate the component and trigger `ngOnInit`, but after flushing asynchronous responses it must await Angular stabilization rather than calling routine manual `detectChanges()` to conceal missing notifications. Assert the resulting suite cards and native control values without an unrelated click. Add equivalent asynchronous DOM coverage for refreshed rooms/occupancy and relevant scoped-stay updates.

## 5. My Stays refresh without destructive empty emissions

Refactor `MyStaysStateService` so scope identity and refresh version have distinct effects.

### Same user and same Active/Past mode

- `refresh()` starts a new request for the current scope and cancels any stale prior request through the existing `switchMap` semantics.
- While that request is pending, `bookings$` retains the last emitted rows. It must **not** emit `[]` before the response.
- On success, replace the rows with the response, including legitimately empty or filtered results.
- On failure, retain the last successful rows and emit the normalized error through `errors$`; do not convert the failure into a bookings wipe.
- Clear stale error state when a new load begins or succeeds according to the existing app-level error behavior, with change detection scheduled.

### Actual scope changes

- Changing active user, switching Active/Past, or losing the active user must immediately clear the previous scope's rows so another user's or mode's bookings cannot remain visible.
- The replacement request must use the new scope, and stale responses must remain cancelled and unable to overwrite it.
- A failed request for a newly selected scope therefore leaves that new scope empty while showing its error; it must not resurrect the previous scope's rows.

### Integrated cancellation result

After a successful night or full-stay cancellation, existing sibling bookings remain visible while occupancy and My Stays are reloading. Once the scoped response arrives, cancelled content disappears and all unaffected siblings remain. There must be no intervening empty-list render. Existing failed-cancellation behavior remains unchanged: no optimistic removal and no success refresh.

Tests must record the emission sequence, beginning with nonempty loaded rows, and prove that same-scope pending refresh and same-scope failure never insert `[]`. Separately prove immediate clearing on user/mode changes, stale-request cancellation, and replacement after success.

## 6. Explicit versus implicit Reserve prefill

### Selection modes

Use one shared distinction everywhere:

- **Explicit:** all four finder controls form a complete eligible custom range, including a range supplied by a preset or Jump to Next Available Window.
- **Implicit Today:** all four finder controls are blank and `StaySearch.remainingToday(nowUtc)` supplies the effective range.
- **Unavailable finder input:** any nonblank partial or ineligible state; it has no effective range and never falls back to Today.

Make the mode explicit at the component boundary so `ReserveDialogComponent` does not infer it from occupancy. Add an input such as:

```ts
@Input({ required: true }) prefillMode!: 'explicit' | 'implicit-today';
```

An equivalently clear app-owned discriminator is acceptable, but the two behaviors must not be ambiguous. `AppComponent` must capture and maintain this mode together with `reserveRoom`, `reserveRange`, and `reserveOpenWindows`.

### Opening from a suite card

- Capture the fixed suite, current effective range, current open windows, and current mode when **Book Stay** is activated.
- In **explicit** mode, prefill all four dialog controls with exactly the outer Check-in Date, Check-in Time, Check-out Date, and Check-out Time. Do this for every rendered suite card, even when the suite is only partially available or `openWindows` does not contain the complete selected range. Never redirect an explicit selection to `earliestOpen`.
- In **implicit-today** mode, retain FE-3b behavior:
  - Prefill the complete implicit range if it is entirely open.
  - Otherwise prefill the chronologically earliest displayed open interval of at least 15 minutes, independent of array order.
  - If no qualifying interval remains during a later live synchronization, retain the existing safe fallback to the selected implicit range rather than inventing another date range; submission remains API-authoritative.
- Opening or prefilling Reserve never writes to the outer finder controls.

### Live one-way synchronization

- On every new complete eligible outer selection—manual controls, preset, or jump—an already-open dialog for the fixed suite must update to that exact explicit range without requiring close/reopen. Update its current `openWindows` from that suite and current occupancy, but do not use partial occupancy to alter the explicit field values.
- On return to all-four-blank, update the open dialog using implicit-Today prefill for the fixed suite.
- On partial or ineligible nonblank finder input, retain the last valid open-dialog values as locked in section 3. Do not remove the dialog through a null `reserveRange` and do not synchronize Today into it.
- Modal-local edits never mutate the four AppComponent finder fields. A later authoritative outer selection overwrites the modal fields; reopening always uses the current outer selection rather than stale prior modal edits.
- Synchronize because the actual finder selection/mode changed or because `open()` was called. Unrelated clock ticks, active-user changes, or occupancy object-identity changes alone must not repeatedly overwrite a user's in-progress modal edits.
- All such updates must schedule zoneless change detection and preserve the fixed room, native dialog accessibility, and pending submission guards.

### Submission and API conflicts

Do not add local occupancy or finder-eligibility gates. A complete parseable explicit range known to overlap must still call `createBooking()` with exactly `{ roomId, userId, startUtc, endUtc }`. On API `409`, keep the dialog open and the exact entered values intact, display the API's RFC 7807 `title`, `detail`, and returned conflict windows in order, and never expose booker identity. Existing direct POST behavior for other semantically invalid but parseable ranges remains intact.

## 7. Native time-option selection

Update both `app.component.html` and `reserve-dialog.component.html`, for both Check-in Time and Check-out Time:

- Keep the `<select [value]>` binding if useful, but add explicit selected bindings to every generated option:

```html
<option
  [value]="option.value"
  [selected]="option.value === checkInTime"
  [disabled]="option.disabled">
```

Use `checkOutTime` for checkout.

- Add the corresponding blank-placeholder binding:

```html
<option value="" [selected]="checkInTime === ''">Select time</option>
```

Use `checkOutTime` for checkout.

The resulting native `.value`, selected `<option>`, and placeholder state must agree with component state after initial asynchronous rendering, manual edits, presets/jump, Reserve opening, live outer-to-modal synchronization, and modal-local edits. Tests must inspect native select values and selected options, not only TypeScript properties.

## 8. Reserve close and booking-completion preservation

Provide one integrated parent/child close-synchronization mechanism covering native and programmatic closes. For example, add a `closed`/`dismissed` output driven by the native dialog `(close)` event and let the parent clear Reserve state idempotently. Avoid maintaining unrelated close cleanup in only one dismissal method.

### Idle dismissal

The following paths must close only while idle, notify the parent, clear `reserveRoom`, `reserveRange`, `reserveOpenWindows`, and mode state, and schedule change detection:

- **Keep Searching**
- Native Escape/`cancel` followed by dialog close
- Native `closedby="any"` backdrop dismissal
- Existing pointerdown/pointerup outside-dialog fallback

They must not clear or reload `rooms` or `activeBookings`, alter finder controls, issue a booking POST, or cause currently valid suite cards to vanish. If finder input is independently partial/ineligible, its existing quiet no-card state still applies; dismissal itself must not change that state.

Pending creation must continue to block Escape, backdrop/fallback dismissal, and Keep Searching, with no parent close cleanup while the request is pending.

### Successful creation

- Close the native dialog, clear pending and parent Reserve state, emit the existing creation notification exactly once, and schedule change detection.
- Retain all four outer finder values, including their all-blank implicit state.
- Refresh unfiltered active occupancy and current My Stays as before; creation does not require a room-list reload.
- Do not blank cards while those refreshes are pending. Apply refreshed occupancy when it arrives. Other available suites remain visible, while a newly fully occupied suite may legitimately be omitted under the normal availability rule.

Integrated tests must exercise Keep Searching, Escape/native close, outside dismissal, and successful completion through the composed AppComponent/ReserveDialogComponent rather than testing only `dismiss()` in isolation.

## 9. Top-bar Refresh button

Add a visible button labelled exactly **Refresh** in the existing top header tools.

- Use `type="button"` and an accessible name. It must be keyboard operable.
- Each accepted activation must invoke, once per category:
  1. `RoomsApiService.getAllRooms()` → `GET /v1/rooms?page=1&pageSize=50`
  2. `BookingsApiService.getActiveBookings()` with no date, room, user, or other filters → `GET /v1/bookings`
  3. `MyStaysStateService.refresh()` for the current active user and Active/Past mode, whether My Stays is currently visible or hidden
- Do not call `loadUsers()`, `retryLoadUsers()`, or otherwise reload users.
- Do not reload the page. Keep current rooms, occupancy, finder values, and My Stays rows visible while replacement requests are pending.
- Apply successful responses through the same normalized state/update paths as startup so externally created rooms and bookings appear immediately. Preserve independent RFC 7807/offline error reporting and category-specific retry behavior. A failed category must not erase last good data or prevent the other categories from completing.
- Disabled/`aria-busy` presentation or duplicate-activation suppression is optional. If implemented, it must be accessible, must cover all three categories, and must reset after both success and failure.

Tests must count only the requests generated by the Refresh activation, verify the exact rooms and unfiltered occupancy requests and current scoped-stay refresh, assert no users request, and prove refreshed DOM content appears without an unrelated click.

## 10. Required automated coverage

Update and expand, without deleting unrelated regression coverage:

### `projects/riva-stays/src/tests/app.component.spec.ts`

Cover at minimum:

- Zoneless initial blank-finder rendering after asynchronous HTTP completion without a final manual detection hack or user click.
- Asynchronous rooms/occupancy/scoped-state DOM updates, including successful error clearing.
- Exact explicit prefill on a partially occupied card, including different outer values and earlier/later open windows.
- Live complete-explicit outer-to-open-modal synchronization, preset/jump synchronization where applicable, all-blank implicit synchronization, and quiet retention during incomplete/ineligible edits.
- Modal-local edit isolation from the outer controls and fresh current-outer prefill on reopen.
- Native select `.value`, selected option, and blank-placeholder synchronization in the finder.
- Keep Searching, Escape/native close, backdrop/fallback, and successful creation preserving applicable suite cards and finder values.
- Successful creation applying refreshed availability without a transient card wipe.
- An integrated cancellation with multiple My Stays rows: siblings remain during refresh and after the cancelled item is removed; no intermediate empty list renders.
- Header Refresh issuing exactly the three required categories, no users reload, current scope selection, and visible refreshed data.

### `projects/riva-stays/src/tests/reserve-dialog.component.spec.ts`

Cover at minimum:

- Explicit exact prefill with partial occupancy and with no complete-range open window.
- Implicit full-open and chronological earliest-open prefill.
- Live explicit and implicit synchronization without replacing the fixed suite or requiring reopen.
- No reset of modal-local edits merely because unrelated inputs such as the clock change.
- Both time selects' native values, selected options, and blank placeholders after open, synchronization, and local editing.
- Direct POST for a known-overlapping explicit range and retained privacy-safe API `409` response.
- Native close output/parent integration hooks and pending dismissal protection.
- All existing pending, retry, ProblemDetails, transport-fallback, and ungated-submission tests.

### `projects/riva-stays/src/tests/my-stays-state.service.spec.ts`

Cover at minimum:

- Nonempty rows followed by same-scope refresh: no intermediate `[]`, pending retention, and replacement only when the response arrives.
- Same-scope failure: normalized error plus retained rows.
- Immediate clearing on actual user/mode change and when no active user exists.
- Correct Active/Past endpoints and stale-request cancellation.

Tests must remain deterministic with mocked APIs/HTTP and fixed clocks, reuse shared booking fixtures and HTTP-testing helpers, require no live database, and remain under `src/tests/`.

## 11. Acceptance and regression safety

From `riva_client/`, both commands must complete with zero build errors, test failures, or unhandled request errors:

```sh
npm run build:all
npm run test:all
```

The final diff must be confined to `riva_client/projects/riva-stays/`. It must not weaken unrelated booking-api or Resource Timeline tests, add zone.js or Signals, duplicate shared API/availability/ProblemDetails logic, expose booker identity, or modify backend, shared-library, Resource Timeline, or unrelated documentation files.