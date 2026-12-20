# Eval Rubric — RIVA-FE-3c

## Evaluation standard

Acceptance requires every critical behavior below, a clean scoped diff, and successful aggregate verification. A green test suite alone is insufficient if the production implementation still depends on unrelated clicks, manually forced test change detection, stale snapshots, or destructive intermediate state. Conversely, an implementation should not be failed merely because refreshed live availability legitimately removes a newly unavailable suite.

## 1. Scope, verification, and regression safety — mandatory

- The full git diff is confined to `riva_client/projects/riva-stays/`; no backend, `booking-api`, `resource-timeline`, workspace/package, Playwright, or unrelated documentation changes are present.
- From `riva_client/`, `npm run build:all` and `npm run test:all` both finish successfully with zero errors, failures, or unhandled HTTP requests.
- Existing Riva Stays behavior for remaining Today, late-evening recovery, custom ranges, presets/jump, slot-level availability, cancellation, pending safety, ProblemDetails, retries, and privacy remains intact. Existing tests were not deleted or weakened to obtain a green run.
- Production behavior is API-driven: no hardcoded rooms/users, frontend overlap/validation banners, local submission gates, new endpoints, proxy, zone.js, or Angular Signals were introduced.

## 2. Zoneless asynchronous rendering — critical

Evaluate actual rendered state after asynchronous completion, not only component fields or method spies.

- On a blank initial finder, all qualifying API rooms render their remaining-Today suite cards as soon as room and occupancy responses arrive, with all four controls still blank and no click or unrelated event required.
- Rooms, active occupancy, active user, scoped bookings, clock, load-error set/clear, Reserve cleanup, creation success/failure, and any refresh busy state all use a reliable zoneless notification mechanism (`markForCheck()` or Observable/async-pipe rendering). Successful callbacks are covered as well as errors.
- Async DOM verification does not routinely call manual `detectChanges()` after each flush to conceal missing notifications. One initial detection to instantiate a fixture is acceptable; subsequent stabilization must reflect the production notification mechanism.
- The availability mathematics and late-evening behavior were not changed to work around the rendering defect.

## 3. Non-destructive My Stays refresh — critical

- With previously loaded nonempty rows, `refresh()` for the same user/mode causes a replacement request but no intermediate empty emission and no visible disappearance of sibling bookings.
- Previous rows remain while the request is pending. Success replaces them with the response; failure publishes the normalized error while retaining the last successful rows.
- A genuine active-user or Active/Past change immediately clears the old scope, issues the correct new request, and preserves stale-request cancellation. No user's rows can leak into another user's view.
- Successful night/full-stay cancellation updates occupancy and scoped stays without blanking unaffected siblings during refresh. Failed cancellation retains data and does not trigger the success refresh.

## 4. Exact Reserve prefill and one-way synchronization — critical

- A complete explicit custom, preset, or jumped range opens Reserve with exactly the four outer values on every suite card, including a partially occupied suite and a suite whose open windows do not contain the full selected range. No explicit selection is redirected to an earliest open interval.
- All-four-blank implicit-Today reservations retain the prior algorithm: full range when fully open, otherwise the chronologically earliest qualifying open interval. Outer controls remain blank.
- While Reserve is open, a new complete eligible outer selection updates its four fields and relevant open-window context without reopening it. Returning to all blank applies implicit-Today synchronization to the fixed suite.
- Partial or ineligible nonblank finder edits produce the established quiet no-results finder state and never cause implicit-Today fallback. An already-open dialog remains open with its last valid values rather than being removed or reset.
- Modal-local edits never mutate outer finder fields. A subsequent real outer selection is authoritative, and reopening uses current outer values rather than stale modal edits. Clock ticks or unrelated input/object changes do not continually overwrite modal edits.
- A known-overlapping explicit range still reaches `POST /v1/bookings` with the exact DTO. API `409` leaves the dialog and entered values intact, renders exact API details/conflict windows, and exposes no booker identity.

## 5. Native select synchronization — critical

- Both finder and Reserve templates explicitly bind `[selected]` for generated Check-in and Check-out time options and for their blank placeholders, using the corresponding `checkInTime`/`checkOutTime` value.
- Native `.value`, selected option, and placeholder state agree with application state after initial async rendering, presets/jump, dialog open, live synchronization, and local edits. Evaluation must consider real DOM state, not just bound TypeScript properties.

## 6. Close and completion preservation — critical

- Keep Searching, idle Escape/native close, native backdrop dismissal, and the pointer fallback all pass through integrated parent/child cleanup. Parent Reserve state is cleared and change detection is scheduled without clearing rooms, occupancy, or finder values.
- Currently valid suite cards remain visible after every idle dismissal path. No dismissal path creates a booking.
- Pending creation still blocks all dismissal paths and does not prematurely clear parent Reserve state.
- Successful creation closes and cleans up once, retains outer finder values, refreshes unfiltered occupancy and current My Stays, and does not transiently blank cards. Final cards reflect refreshed availability: unaffected available suites remain, while a newly fully occupied suite may disappear legitimately.

## 7. Header Refresh — critical

- The top bar contains an accessible, keyboard-operable button labelled exactly `Refresh` with explicit `type="button"`.
- One accepted activation reloads exactly one room page through `getAllRooms()`, one unfiltered active-bookings request through `getActiveBookings()`, and the current user/mode My Stays scope through `MyStaysStateService.refresh()`, even when My Stays is hidden.
- It does not reload users or use date/room filters. It does not reload the page or clear current data while requests are pending.
- Responses from another session can visibly change rooms/cards/stays without another click. Failures retain last good data, use existing normalized error handling, and do not prevent independent categories from completing.
- Any optional disabled, `aria-busy`, or deduplication behavior is accessible and resets after success and failure.

## 8. Full-diff architecture and instruction audit — mandatory

The Evaluator must audit the **entire git diff** against the Target Workspace `AGENTS.md`/`CLAUDE.md` instructions, not merely inspect changed behavior. Confirm:

- **DRY compliance:** shared API services, UTC helpers, availability calculations, ProblemDetails parsing, fixtures, and existing test setup are reused. There is no parallel occupancy algorithm, HTTP implementation, error parser, generic DTO factory duplication, or repeated divergent close/refresh logic.
- **Helper and fixture reuse:** shared `booking-api` testing fixtures/helpers remain the source for generic rooms/users/bookings/slots and HTTP setup; app-owned helpers are used only for genuinely app-specific behavior.
- **Architecture:** finder selection and implicit/explicit mode resolution are centralized enough that cards, jump, Reserve, and live synchronization cannot silently disagree. My Stays scope changes and same-scope refreshes have clearly separated semantics.
- **Coding conventions:** standalone Angular plus RxJS only; one class/component/service/interface per file; production code stays under `src/app`; specs stay under `src/tests`; every modified/new file has a summary comment and every modified/new method, including test helpers, has JSDoc covering summary, inputs, and output.
- **Accessibility and readability:** native `<dialog>` semantics, `closedby="any"`, outside-pointer fallback, `aria-labelledby`, no redundant `role="dialog"`/`aria-modal`, no inline handlers, readable focused changes, and no unrelated refactoring.
- **Privacy:** no booker identity is introduced into cards, conflicts, text, tooltips, ARIA attributes, or data-driven labels.

Any unresolved violation of these workspace instructions, or any missing critical behavior above, is a failure even if aggregate commands happen to pass.