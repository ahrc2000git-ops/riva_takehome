# Eval Rubric

## Evaluation approach

Judge the delivered repository end to end against the ticket and current direct-URL/API-driven-error decisions. All criteria are mandatory for full satisfaction. Historical requirements demanding a development proxy or client-side blocking of booking creation are superseded and must not be used to penalize the implementation. Record concrete file, runtime, and command evidence for each conclusion.

## 1. Proxy removal and direct local execution

- `riva_client/proxy.conf.json` is absent.
- No tracked file under `riva_client/` retains a `proxyConfig`, `--proxy-config`, or `proxy.conf.json` reference.
- The resource-timeline start command still serves on port 4200 without proxy dependence.
- Browser HTTP traffic is configured to target the .NET service rather than same-origin Angular `/v1` paths.

## 2. Public, usable API base configuration

- `API_BASE_URL` is an Angular `InjectionToken<string>` in its own shared-library file and is exported through the `booking-api` public entry point.
- A consumer receives `http://localhost:5050` by default without application-specific provider setup.
- Angular DI can override the token, and every shared HTTP service honors the override.
- Default and custom base values with one or multiple trailing slashes produce exactly one slash before `v1`, without losing the configured origin.

## 3. Complete HTTP-surface migration without contract regressions

Inspect every operation in `RoomsApiService`, `UsersApiService`, and `BookingsApiService`, not only room loading or booking creation. All active/user/past booking reads, user booking reads, room/user reads, creation, full cancellation, and slot cancellation use absolute URLs based on the injected token. Existing HTTP methods, fixed room pagination, optional-query omission and encoding, path-segment encoding, JSON creation DTOs, response mapping, and `void` deletion behavior remain intact. `ActiveUserStoreService` reaches the direct users endpoint through the shared service.

## 4. Backend configuration and scope discipline

- `Cors:AllowedOrigins` permits both `http://localhost:4200` and `http://localhost:4201`, while all existing backend settings remain intact.
- No production C# file is changed.
- The sole backend-test exception, if present, is a minimal setup entry blanking or clearing inherited `Cors:AllowedOrigins:1` inside `Blank_cors_origins_configuration_falls_back_to_default_angular_origin` in `CorsTests.cs`. Its assertions and behavior are unchanged.
- No other backend-test method or file is modified; in particular, the custom-origin override test must not acquire unrelated setup changes.
- No out-of-scope `riva-stays`, Playwright, Swagger, or unrelated redesign work is introduced.

## 5. Authoritative drawer submission behavior

With a room, active user, and parseable start/end controls present, the drawer sends creation even when the proposed range is in the past, off the UTC grid, reversed/equal, otherwise domain-invalid, or known to overlap loaded occupancy. The old validation helper no longer gates submission. Missing prerequisites, closed drawers, and duplicate pending attempts remain safely guarded. Creation retains exact minute-only uppercase-`Z` DTO formatting, pending/success behavior, input retention, and retry behavior.

The drawer contains no frontend-generated green/red ghost explanation, `Valid selection required`, `Check the booking window`, or equivalent pre-response validation/overlap alert. Removing only visibility while retaining prohibited banner markup is insufficient. Advisory timeline-track highlighting may remain if it neither blocks POST nor becomes a frontend error banner.

## 6. API-driven creation failures, offline handling, and privacy

For substantive `400`, `404`, `409`, and `500` responses, the visible drawer alert preserves the API's exact nonempty title and detail. A conflict response exposes every valid occupied UTC window in response order and never leaks booker IDs, names, or identity-bearing fields. Network and server failures retain established retry behavior. A body-less offline failure uses a generic transport message rather than a domain-validation or overlap claim.

Established safe fallbacks for malformed or empty responses remain intact; verbatim rendering of body-bearing responses must not regress those fallbacks. ProblemDetails metadata remains payload metadata and is not confused with request routing.

## 7. Remaining load and cancellation failure paths

Failed initial and active-user-scoped loads surface exact body-provided ProblemDetails title/detail through `AppComponent` and its existing state flow. Failed full-booking and selected-day cancellation surface exact API title/detail through the shared native dialog, including when embedded in `BookingsViewComponent`. These paths remain open/recoverable as before and do not acquire parallel frontend-generated API-error mechanisms.

## 8. Meaningful regression protection

The delivered automated coverage demonstrates the complete direct HTTP surface and custom base-url behavior, including trailing slashes. Drawer coverage distinguishes a real outgoing absolute POST from a mocked service invocation and exercises successful submission, API-invalid submission, overlap, representative client/server failures, offline behavior, conflicts, and privacy. Coverage of other load/cancellation components exercises actual rendering/composition paths. Obsolete expectations for blocked invalid submissions or removed drawer banners are replaced rather than weakened or skipped, while unrelated existing regressions remain covered.

## 9. Architecture, readability, and convention compliance

The solution remains standalone Angular with RxJS and introduces no Signals. Shared URL and error behavior stays in `booking-api`; application components do not duplicate HTTP endpoint construction or ProblemDetails parsing. The implementation is small, readable, and preserves accessibility, privacy, native-dialog behavior, and existing successful workflows.

**Mandatory full-diff audit:** Review the entire final git diff against the Target Workspace `AGENTS.md`/`CLAUDE.md` instructions. Specifically verify DRY compliance, reuse of existing helpers and HTTP/booking test fixtures, one class/component/service/interface/token per file, top-of-file file summaries, per-method JSDoc with summary/input/output, placement of every frontend spec under the appropriate `src/tests/` directory, and all documented coding conventions. Identify and reject unnecessary duplication, parallel helpers/fixtures, production-code test placement, missing comments, or unrelated formatting/churn even if functional checks pass. Confirm that the backend diff respects both the appsettings-only production boundary and the narrowly approved `CorsTests` setup exception.

## 10. Runtime and build verification

Run and require all of the following to complete successfully:

- `cd riva_client && npm run build:all && npm run test:all`
- Repository-root `dotnet test`

There must be zero build errors and zero failing tests in either stack. Independently inspect that no proxy reference remains and that the final diff contains no backend changes beyond the second CORS origin and, if needed, the single approved blank-test setup entry. A green result from only one stack, skipped tests, unexecuted verification, or a broader backend-test modification is insufficient for sign-off.
