# Spec — RIVA-FE-1 Angular Workspace and Shared booking-api Library

## 1. Goal

Create a new strict TypeScript Angular CLI workspace in `riva_client/` and implement its only initial project, the reusable `projects/booking-api/` Angular library. The library must provide the exact frontend-facing .NET API contracts, RxJS HTTP services, active-user state, deterministic UTC/validation helpers, normalized RFC 7807 errors, and a reusable native-dialog cancellation component.

The implementation must be independently consumable by the future Resource Timeline and Riva Stays applications without duplicating API, time, validation, error, or cancellation logic.

Authoritative references are the ticket clarifications, `AGENTS.md`, `docs/GLOSSARY.md`, `docs/UI-requirements/Frontend-Grilling-Session.md`, `docs/UI-requirements/Frontend-Task-Breakdown.md`, `docs/adr/0005-angular-multi-project-rxjs-workspace.md`, and the existing backend DTO/controller implementations. Where the original task breakdown mentions application startup scripts, the answered clarification takes precedence: application shells and their start scripts are deferred.

## 2. Scope and Non-Scope

### In scope

- `riva_client/` Angular multi-project workspace metadata and local tooling.
- `projects/booking-api/` source, build configuration, public exports, and behavioral tests.
- Shared `riva_client/proxy.conf.json`.
- Functional `build:api`, `test:api`, `build:all`, and `test:all` package scripts targeting only `booking-api`.
- All DTOs, services, helpers, error parsing, cancellation UI, and test/setup fixtures described below.

### Explicitly out of scope

- Do not create `resource-timeline`, `riva-stays`, Air Fleet, or placeholder application shells.
- Do not add `start:timeline` or `start:stays` yet; RIVA-FE-2 and RIVA-FE-3 own those scripts and applications.
- Do not add Playwright/E2E tests or the RIVA-FE-4 frontend quickstart.
- Do not modify any file under `riva_BookingService/` or `riva_test/BookingServiceTest/`, any backend C# source/test, backend schema, or backend configuration.
- Do not add a numeric code-coverage threshold.
- Do not hardcode room or user records, IDs, names, or booking fixtures in production code.

## 3. Workspace and Tooling

### Required configuration

- Generate workspace structure equivalent to `ng new --no-create-application`, with a committed `angular.json`, root `package.json` and lockfile, strict TypeScript configuration, and library `ng-package.json`.
- Pin all Angular runtime packages and the local Angular CLI/build tooling to the stable `22.3.x` line. Use the lockfile to make installs reproducible; do not rely on a globally installed `ng`.
- `@angular/cli` must be a local dev dependency. All package scripts must invoke the local CLI through npm.
- Enable TypeScript strict mode, including strict templates for the library.
- Use headless Vitest with jsdom for unit/component tests. Chrome, Karma, and a real browser are not required.
- The workspace must install and run with the available Node 26.13.0/npm 11.20.0 environment without global Angular tooling.
- The TypeScript path mapping for `booking-api` must resolve to `projects/booking-api/src/public-api.ts` for local consumers/tests, while `ng build booking-api` must produce the distributable library.

### Package scripts

The following commands must work from `riva_client/`:

```sh
npm run build:api
npm run test:api
npm run build:all
npm run test:all
```

- `build:api` builds only `booking-api` in production/library mode.
- `test:api` runs the `booking-api` suite once, headlessly, with no watch mode and exits nonzero on failure.
- `build:all` currently delegates to `build:api`.
- `test:all` currently delegates to `test:api`.
- There must be no broken references to deferred application projects.

### Proxy

Create exactly one shared `riva_client/proxy.conf.json` with a `/v1` route whose target is `http://localhost:5050`, `changeOrigin: true`, and `secure: false`. Production services use relative `/v1/...` URLs so future applications can share this proxy.

## 4. Library Organization and Public API

Use focused folders such as `models/`, `services/`, `helpers/`, and `components/`. Export every required public DTO, service, helper, component, and public result type through `projects/booking-api/src/public-api.ts`.

Follow these repository-wide rules in every new TypeScript file:

- One class, component, service, interface, or exported type per file.
- A top-of-file comment explaining the file/type purpose.
- JSDoc on every method, including its summary, inputs, and output.
- Human-readable implementations and focused helpers rather than duplicated logic.
- Standalone Angular component APIs and RxJS Observables only.
- No `signal()`, `computed()`, `effect()`, signal inputs/outputs, or other Angular Signals state.
- No inline native DOM event attributes such as `onclick`; Angular template event binding is permitted.
- Shared test HTTP, time, DTO, and dialog setup must be reused rather than copied between suites.

## 5. Exact JSON Models

All IDs, timestamps, and dates are represented in TypeScript as strings. Do not use `Date` in DTO fields. Arrays are ordinary JSON arrays, statuses are exact backend string values, and property names are case-sensitive camelCase.

Create one file for each of the following:

```ts
export interface RoomResponse {
  roomId: string;
  roomName: string;
}

export interface PagedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface UserResponse {
  userId: string;
  name: string;
}

export type BookingStatus = 'Upcoming' | 'InProgress' | 'Past' | 'Cancelled';

export interface BookingSlotResponse {
  bookingSlotId: string;
  dateUtc: string; // YYYY-MM-DD
  startUtc: string;
  endUtc: string;
  status: BookingStatus;
}

export interface BookingResponse {
  bookingId: string;
  roomId: string;
  roomName: string;
  bookedByUserId: string;
  bookedByUserName: string;
  startUtc: string;
  endUtc: string;
  createdAtUtc: string;
  status: BookingStatus;
  slots: BookingSlotResponse[];
}

export interface CreateBookingRequest {
  roomId: string;
  userId: string;
  startUtc: string;
  endUtc: string;
}

export interface BookingConflictWindow {
  startUtc: string;
  endUtc: string;
}
```

`BookingConflictWindow` deliberately has no user identity fields. Backend responses commonly serialize timestamps with seconds, such as `2026-12-17T10:00:00Z`; DTOs must accept those strings unchanged. The stricter minute-only `YYYY-MM-DDTHH:mm:00Z` format applies to frontend-generated creation input and `UtcTimeHelper.formatUtc`.

Define the normalized error model in its own file:

```ts
export interface ApiProblemError {
  status: number;
  kind: 'validation' | 'notFound' | 'conflict' | 'network' | 'server' | 'unknown';
  title: string;
  detail: string;
  type?: string;
  instance?: string;
  conflicts: BookingConflictWindow[];
  retryable: boolean;
}
```

Use `status: 0` for a network/client-side failure. Do not include the raw `HttpErrorResponse`, raw response body, arbitrary extension properties, or any booker identity in `ApiProblemError`.

## 6. RxJS HTTP Services

All services are injectable, use Angular `HttpClient`, expose Observables, and contain no room/user data or Signals. Services do not swallow errors; unexpected HTTP errors propagate to callers except where `ActiveUserStoreService` explicitly normalizes loading state.

Omit optional query parameters when their value is `undefined`, `null`, or the empty string. Otherwise preserve values exactly and construct query parameters with `HttpParams` or equivalent safe encoding. Encode route path segments with `encodeURIComponent`.

### RoomsApiService

`getAllRooms(): Observable<RoomResponse[]>`

- Requests `GET /v1/rooms` with exactly `page=1` and `pageSize=50`.
- Expects `PagedResponse<RoomResponse>` and maps the response to its `items` array.
- Does not request a second page, synthesize rooms, or return the pagination envelope.

### UsersApiService

`getActiveUsers(): Observable<UserResponse[]>`

- Requests `GET /v1/users` with no query parameters.
- Returns the API array unchanged, including its API-defined order.

### BookingsApiService

Implement these exact methods and return types:

| Method | HTTP behavior | Return type |
|---|---|---|
| `getActiveBookings(date?: string, roomId?: string)` | `GET /v1/bookings`; independently optional `date` and `roomId` query values | `Observable<BookingResponse[]>` |
| `getUserBookings(userId: string)` | `GET /v1/users/{userId}/bookings`; no query parameters | `Observable<BookingResponse[]>` |
| `getPastBookings(filters?: { roomId?: string; userId?: string; date?: string })` | `GET /v1/bookings/past`; all three filters optional and combinable | `Observable<BookingResponse[]>` |
| `createBooking(request: CreateBookingRequest)` | `POST /v1/bookings`; send exactly the request DTO as JSON | `Observable<BookingResponse>` |
| `cancelBooking(bookingId: string)` | `DELETE /v1/bookings/{bookingId}` | `Observable<void>` |
| `cancelBookingSlot(bookingId: string, slotId: string)` | `DELETE /v1/bookings/{bookingId}/slots/{slotId}` | `Observable<void>` |

Do not add identity query parameters to DELETE calls. The two DELETE methods must handle a 204 empty body without attempting to deserialize a DTO.

## 7. ActiveUserStoreService

Use private `BehaviorSubject` instances and public Observable views. Required public state:

- `users$: Observable<UserResponse[]>`, initially `[]`.
- `activeUser$: Observable<UserResponse | null>`, initially `null`.
- `isLoading$: Observable<boolean>`, initially `false`.
- `loadError$: Observable<ApiProblemError | null>`, initially `null`.

Required operations:

- `loadUsers(forceReload = false): Observable<UserResponse[]>` explicitly loads through `UsersApiService`; construction must not perform an implicit HTTP request.
- `retryLoadUsers(): Observable<UserResponse[]>` forces a fresh request and is suitable for a retry banner.
- `selectUser(userId: string): void` selects the exact matching cached user.

Behavioral contract:

1. The first successful load emits users in API order and automatically selects the first user. An empty successful result leaves `activeUser$` at `null`.
2. A successful cached load is reused by subsequent `loadUsers()` calls without another HTTP request. `loadUsers(true)` and `retryLoadUsers()` bypass the cache.
3. On a successful reload, preserve the current selection if that `userId` still exists; otherwise select the first returned user, or `null` for an empty list.
4. `selectUser` accepts only an ID present in the current cached users. Unknown, empty, or malformed IDs leave both users and selection unchanged and do not trigger HTTP.
5. Selection is memory-only. Do not use localStorage, sessionStorage, cookies, or reload persistence.
6. Set loading true while a request is active and false after success or failure. Clear `loadError$` when a load starts and after success.
7. On failure, normalize with `ProblemDetailsErrorParser`, publish it on `loadError$`, preserve any previously cached users and active selection, and error the returned Observable with that `ApiProblemError`. Initial failed loads retain `[]` and `null`.
8. A failure must never poison the cache: a later retry must issue a new request and recover cleanly.
9. Concurrent load callers must share one in-flight HTTP request rather than issuing duplicate requests. The in-flight request must not become a permanently cached failed result.
10. Expose read-only Observables rather than public mutable Subjects, and complete/teardown any internal subscriptions appropriately.

## 8. UtcTimeHelper

Implement a pure, side-effect-free `UtcTimeHelper` class with static methods and no hidden call to the system clock. String instants accepted by general time methods must be valid explicit uppercase-`Z` UTC values; invalid inputs throw `RangeError`. `Date` and epoch-millisecond inputs are also accepted where shown. UTC calculations must never depend on the host timezone or DST.

Required methods:

### `formatUtc(value: Date | string | number): string`

- Converts the instant to UTC and returns exactly `YYYY-MM-DDTHH:mm:00Z`.
- Uses UTC fields and uppercase `Z`, never a numeric offset or lowercase `z`.
- Seconds and milliseconds are truncated, not rounded. Callers needing quarter-hour rounding must snap first.

### `snapToQuarterHour(value: Date | string | number, mode: 'floor' | 'ceil' | 'nearest' = 'nearest'): Date`

- Snaps to an exact UTC 15-minute boundary with zero seconds/milliseconds.
- `floor` rounds backward, `ceil` rounds forward, and `nearest` chooses the closest boundary.
- Exact boundaries remain unchanged in every mode.
- Nearest ties at 7 minutes 30 seconds round upward.

### `floorNowToQuarterHour(nowUtc: Date | string | number): Date`

- Returns the current supplied instant floored to the preceding/equal 15-minute boundary.
- For example, `10:14:59Z` becomes `10:00:00Z`, while `10:15:00Z` remains `10:15:00Z`.
- This helper supports the Now line; it must not continuously retain seconds or milliseconds.

### `formatDuration(startUtc: Date | string | number, endUtc: Date | string | number): string`

- Requires `endUtc > startUtc`, otherwise throws `RangeError`.
- Expresses whole elapsed duration using 24-hour days, hours, and minutes, omitting zero units.
- Examples: `15m`, `1h`, `1h 30m`, `1d`, and `1d 2h 15m`.
- Do not round partial minutes into a misleading display value.

### `overlaps(aStart, aEnd, bStart, bEnd): boolean`

Each argument accepts `Date | string | number`. Validate both ranges and return the strict half-open predicate `aStart < bEnd && bStart < aEnd`.

- Identical, partial, and contained overlaps return true.
- Ranges touching only at an endpoint return false.
- Reversed or zero-length ranges throw `RangeError`.

### `projectToUtcDaySlots(startUtc: Date | string | number, endUtc: Date | string | number)`

Return an ascending array with this structural element type:

```ts
{ dateUtc: string; startUtc: string; endUtc: string }
```

- Split the half-open parent interval at UTC midnight into contiguous, nonempty daily projections.
- `dateUtc` is the slice start's `YYYY-MM-DD`; slice timestamps use `formatUtc`.
- The first slice starts at the parent start, intermediate slices cover full UTC days, and the final slice ends at the exclusive parent end.
- No gaps, overlaps, duplicate days, or zero-length slices are permitted.
- An end exactly at midnight does not create an additional empty day.
- Reject invalid, reversed, or zero-length ranges with `RangeError`.
- The helper projects timestamps only; it must not generate booking IDs or hardcode lifecycle statuses.

## 9. BookingValidationHelper

Implement a pure static method:

```ts
validateBooking(
  startUtc: string,
  endUtc: string,
  nowUtc: Date | string | number
): string[]
```

Return an empty array only when every rule passes. Invalid booking strings produce readable errors rather than exceptions. An invalid `nowUtc` is a programmer error and may throw `RangeError`. Do not call `Date.now()` internally, silently snap invalid input, or perform occupancy checks.

Validation rules and exact boundaries:

1. Both booking values must be real calendar instants in exact `YYYY-MM-DDTHH:mm:00Z` syntax. Reject lowercase `z`, offset-less strings, `+00:00`, nonzero offsets, seconds/fractional seconds, and impossible dates.
2. Minutes must be `00`, `15`, `30`, or `45`.
3. `endUtc` must be strictly later than `startUtc`.
4. Duration must be at least 15 minutes. Exactly 15 minutes is valid; 14 minutes is invalid.
5. Duration must not exceed 14 × 24 hours. Exactly 14 days is valid; 14 days plus one millisecond is invalid.
6. `startUtc` must be strictly later than `nowUtc`. Equality is invalid, as is any past start.
7. The frontend 90-day guardrail applies to the exclusive end: `endUtc <= nowUtc + 90 × 24 hours`. Exactly 90 days is valid; any later end is invalid.
8. The 90-day check does not replace the 14-day duration check; both apply.
9. Return messages in deterministic rule order. At minimum use the backend-aligned messages for ordering, minimum duration, maximum duration, future start, and grid violations, plus a clear exact-format and 90-day message.

Use reusable time predicates/constants internally rather than maintaining divergent copies of quarter-hour or duration arithmetic.

## 10. ProblemDetailsErrorParser

Implement a pure parser, for example `ProblemDetailsErrorParser.parse(error: HttpErrorResponse): ApiProblemError`, with no UI or HTTP dependency beyond Angular's error type.

Required normalization:

- **400:** `kind: validation`, `retryable: false`, status 400, preserving nonempty RFC 7807 `title`, `detail`, `type`, and `instance` when present.
- **404:** `kind: notFound`, non-retryable.
- **409:** `kind: conflict`, non-retryable, and `conflicts` is always an array.
- **Status 0 / `ErrorEvent`:** `kind: network`, status 0, retryable true, with a friendly connectivity/retry title and detail.
- **500–599:** `kind: server`, retryable true, preserving safe ProblemDetails text where available and otherwise supplying a friendly server/retry fallback.
- **Other statuses:** `kind: unknown`, non-retryable, with useful generic fallback text.

For a 409, map every well-formed item of `error.error.conflicts` to a fresh object containing only `startUtc` and `endUtc`. Preserve all supplied windows and their order. Missing/non-array conflicts produce `[]`; malformed entries are ignored rather than causing parser failure. A single conflict remains a one-element array.

Privacy is mandatory: never copy `bookedByUserId`, `bookedByUserName`, `userId`, names, raw extensions, or the raw response into the normalized result, even if a malicious/malformed server response includes them inside conflict entries. Non-object, empty, HTML, or unexpectedly shaped error bodies must fall back safely without throwing.

## 11. CancelBookingDialogComponent

### Public component API

Create a standalone `CancelBookingDialogComponent` using decorator-based inputs/outputs, RxJS, and `BookingsApiService`.

Inputs:

- `booking: BookingResponse` — required parent booking.
- `selectedSlot: BookingSlotResponse | null` — optional selected day; default `null`.
- `nowUtc: Date | string | number` — required explicit reference time for deterministic lifecycle decisions.

Output:

- `cancelCompleted: EventEmitter<BookingCancellationResult>` emits exactly once after successful cancellation.

Define `BookingCancellationResult` in its own file with `scope: 'booking' | 'slot'`, `bookingId: string`, and `slotId: string | null`.

Expose a public `open(): void` method that calls the native dialog's `showModal()` and a non-destructive close/dismiss operation. Parents supply inputs and call `open`; the component itself owns the DELETE operation.

### Lifecycle and action derivation

Derive current lifecycle from `nowUtc` and timestamps rather than trusting potentially stale filtered DTO status alone:

- `Cancelled` remains read-only.
- `startUtc > nowUtc` is `Upcoming`.
- `endUtc <= nowUtc` is `Past`.
- Otherwise it is `InProgress`.

Apply the same rules to the selected slot. Determine multi-day from the parent UTC range using `UtcTimeHelper.projectToUtcDaySlots`, not only `booking.slots.length`, because a date-filtered response can contain just one child slot.

Render these states:

| State | Required destructive actions and routes |
|---|---|
| Single-day Upcoming | One enabled **Cancel Booking** action; call `cancelBooking(bookingId)` even if opened from its sole slot |
| Multi-day Upcoming, selected slot Upcoming | Enabled **Cancel Only Selected Day**, calling `cancelBookingSlot(bookingId, bookingSlotId)`, and enabled **Cancel Entire Booking**, calling `cancelBooking(bookingId)` |
| Multi-day Upcoming, no selected slot | Full cancellation remains available; no day-specific action is fabricated |
| Multi-day InProgress | Full-cancellation control is present but disabled with a visible explanation that the booking has started and future days may be cancelled individually; an Upcoming selected slot still has enabled **Cancel Only Selected Day** |
| Selected slot Past or InProgress | No enabled day-cancellation action for that slot |
| Parent Past or Cancelled | Read-only explanation and no destructive action |
| Single-day InProgress | Read-only; no parent or slot cancellation |

Show the room and relevant parent/selected-slot UTC range so the confirmation scope is understandable. A non-destructive **Keep Booking** action dismisses without HTTP or completion emission.

### Owned request, pending, success, and failure

- On confirmation, invoke exactly one appropriate service call and subscribe with proper teardown.
- While pending, expose a visible pending state, disable all dialog action buttons, prevent duplicate DELETE calls, and prevent Escape/outside dismissal from losing the in-flight result.
- On 204 success, clear pending/error state, close the native dialog, then emit `cancelCompleted` with the scope and IDs. Emit no success on dismissal or failure.
- On any error, keep the dialog open, clear pending, normalize through `ProblemDetailsErrorParser`, render its safe title/detail in an accessible alert, and re-enable only actions allowed by the lifecycle. Do not emit completion.
- A later attempt after a failure must be possible and must clear/replace stale pending/error state appropriately.

### Native dialog and accessibility

- Use a real `<dialog>` with `closedby=any`, an accessible heading association, and `showModal()`/`close()`.
- Do not add `role=dialog` or `aria-modal`; native modal semantics already supply them.
- Apply `overscroll-behavior: contain` to the dialog so background scroll chaining is contained.
- Provide the pointerdown/pointerup outside-click fallback when native `closedBy` is unsupported. Close only when pointerdown starts outside the dialog bounds and the corresponding pointerup also ends outside. Inside-to-outside and outside-to-inside gestures must not close it.
- Use semantic headings, buttons, and explanatory text with keyboard-accessible focus. No native inline event handlers.

## 12. Required Behavioral Tests

Use Vitest/jsdom, Angular HTTP testing utilities, and reusable fixtures/factories. Tests must be deterministic with explicit timestamps and must not require the backend, PostgreSQL, Chrome, or global Angular CLI. Comprehensive behavioral coverage is required; no numeric threshold is required.

Cover at minimum:

### Contracts and HTTP

- Compile-time/public-export checks for every DTO and exact status union.
- Rooms unwraps `items` and sends exactly page 1/pageSize 50.
- Users route and unchanged response/order.
- Every bookings route and HTTP method, request body, and 204 handling.
- Active/past optional filters individually, combined, and omitted; no blank query keys.
- Path argument encoding and no identity parameters on cancellation.

### Active-user state

- Initial emissions and no constructor HTTP.
- API order, first-user auto-selection, empty response, valid selection, and unknown-ID no-op.
- Cache reuse, forced reload, selection preservation, and fallback when the selected user disappears.
- Loading transitions, normalized failure state, preservation of previous data on reload failure, erroring Observable, successful retry, and shared concurrent request.

### UTC and validation

- UTC formatting independent of host timezone and exact uppercase-Z output.
- Floor/ceil/nearest snapping, exact boundaries, nearest tie, and Now-line floor examples.
- Duration formatting examples.
- Every half-open overlap shape, containment, and adjacency.
- Single-day, cross-midnight, multi-day, and end-at-midnight projections with contiguous bounds.
- Invalid/reversed ranges.
- Strict timestamp syntax, impossible dates, off-grid minutes, end ordering, start in past, and `startUtc == nowUtc`.
- 15-minute minimum below/at/above, exact 14 days and just over, exact 90-day end and just over, and simultaneous duration/horizon enforcement.

### Error normalization and privacy

- 400, 404, and 409 field preservation and classification.
- Multiple and single conflict arrays, absent/malformed conflicts, and order preservation.
- Conflict entries containing extra identity fields prove that normalized output retains only UTC bounds.
- Status 0/`ErrorEvent`, each representative 5xx, other statuses, non-JSON/empty bodies, and retryability.

### Cancellation dialog

- Every row of the state table, including a multi-day parent represented by a date-filtered single child.
- Correct parent versus slot DELETE route and result payload.
- Pending disables actions and prevents duplicate requests/dismissal.
- 204 closes and emits once.
- Failure remains open, displays normalized safe detail, emits nothing, restores allowed actions, and permits retry.
- Keep Booking performs no request.
- Native `showModal`, absence of redundant role/aria-modal, closedby attribute, scroll containment, and both accepted/rejected outside-pointer gesture sequences.

jsdom test setup may supply a minimal reusable `showModal`/`close` shim where the browser API is absent; production behavior must still target native dialog APIs.

## 13. Completion Criteria

RIVA-FE-1 is complete only when:

1. A clean local install followed by all four required package commands succeeds with zero errors.
2. The library can be imported solely from its public entry point and builds as an Angular library.
3. Every behavior above is implemented and exercised without application shells or backend changes.
4. No Signals, hardcoded API data, privacy-leaking conflict model, duplicated time/error/API logic, or mutable public Subjects are present.
5. The final diff is limited to the frontend workspace and any directly relevant frontend documentation, with all repository file/class/comment conventions satisfied.
