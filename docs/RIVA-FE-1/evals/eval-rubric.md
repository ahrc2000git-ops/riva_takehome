# Independent Eval Rubric — RIVA-FE-1

## Evaluation Method

Evaluate the finished repository, not the implementation plan. Inspect source and configuration, run the frontend from a clean dependency install where practical, and independently probe important boundaries rather than accepting test names or coverage output as proof. The answered ticket clarifications are authoritative: only `booking-api` exists in this phase, Angular/CLI are pinned to 22.3.x, Vitest/jsdom replaces browser/Karma testing, and no numeric coverage threshold is required.

Award up to 100 points. A satisfactory delivery requires at least 85 points and no critical failure. Critical failures are: required build/test commands cannot complete successfully; backend source/tests are modified; production uses Angular Signals; application shells are introduced contrary to the locked scope; conflict parsing can expose user identity; or the cancel component performs the wrong cancellation operation for its displayed scope.

## 1. Workspace, Scope, and Reproducible Tooling — 12 points

- `riva_client/` is a genuine strict Angular CLI workspace with a buildable `projects/booking-api` library, committed dependency lockfile, local CLI, and coherent 22.3.x Angular tooling.
- `build:api`, `test:api`, `build:all`, and `test:all` all work against `booking-api` from a normal local npm invocation without global `ng`, Chrome, or Karma.
- `build:all` and `test:all` are functional now rather than referencing nonexistent applications.
- No `resource-timeline`, `riva-stays`, Air Fleet, Playwright phase, or nonfunctional start scripts were added.
- The shared proxy targets exactly `http://localhost:5050` for `/v1`, with `changeOrigin: true` and `secure: false`.
- Backend source and backend tests are byte-for-byte untouched.

## 2. API Contract Fidelity and HTTP Behavior — 15 points

- Public models match the backend exactly: room/user names, pagination envelope, all booking and slot fields, creation fields, `dateUtc`, `createdAtUtc`, and the four case-sensitive string statuses.
- DTO timestamps remain strings and booking arrays remain arrays; no invented backend fields or numeric statuses appear.
- Rooms requests exactly page 1/pageSize 50 and returns only `items`; users returns the unmodified API collection.
- Every active, user, past, create, parent-cancel, and slot-cancel route uses the correct verb, URL, body, and return shape.
- Optional active/past filters are independently combinable and omitted when absent; blank keys and caller identity parameters are not invented.
- Path values are encoded and 204 responses are handled as empty results.
- All data access is Observable-based and production code contains no hardcoded room/user/booking data.

## 3. Active User Store Correctness — 10 points

- State is backed by private BehaviorSubjects with read-only Observable exposure and deterministic initial values.
- Loading is explicit, preserves API order, auto-selects the first user initially, handles an empty collection, and ignores unknown IDs without side effects.
- Cache reuse and forced reload are distinguishable. Reload preserves a still-valid selection and otherwise applies the first-or-null rule.
- Load errors are normalized and observable to an application, loading always settles, and previous good data/selection survive a failed refresh.
- Retry actually issues a new request and recovers; failed results are not cached permanently.
- Concurrent callers do not cause duplicate requests, and no selection persists across browser reloads.

## 4. UTC Arithmetic and Validation Boundaries — 16 points

Independently examine representative examples, including host-timezone independence:

- Formatting yields exact uppercase trailing-Z UTC output; snapping handles floor, ceil, nearest, exact boundaries, and the 7m30s tie; Now-line flooring never retains sub-quarter-hour drift.
- Duration output is readable and non-misleading.
- Half-open overlap treats containment and partial intersection as occupied but endpoint adjacency as free.
- Day projection is contiguous, ordered, nonempty, split at UTC midnight, and creates no extra slice when end is exactly midnight.
- Invalid, reversed, and zero-length intervals fail deliberately.
- Creation validation enforces exact UTC syntax, real dates, quarter-hour alignment, strict end ordering, and strict `startUtc > nowUtc`.
- Exactly 15 minutes and exactly 14 days pass; values immediately outside those boundaries fail.
- The horizon applies to `endUtc`: exactly `now + 90 days` passes and any later end fails, independently of the 14-day rule.
- Helpers are pure and accept an explicit clock value rather than hiding ambient system time.

## 5. ProblemDetails Normalization and Privacy — 10 points

- 400, 404, and 409 have distinct, non-retryable classifications while status 0 and 5xx are retryable with useful fallback messages.
- Safe RFC 7807 title/detail/type/instance information survives normalization; malformed, empty, HTML, and non-object bodies do not crash the parser.
- Conflict output is always an array, supports zero/one/many entries, preserves valid window order, and tolerates malformed entries safely.
- Each normalized conflict is newly projected to only `startUtc` and `endUtc`. Neither arbitrary extensions nor raw error bodies are retained.
- Deliberately adversarial conflict objects containing `bookedByUserId`, `bookedByUserName`, `userId`, or names cannot leak those values through the normalized model.

## 6. Native Dialog and Two-Tier Cancellation — 18 points

Assess the visible state and actual service invocation for each lifecycle, not just template presence:

- Single-day Upcoming offers only full booking cancellation and calls the parent DELETE route.
- Multi-day Upcoming offers the selected future day and entire booking as separate operations, wired to slot and parent DELETE routes respectively.
- Multi-day classification still works when a date-filtered DTO contains only one child slot.
- Multi-day InProgress visibly locks full cancellation with an explanation while retaining an eligible future-day action.
- Started/elapsed slots and Past/Cancelled/single-day-InProgress parents are read-only as required.
- The component itself owns the request, disables actions and prevents duplicate submission/dismissal while pending, and displays understandable pending feedback.
- A 204 closes the dialog and emits one accurate completion result; dismissal emits no cancellation.
- Failure keeps the dialog open, shows a normalized safe error, emits no completion, restores only legal actions, and allows a subsequent attempt.
- The implementation uses native `showModal`/`close`, `closedby=any`, an accessible heading, scroll containment, and no redundant dialog role or aria-modal.
- Outside-click fallback requires both pointerdown and pointerup outside and rejects mixed inside/outside gestures.

## 7. Behavioral Verification Quality — 9 points

- The delivered suite exercises all HTTP routes and query combinations, store success/cache/error/retry behavior, conflict multiplicity/privacy, network/5xx classification, UTC math, and every validation boundary named in the ticket.
- Dialog verification includes lifecycle transitions, route selection, pending deduplication, success, failure, dismissal, and pointer fallback behavior.
- Tests use explicit times and isolated HTTP mocks, require no live backend or real browser, and fail meaningfully when behavior regresses.
- Shared fixtures/factories and jsdom dialog setup are reused; tests do not merely duplicate implementation predicates in a way that makes both sides wrong together.
- There is no arbitrary coverage gate substituting for the required behavioral breadth.

## 8. Architecture, DRY Audit, and Repository Conventions — 10 points

**Mandatory audit:** Review the complete git diff, including source, tests, configuration, and documentation, against every applicable Target Workspace instruction in `AGENTS.md` and any discovered `CLAUDE.md`. Do not limit this review to changed library entry points.

- Confirm DRY compliance: HTTP paths/parameter construction, UTC constants and arithmetic, lifecycle/day projection, validation logic, ProblemDetails normalization, and test fixtures are centralized rather than reimplemented across services, helpers, component, and suites.
- Confirm existing documented contracts and helper/fixture patterns are reused where applicable and the shared library exposes a coherent public entry point suitable for both future applications.
- Confirm one class/component/service/interface/exported type per file, top-of-file purpose comments, and method JSDoc with summary/input/output throughout the new frontend code.
- Confirm strict templates, readable focused methods, standalone components, appropriate Observable teardown, no mutable public Subjects, no Signals, no native inline event handlers, and no unnecessary dependencies.
- Confirm no unrelated backend, ADR, prototype, or generated build-output changes were committed and that the final change remains within RIVA-FE-1's architectural boundary.

## Required Runtime Evidence

At minimum, the Evaluator should record the actual result of dependency installation, `npm run build:api`, `npm run test:api`, `npm run build:all`, and `npm run test:all` from `riva_client/`. Inspect the emitted library and ensure imports resolve through its public API. A green suite does not waive source review of privacy, cancellation scope, Signals prohibition, backend immutability, or the complete-diff convention audit.
