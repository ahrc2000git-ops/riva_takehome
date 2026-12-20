# Spec

## Ticket

**[RIVA-FE-2b] — Direct API URLs (Remove Dev Proxy) + API-Driven Error Responses Only**

## Goal

Make the Angular workspace call the .NET API directly at `http://localhost:5050` through a publicly exported, overridable `API_BASE_URL` token; remove the Angular development proxy; permit both Angular development origins through backend configuration; and make API `ProblemDetails` authoritative instead of frontend-generated booking validation or overlap banners.

The current ticket, ADR-0005's direct-URL decision, and the Frontend Grilling Session's locked API-driven-error requirements govern this work. Historical proxy and client-side-create-validation requirements in `docs/RIVA-FE-2/` and older task-breakdown passages are superseded and non-binding.

## Scope and approved backend-test exception

Changes are limited to:

- `riva_client/`, including `booking-api`, `resource-timeline`, their tests, and workspace configuration.
- `riva_BookingService/appsettings.json`, solely to add the second CORS origin.
- **One explicitly approved test-only correction** in `riva_test/BookingServiceTest/CorsTests.cs`, described in section 4, required to keep the existing blank-origin fallback test valid after adding configuration index 1.

Do not:

- Modify any production C# source.
- Change backend-test assertions or modify any backend test other than the single approved setup correction in the named `CorsTests` method.
- Create `riva-stays`; it is not currently present and is outside this ticket.
- Add Playwright suites, Swagger/OpenAPI test suites, environment-specific Angular builds, or unrelated UI redesigns.
- Rewrite `ProblemDetailsErrorParser` merely to satisfy this ticket; its established malformed/empty-response fallbacks remain part of the compatibility contract.

## 1. Remove the Angular development proxy

1. Delete `riva_client/proxy.conf.json`.
2. Remove `--proxy-config proxy.conf.json` from `start:timeline` in `riva_client/package.json`, retaining port 4200. The resulting script must be equivalent to `ng serve resource-timeline --port 4200`.
3. Ensure no `proxyConfig`, `--proxy-config`, or `proxy.conf.json` reference remains in tracked files under `riva_client/`.
4. `riva_client/angular.json` currently has no proxy reference; do not introduce one or make a cosmetic change solely for this item. No lockfile edit is needed unless a real dependency change requires one.

## 2. Public `API_BASE_URL` interface

Provide `riva_client/projects/booking-api/src/lib/api-base-url.token.ts` with exactly one public token definition:

- Named export: `API_BASE_URL`.
- Type: Angular `InjectionToken<string>`.
- Root-provided factory, or equivalent Angular token configuration, so injection works without application-level provider setup.
- Default value: `http://localhost:5050`.

Export `API_BASE_URL` from `riva_client/projects/booking-api/src/public-api.ts`. Consumers must be able to import it through `booking-api`; `resource-timeline` must work without an explicit provider in `app.config.ts`, while tests and future applications can override it through Angular DI.

Give the file the required top-of-file summary comment and document any factory/helper with summary, inputs, and output.

## 3. Direct absolute URLs for every shared API operation

Inject `API_BASE_URL` into `RoomsApiService`, `UsersApiService`, and `BookingsApiService`. Normalize the injected value by removing trailing slash characters before appending paths, so values such as `https://api.example.test`, `https://api.example.test/`, and `https://api.example.test///` all produce `https://api.example.test/v1/...`, never `//v1/...`.

With the default token, preserve these contracts:

| Operation | Method and URL | Preserved behavior |
| --- | --- | --- |
| `RoomsApiService.getAllRooms()` | `GET http://localhost:5050/v1/rooms?page=1&pageSize=50` | Use `HttpParams`; return `items` in API order. |
| `UsersApiService.getActiveUsers()` | `GET http://localhost:5050/v1/users` | Return the unchanged user array. |
| `BookingsApiService.getActiveBookings(date?, roomId?)` | `GET http://localhost:5050/v1/bookings` | Preserve independently optional, encoded filters and blank-value omission. |
| `BookingsApiService.getUserBookings(userId)` | `GET http://localhost:5050/v1/users/{userId}/bookings` | Preserve path-segment encoding. |
| `BookingsApiService.getPastBookings(filters?)` | `GET http://localhost:5050/v1/bookings/past` | Preserve optional `roomId`, `userId`, and `date` handling. |
| `BookingsApiService.createBooking(request)` | `POST http://localhost:5050/v1/bookings` | Send the exact supplied creation DTO as JSON. |
| `BookingsApiService.cancelBooking(bookingId)` | `DELETE http://localhost:5050/v1/bookings/{bookingId}` | Preserve encoding and empty-body/`void` behavior. |
| `BookingsApiService.cancelBookingSlot(bookingId, slotId)` | `DELETE http://localhost:5050/v1/bookings/{bookingId}/slots/{slotId}` | Preserve both encoded path segments and `void` behavior. |

No production request in these services may remain root-relative (`/v1/...`). `ActiveUserStoreService` must continue delegating to `UsersApiService`, inheriting the direct users URL without another base-url implementation. Keep URL construction DRY and readable; do not duplicate endpoint construction in application components.

## 4. Backend CORS configuration and minimal test-setup correction

In `riva_BookingService/appsettings.json`, make `Cors:AllowedOrigins` contain both:

- `http://localhost:4200`
- `http://localhost:4201`

Retain every other setting. Existing production CORS code already consumes the configured list; no production C# change is permitted.

Because index 1 is otherwise inherited by the blank-configuration test, the user has explicitly approved one minimal test-only adjustment: in `riva_test/BookingServiceTest/CorsTests.cs`, inside **only** `Blank_cors_origins_configuration_falls_back_to_default_angular_origin`, add an in-memory configuration entry that blanks or clears `Cors:AllowedOrigins:1` (for example, `null` or whitespace) alongside the existing blank index 0.

For that test correction:

- Do not change the test's assertions, request, expected fallback origin, or purpose.
- Do not change any other test method, including `Custom_cors_origin_override_replaces_default_origin`.
- Do not add backend production code or broad configuration workarounds.
- Keep the correction limited to the inherited second-origin setup needed for the existing fallback scenario.

## 5. Resource-timeline drawer: API-authoritative submission

### Remove frontend-generated drawer feedback

In `booking-drawer.component.html`:

- Remove the `drawer-ghost` status/explanation block, including green-ghost, red-ghost, and `Valid selection required` messages.
- Remove the separate `Check the booking window` validation alert and its rendering of frontend `validationMessages`.
- Do not merely hide these elements with CSS or leave unreachable banner markup.
- Retain the API-creation alert driven by `creationError` and `conflicts`.
- Remove CSS used only by deleted drawer markup where this does not affect timeline advisory ghost visuals.

Before an API response, the drawer must not display a frontend-generated overlap, occupancy, or domain-validation error banner. Advisory ghost state and `ghostChanged` emissions may remain for subtle timeline-track highlighting. Existing timeline preview visuals are allowed but must not become frontend validation/overlap alerts. `BookingValidationHelper` and its standalone tests may remain for other consumers, but the helper must no longer decide whether a complete drawer submission reaches the API.

### Submission behavior

`BookingDrawerComponent.submit()` must:

1. Retain guards for a closed drawer, an already-pending request, and genuinely missing prerequisites such as active user, room, or required date/time controls.
2. Permit missing or structurally unreadable controls to remain a guarded no-op without a replacement frontend validation banner.
3. Once room, active user, and parseable start/end date and time values are present, invoke `BookingsApiService.createBooking()` without an early return based on `BookingValidationHelper.validateBooking(...)` or known occupancy.
4. Send semantically invalid but structurally complete ranges to the API, including past starts, off-15-minute-grid values, reversed/equal ranges, disallowed durations, horizon violations, and known overlaps. The API remains authoritative for `400`, `404`, and `409` outcomes.
5. Preserve the exact DTO and UTC formatting: `roomId`, active `userId`, minute-only uppercase-trailing-`Z` `startUtc` and `endUtc`.
6. Preserve duplicate-submission prevention, pending state, successful close/event behavior, dismissal behavior, input retention after failure, and retry behavior.

A locally detected occupied range may remain visually occupied while its request is pending, but it must still POST.

## 6. API-driven error rendering and privacy

For booking-creation failures, keep the drawer open with entered values intact and render the normalized API response:

- For body-bearing `400`, `404`, `409`, and `500` RFC 7807 responses, display the exact nonempty API `title` and `detail`, without paraphrasing or substituting frontend domain messages.
- For `409`, display every well-formed returned conflict window's `startUtc` and `endUtc`, preserving response order.
- Never expose `bookedByUserId`, `bookedByUserName`, or equivalent booker identity fields, even if an untrusted conflict response includes them.
- Preserve retry affordances for network and `5xx` failures.
- For body-less `status === 0`/offline failures, use the parser's generic transport title/detail rather than a booking-validation or overlap message.

Retain existing parser behavior for empty, malformed, or unsafe non-network response bodies, including category-specific safe fallbacks. RFC 7807 metadata such as `instance: '/v1/bookings'` is payload data, not a request URL, and must not be rewritten to an absolute URL.

## 7. Remaining API failure paths

Confirm with focused regression coverage that existing production paths render exact body-provided `ProblemDetails` `title` and `detail`:

- `AppComponent`: initial users/rooms/occupancy loading and active-user-scoped booking loading failures, including errors propagated through `BookingsStateService`.
- `BookingsViewComponent`: cancellation failures surfaced by its embedded shared `CancelBookingDialogComponent`; do not give this view a new independent HTTP responsibility.
- `CancelBookingDialogComponent`: failed full-booking or selected-day cancellation retains the dialog and displays the exact parsed API title/detail.

Do not replace these paths with frontend-invented validation/conflict messages. Existing non-error lifecycle explanations in the cancellation dialog are separate product behavior and must remain.

## 8. Required automated-test updates

Keep all Angular specs in `projects/booking-api/src/tests/` and `projects/resource-timeline/src/tests/`; production folders must remain production-only.

### Shared library specs

Update and extend existing suites, reusing current HTTP and booking fixtures:

- `rooms-users-api.spec.ts`: default absolute room/users URLs, unchanged query parameters, and custom `API_BASE_URL` overrides with trailing-slash normalization.
- `bookings-api.spec.ts`: absolute default URLs for every GET, POST, and DELETE route; preserved parameters, path encoding, and body; custom override coverage for `BookingsApiService`.
- `active-user-store.spec.ts`: absolute users URL expectations for its real HTTP path.
- `cancel-booking-dialog.component.spec.ts`: absolute DELETE expectations and exact API error title/detail behavior.
- `public-api-contract.spec.ts`: verify `API_BASE_URL` is publicly importable as a runtime token.

Preserve parser tests for nonempty title/detail, conflict allowlisting, malformed/empty bodies, network classification, and `5xx` behavior. Do not blindly convert RFC 7807 `instance` strings into absolute URLs.

### Resource-timeline specs

Rework `booking-drawer.component.spec.ts` and related suites to cover behavior rather than deleted banners:

- No frontend-generated overlap/validation alert appears before submission for known-overlap or semantically invalid complete input.
- Complete API-invalid examples, including at least past, off-grid, reversed/equal, and overlap cases, reach creation instead of being blocked by the old `does not POST invalid input` behavior.
- Missing prerequisites and duplicate pending submissions remain guarded.
- At least one drawer-level test uses the real `BookingsApiService` with Angular HTTP testing utilities to prove the outgoing request is `POST http://localhost:5050/v1/bookings`; a mocked `createBooking` alone cannot establish the URL.
- Body-bearing `400`, `404`, `409`, and `500` failures display their exact distinct title/detail.
- The `409` case renders all returned UTC conflict windows and no booker identity.
- A body-less `status === 0` case displays the generic offline transport message.
- Retry, pending, success, retained-input, and advisory timeline-ghost behavior remain covered without relying on removed drawer markup.

Update `app.component.spec.ts` URL expectations and strengthen exact title/detail propagation for initial and scoped loading failures. Strengthen `bookings-view.component.spec.ts` and/or the shared cancellation suite so cancellation failures are visibly API-driven through actual component composition.

## 9. Engineering constraints

- Use Angular standalone components and RxJS Observables only; do not introduce `signal()`, `computed()`, or `effect()`.
- Keep one class, component, service, interface, or token per file.
- Every new or modified TypeScript file must retain/add a top-of-file summary comment. Methods, including changed constructors or helpers, require JSDoc describing summary, inputs, and output.
- Keep implementation human-readable and DRY; reuse established parser, UTC helpers, HTTP fixtures, and booking fixtures rather than creating parallel mechanisms.
- Preserve API-only room/user data, existing query encoding, privacy rules, accessibility, native-dialog behavior, and unrelated timeline functionality.

## Verification and definition of done

From the repository root:

1. Confirm `riva_client/proxy.conf.json` does not exist and a tracked-file search such as `git grep -n -E 'proxyConfig|proxy-config|proxy\.conf\.json' -- riva_client` returns no matches.
2. Run `cd riva_client && npm run build:all && npm run test:all`; both booking-api and resource-timeline builds/tests must complete with zero errors and zero failures.
3. Return to the repository root and run `dotnet test`; the complete backend suite must pass 100%.
4. Inspect the final diff. Backend production changes must be limited to the added `http://localhost:4201` origin in `appsettings.json`. The only backend-test change permitted is blanking/clearing inherited `Cors:AllowedOrigins:1` in the named blank-configuration `CorsTests` method, with unchanged assertions and no other backend-test edits.
