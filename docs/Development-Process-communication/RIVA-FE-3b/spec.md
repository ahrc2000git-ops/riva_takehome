# Spec — RIVA-FE-3b: Immediate Remaining-Today Suite Cards

## 1. Goal

Change Riva Stays so a first-time visitor sees bookable suite cards without entering dates, while all four finder controls remain blank. When no explicit eligible range has been entered, availability must represent the remaining bookable portion of the current UTC day.

This ticket supersedes the conflicting zero-initial-cards and initial-prompt requirements in `docs/RIVA-FE-3/spec.md` §6 and §13. The locked S1/S1-S2b behavior in `docs/UI-requirements/Frontend-Grilling-Session.md` and this ticket govern. Do not edit the older spec or other unrelated documentation as part of this change.

## 2. Scope and reuse

### In scope

Production and test changes only under `riva_client/projects/riva-stays/`, principally:

- `src/app/app.component.ts`
- `src/app/app.component.html`
- A focused pure remaining-today calculation in `src/app/finder/stay-search.ts` or another app-owned single-class finder file
- `src/tests/stay-search.spec.ts`
- `src/tests/app.component.spec.ts`
- `src/tests/reserve-dialog.component.spec.ts`

CSS may be adjusted only if needed to present the new states clearly.

### Out of scope

- Backend C#, backend tests, SQL, schema, API contracts, or configuration
- `projects/booking-api/`
- `projects/resource-timeline/`
- Playwright/FE-4 work
- Unrelated documentation
- New endpoints, dependencies, proxies, hardcoded rooms/users, or client-generated booking validation errors

Reuse the existing startup requests and helpers:

- `RoomsApiService.getAllRooms()` for `GET /v1/rooms?page=1&pageSize=50`
- Unfiltered `BookingsApiService.getActiveBookings()` for `GET /v1/bookings`
- `StayPresets.nextStart(nowUtc)` for the first quarter-hour strictly after now
- `StayAvailability.openWindows(...)` unchanged for slot-level clipping, merging, subtraction, and the 15-minute minimum
- `StaySearch.findNextWindow(...)` for next-window searches
- Existing `ReserveDialogComponent`, shared creation service, and ProblemDetails handling
- Existing booking fixtures and HTTP-testing helpers in tests

No shared-library or Reserve production change is expected.

## 3. Finder range resolution

The four finder controls are Check-in Date, Check-in Time, Check-out Date, and Check-out Time.

Keep the existing explicit-range eligibility rules unchanged. Introduce a clear distinction between the **explicit eligible range** and the **effective range used for display, reservation, and jump**.

### All four controls blank

Calculate an implicit remaining-Today range from the injected UTC clock:

- `startUtc = StayPresets.nextStart(nowUtc)`
- `endUtc =` the next UTC midnight, equivalent to Today at `24:00:00Z` or the next day at `00:00:00Z`
- Use half-open interval semantics `[startUtc, endUtc)`
- Format displayed/API timestamps as uppercase trailing-`Z` UTC, minute-only where applicable

`nextStart` floors now to a quarter-hour and adds 15 minutes, including when now is already aligned. All date arithmetic must use UTC fields and the injected `StayClockService`; do not read the host clock directly in the component or pure helper.

This implicit range applies whenever all four controls are blank, including initial load and a later return to the all-blank state. Calculating or using it must never populate or mutate any finder control.

### Any control populated

- If all four controls form a complete eligible custom range, use that explicit range exactly as before.
- If input is partial, past, reversed, off-grid, outside the existing duration/horizon limits, or otherwise ineligible, retain the current quiet no-results behavior.
- Do not fall back to Today for partial or ineligible input.
- Do not show suite cards, a fully-booked count, or a jump empty state for that invalid explicit state. Existing API load-error reporting remains unaffected; quiet means no invented finder validation banner.

A complete custom range or preset immediately replaces implicit Today filtering.

## 4. Immediate blank-state availability

After the existing room and occupancy responses are applied, render availability without requiring any finder interaction.

For the normal positive-duration implicit range:

1. Calculate every API room independently with `StayAvailability.openWindows(room.roomId, implicitRange, activeBookings)`.
2. Render one card for every room with at least one returned open interval of at least 15 minutes.
3. Preserve API room order and existing deterministic accents.
4. Each card must retain:
   - Title `The <roomName> Suite`
   - Badge `room: <roomName>`
   - Every remaining open UTC window for the implicit range
   - A `Book Stay` button
5. Omit rooms with no bookable 15-minute interval; do not render placeholders.
6. Show the existing subtle omitted-room count when greater than zero, with correct singular/plural wording. In the normal blank state this count covers rooms unavailable for the remaining-Today range.
7. If at least one API room exists and none is bookable for the positive-duration implicit range, show the no-availability empty state and the one-click `Jump to Next Available Window` action.
8. If the API returns zero rooms, retain the existing empty-API-response behavior: do not claim rooms are fully booked and do not offer a jump.

The obsolete initial empty prompt must not replace these blank-state results. The clean prompt may remain for partial or ineligible nonblank input.

Availability must continue to use only non-cancelled BookingSlots from non-cancelled bookings. Parent spans alone must not imply occupancy, endpoint-touching intervals must not conflict, cancelled/omitted slots must reopen, and positive gaps shorter than 15 minutes must not create cards.

## 5. Late-evening zero-duration state

From `23:45:00` through `23:59:59.999` UTC, `nextStart(nowUtc)` is the next midnight and therefore equals the implicit range end. Handle this as a dedicated state; do not pass a zero-duration range into availability or next-window search.

When API rooms exist in this all-blank, zero-duration state:

- Render no suite cards.
- Show the no-availability empty state.
- Show an enabled button labelled exactly `Jump to Next Available Window`.
- Do not show an unavailable/fully-booked room count.
- Do not claim that every room is fully booked. Empty-state copy should communicate that no bookable time remains Today.
- Keep all four finder controls blank until a successful jump explicitly populates them.

The jump for this special state must use a fallback search interval of:

- `startUtc = nextStart(nowUtc)`, which is the next day at `00:00:00Z`
- `endUtc = startUtc + 1 hour`

Thus the fallback duration is exactly one hour and the earliest candidate starts at next-day midnight. Use the existing globally earliest, 15-minute-stepped, live-occupancy search and 90-day horizon. Do not use a zero-minute, remaining-Today, four-hour, or 24-hour duration.

With zero API rooms, retain the empty-API-response behavior and no jump.

## 6. Reserve from blank finder controls

Clicking `Book Stay` while all four outer finder controls are blank must open the existing native Reserve dialog.

- Remove the current dependency on a non-null explicit range that prevents the dialog from opening.
- Supply the dialog with the exact positive-duration implicit range and open windows used for the clicked card. Capturing that effective range when the card is activated is acceptable and avoids a later clock tick changing the dialog inputs.
- Keep the four outer finder controls blank before, during, and after opening the dialog.
- Prefill only the dialog controls internally:
  - If the complete implicit range is open, prefill that full range.
  - Otherwise prefill the chronologically first displayed open interval of at least 15 minutes, not a later window and not an occupied portion of the original range.
- Keep the suite fixed and all dialog date/time controls editable.
- Do not create a booking until explicit dialog submission.

Submission must continue directly through the shared `POST http://localhost:5050/v1/bookings` path with `{ roomId, userId, startUtc, endUtc }`. Preserve all existing pending/deduplication behavior and API-authoritative RFC 7807 errors, including privacy-safe conflict windows and transport fallback. Do not add frontend overlap/validation gates or messages.

After successful creation, preserve the existing coordinated occupancy/My Stays refresh. Blank outer finder values must remain blank; refreshed implicit-Today cards should reflect the new occupancy.

## 7. Explicit ranges, presets, and jump regression behavior

Existing behavior must remain unchanged for complete custom ranges and all presets:

- `Tonight`
- `Weekend · 2 Nights`
- `Day-Use · 4h`

Presets still populate all four outer controls and immediately filter to their preset range. Custom dates/times still recalculate dynamically. Existing native date minima and disabling of Today times `<= nowUtc` remain intact.

For a normal all-booked blank state with a positive implicit range, `Jump to Next Available Window` uses the implicit range's exact duration and the existing same-duration search semantics. On success it populates all four controls with the winning range and rerenders cards. Thereafter that explicit jumped range governs, not the implicit Today range.

For custom ranges, retain globally earliest cross-room selection, original API room-order tie-breaking, 15-minute candidate increments, unfiltered occupancy, the 90-day horizon, and neutral feedback when no candidate exists. No jump should issue a new date-filtered occupancy request.

## 8. Implementation and code-quality constraints

- Centralize blank/effective-range resolution so cards, omitted count, empty state, Reserve, and jump cannot disagree.
- Keep pure UTC boundary arithmetic independently testable. A focused `StaySearch` helper should accept an explicit `Date | string | number` and return the remaining-Today interval, including the detectable zero-duration boundary; fallback jump arithmetic must likewise be deterministic.
- Reuse existing availability and dialog algorithms rather than duplicating slot subtraction or prefill logic.
- Use Angular standalone components and RxJS Observables only. No `signal()`, `computed()`, or `effect()`.
- Keep one class/component/service/interface per file.
- Every new or modified file must have a top-of-file summary comment. Every new or modified method must have JSDoc describing its summary, inputs, and output, including test helper methods where applicable.
- Keep implementation human-readable and avoid unrelated refactoring.
- Keep all test files under `projects/riva-stays/src/tests/*.spec.ts`; production code remains under `src/app/`.
- Do not expose booker identity in cards, counts, empty states, dialog conflict rendering, text, tooltips, ARIA attributes, or data-driven labels.

## 9. Required automated coverage

Update and extend the existing deterministic tests without deleting unrelated regression coverage.

### `stay-search.spec.ts`

Cover the pure implicit-window and fallback boundaries, including:

- Aligned and unaligned normal daytime values, proving strictly-after quarter-hour behavior and next-midnight end
- The final positive 15-minute remaining-Today interval before the late-evening boundary
- Zero duration at `23:45` and later within the final quarter-hour
- Exact next-day `00:00` to `01:00` fallback range
- UTC day rollover without host-timezone dependence

### `app.component.spec.ts`

Replace the obsolete assertion requiring zero initial cards. Verify at minimum:

- All four controls start blank while cards appear automatically after startup API loads for every room with a bookable remaining-Today interval
- Exact default open-window bounds and partial-window rendering
- Omission and subtle count for a room with no bookable interval remaining Today
- All-rooms-unavailable blank state and working normal same-duration jump
- Zero-duration late-evening empty state, no fully-booked count, and the enabled one-hour fallback jump
- Zero API rooms do not produce a fully-booked count or meaningless jump
- Clicking `Book Stay` with blank outer controls opens Reserve with the suite and first open remaining-Today window while outer controls remain blank
- Partial or ineligible nonblank controls remain quiet and never fall back to Today
- Complete custom ranges and each preset replace the default windows/filtering immediately, using scenarios whose default and explicit availability differ
- Existing custom jump, creation refresh, privacy, load retry, and My Stays behavior remains covered

### `reserve-dialog.component.spec.ts`

Add explicit remaining-Today context coverage showing that an implicit range with multiple open windows prefills the earliest open interval, while the existing full-open-range behavior, editability, direct POST DTO, pending safety, and ProblemDetails coverage remain intact.

Tests must use fixed injected clocks and mocked HTTP/services, not a live database. Reuse shared fixtures rather than duplicating generic DTO factories.

## 10. Acceptance verification

From `riva_client/`, both commands must complete with zero build errors, test failures, or unhandled request errors:

```sh
npm run build:all
npm run test:all
```

The final diff must be confined to `riva_client/projects/riva-stays/` and must not weaken unrelated booking-api or Resource Timeline tests to obtain a green run.