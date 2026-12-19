# Eval Rubric — RIVA-FE-3b

## Decision rule

Evaluate the finished behavior and full diff, not merely the presence of new code or green assertions. All critical behavioral requirements and mandatory audits must pass. A score of at least 90/100 is required for acceptance; any critical failure is an overall failure regardless of score.

## 1. Scope and governing requirements — 5 points

**Critical:** The change affects only `riva_client/projects/riva-stays/`. There are no backend, booking-api, Resource Timeline, Playwright, or unrelated documentation modifications. The implementation follows the ticket's immediate-cards decision rather than preserving the superseded zero-initial-cards behavior. Existing APIs and endpoints are sufficient; no proxy or hardcoded production data is introduced.

## 2. Correct implicit Today availability — 20 points

**Critical:** With every finder control blank, the effective interval begins at the first quarter-hour strictly after the injected UTC now and ends at the next UTC midnight. This occurs automatically after API data loads without populating the controls.

Award full credit only if:

- Every API room is evaluated independently using active, non-cancelled BookingSlots.
- Cards appear exactly for rooms with a bookable interval of at least 15 minutes.
- Partial rooms display all remaining open windows with correct half-open clipping and ordering.
- Rooms without a bookable interval are omitted and included in a subtle nonzero unavailable count.
- All-unavailable and zero-room states remain distinguishable.
- No user identity leaks through visible or accessibility content.

Deduct for incorrect aligned-now handling, local-time arithmetic, parent-span occupancy, sub-15-minute gaps producing cards, or a user action being required to reveal initial results.

## 3. Final-quarter-hour recovery — 10 points

**Critical:** Between 23:45 and the next midnight UTC, the blank state does not run availability or jump logic with a zero-duration interval.

With one or more API rooms, it must show no cards, show the empty state with an enabled `Jump to Next Available Window`, omit the fully-booked count, and avoid wording that declares all rooms booked. Its recovery search must start at next-day midnight and use exactly a one-hour duration. Zero API rooms must still produce no meaningless jump or fully-booked claim.

## 4. Blank-state reservation — 10 points

**Critical:** Activating `Book Stay` from the blank finder opens the native Reserve dialog without changing any outer finder value.

The dialog must receive the same implicit range/open-window context as the clicked card, prefill the full range when wholly open or the earliest open interval otherwise, remain editable, and submit only on explicit user action. Creation must retain the direct shared POST path, duplicate-request protection, refresh behavior, editable retained values on failure, API-provided ProblemDetails, privacy-safe conflicts, and transport fallback. Local occupancy or finder eligibility must not become a new submission gate.

## 5. Explicit-input precedence and input constraints — 10 points

**Critical:** Implicit Today is used only when all four finder controls are blank.

Partial, past, malformed, reversed, off-grid, or otherwise ineligible nonblank input stays quietly resultless with no Today fallback. Complete eligible custom input and every existing preset immediately replace implicit filtering and preserve their prior semantics. Native date minima, disabled Today times at or before now, dynamic preset calculations, and accessible quarter-hour options remain functional.

## 6. Next-window behavior — 10 points

**Critical:** Normal blank-state recovery preserves the positive implicit interval's exact duration; the late-evening exception uses exactly one hour.

Both paths must reuse live unfiltered occupancy, search all rooms in ascending 15-minute increments, choose the globally earliest fully open candidate, preserve API-order tie-breaking and the 90-day horizon, populate controls only after a successful jump, and immediately render the resulting explicit-range availability. Failure must leave controls unchanged and provide neutral search feedback. Existing custom-range jump behavior must not regress.

## 7. State consistency and regression safety — 10 points

Cards, unavailable counts, empty states, Reserve inputs, and jump calculations must all derive from one coherent effective-range decision. Returning to all-blank input restores implicit behavior; opening Reserve or calculating a default must not cause implicit values to leak into the outer controls. Active-user changes, My Stays, load failures/retries, post-mutation refreshes, accents, and existing cancellation behavior must remain unaffected.

## 8. Architecture, readability, and DRY — 10 points

The solution should centralize the small amount of new UTC/range-selection logic and reuse `StayPresets.nextStart`, `StayAvailability.openWindows`, `StaySearch.findNextWindow`, shared API services, ProblemDetails parsing, and the existing Reserve prefill algorithm. It must not duplicate occupancy subtraction, HTTP construction, dialog submission, or generic test fixtures.

Production code remains human-readable, standalone/Observable-based, and free of Angular Signals. File/class organization, top-of-file comments, method JSDoc, strict typing, and test placement comply with workspace conventions. Unrelated refactoring or unnecessary production changes reduce this score.

## 9. Meaningful regression coverage — 5 points

The automated suite must genuinely distinguish implicit-Today behavior from explicit ranges and cover normal, partial, fully occupied, all-unavailable, zero-room, reservation, preset/custom replacement, and final-quarter-hour recovery scenarios. Obsolete zero-card expectations must be replaced rather than preserved alongside contradictory behavior. Existing unrelated coverage must not be deleted, skipped, or weakened to pass.

## 10. Build and runtime verification — 10 points

**Critical:** From `riva_client/`, `npm run build:all` and `npm run test:all` both complete with zero errors or failures. Inspect output for hidden skipped suites, unhandled HTTP requests, template/type errors, and warnings that indicate broken behavior. A production build alone is insufficient; a green run obtained by weakening unrelated tests is a failure.

## Mandatory full-git-diff workspace-instruction audit — pass/fail

The Evaluator must inspect the **entire git diff**, including production, tests, configuration, and any incidental files, against the Target Workspace `AGENTS.md`/`CLAUDE.md` instructions. Explicitly verify:

- DRY reuse of existing helpers, services, dialog logic, test fixtures, and HTTP-testing setup
- No duplicated availability, UTC quarter-hour, reservation, API-error, or next-window algorithms
- One class/component/service/interface per file
- Required file-summary and method summary/input/output comments
- Observable-only Angular state with zero Signals
- API-only rooms/users/bookings and direct API URL behavior
- Native dialog, accessibility, privacy, and API-authoritative error conventions
- Tests confined to the prescribed Riva Stays test directory and no unrelated-scope edits

Any unresolved violation of these instructions is a failure even if runtime behavior and aggregate commands pass.