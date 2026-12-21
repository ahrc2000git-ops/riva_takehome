# Frontend Unit Test Catalog

This document catalogs the Angular/Vitest unit tests under each project's `src/tests` folder. Parameterized `it.each` entries use their source test patterns. Playwright browser and end-to-end tests in `riva_test/BookingClientTest` are outside this unit-test catalog.

## Shared booking-api library

### Active user state

Source: `riva_client/projects/booking-api/src/tests/active-user-store.spec.ts`

- `starts with empty read-only state and performs no constructor HTTP request`: Verifies inert initial state and no constructor side effects.
- `does not mark loading active or reserve a request before the load Observable is subscribed`: Confirms cold, subscription-driven loading.
- `loads in API order, auto-selects only the first user, and tracks loading transitions`: Checks user ordering, initial selection, and loading state.
- `keeps activeUser null for a successful empty response`: Handles an empty user list without inventing a selection.
- `selects only an exact cached ID without HTTP or storage persistence`: Tests exact cached selection without side effects.
- `reuses a successful cache while forceReload bypasses it and preserves an existing selection`: Verifies cache reuse and forced refresh behavior.
- `falls back to the first user when the selected user disappears on reload`: Repairs stale selection after a refresh.
- `clears the selection when a forced reload returns an empty list`: Ensures a removed user cannot remain selected.
- `normalizes an initial failure, errors the returned Observable, and recovers on retry`: Checks error normalization and recovery.
- `preserves cached users and selection after a failed reload without poisoning later retries`: Retains valid cached state after refresh failure.
- `shares one in-flight request across concurrent callers and emits the same successful users`: Deduplicates concurrent subscriptions.
- `does not cache a shared in-flight failure and permits a clean subsequent retry`: Ensures failed shared requests remain retryable.

### Bookings HTTP API

Source: `riva_client/projects/booking-api/src/tests/bookings-api.spec.ts`

- `gets active bookings with both optional filters omitted and no blank query keys`: Verifies the unfiltered active-bookings request.
- `applies active date and roomId filters independently and preserves exact values`: Tests independent and combined active filters.
- `omits blank active filter %s without creating query keys`: Parameterized coverage for undefined, null, and empty filters.
- `gets user bookings from an encoded path with no query parameters`: Verifies user path encoding and request shape.
- `gets past bookings with all filters omitted`: Checks the unfiltered past-bookings endpoint.
- `gets past bookings with optional filter set %j`: Parameterized room, user, date, and combined past filters.
- `omits every undefined, null, and empty past filter`: Ensures blank past filters produce no query keys.
- `posts exactly the creation DTO as JSON and returns the booking response`: Verifies the creation request body and response mapping.
- `cancels a parent with an encoded path, no identity query, and a 204 empty body`: Checks the parent DELETE contract.
- `cancels a slot with both encoded path segments, no identity query, and a 204 empty body`: Checks the slot DELETE contract.
- `honors an overridden API origin and removes every trailing slash before each bookings path`: Verifies custom-origin normalization.

### Rooms and users HTTP APIs

Source: `riva_client/projects/booking-api/src/tests/rooms-users-api.spec.ts`

- `GETs the direct absolute page 1/pageSize 50 URL and unwraps only the room items`: Checks room pagination and envelope unwrapping.
- `GETs users from the direct absolute URL with no query string and preserves API array order`: Checks the active-users request and ordering.
- `does not swallow or replace unexpected direct-URL HTTP errors`: Ensures unexpected HTTP errors propagate unchanged.
- `normalizes a custom room and user API origin %s`: Parameterized trailing-slash normalization for both APIs.

### Public library contracts

Source: `riva_client/projects/booking-api/src/tests/public-api-contract.spec.ts`

- `exports every runtime service, helper, and component from the public entry point`: Verifies the public runtime exports.
- `publicly exports API_BASE_URL as a runtime root-provided token with an overridable direct default`: Checks token availability and default URL.
- `accepts the exact DTO field types, string timestamps, and generic pagination envelope`: Compile-time coverage of public DTO contracts.
- `locks the lifecycle status union and privacy-safe normalized error/result shapes`: Compile-time lifecycle and error-shape checks.

### ProblemDetails error parsing

Source: `riva_client/projects/booking-api/src/tests/problem-details-error-parser.spec.ts`

- `classifies 400 as non-retryable validation and preserves nonempty RFC 7807 fields only`: Verifies validation classification and safe fields.
- `classifies 404 as non-retryable notFound and preserves safe problem text`: Verifies not-found classification.
- `classifies 409 as conflict and preserves all well-formed windows in order without identity fields`: Checks ordered, privacy-safe conflicts.
- `keeps a single conflict as a one-element array`: Prevents single-window shape collapse.
- `normalizes absent or non-array conflicts %j to an empty array`: Parameterized malformed-conflict normalization.
- `classifies %s as retryable network with friendly connectivity text`: Parameterized status-zero network failures.
- `classifies %i as retryable server and preserves safe ProblemDetails text`: Parameterized retryable server statuses.
- `supplies friendly retry fallback text for an empty %i body`: Parameterized empty server-error responses.
- `classifies other status %i as non-retryable unknown with useful fallback text`: Parameterized unclassified HTTP statuses.
- `falls back safely for a %s error body without throwing`: Parameterized malformed response-body handling.
- `uses generic fallback fields for empty or whitespace ProblemDetails text`: Replaces blank problem text with safe fallbacks.

### Booking validation helper

Source: `riva_client/projects/booking-api/src/tests/booking-validation-helper.spec.ts`

- `returns no errors for a valid future quarter-hour booking`: Accepts a valid request.
- `returns readable exact-format errors rather than throwing for %s`: Parameterized malformed timestamp handling.
- `rejects an invalid end independently without throwing`: Checks invalid end timestamps.
- `rejects off-grid minute %s with the backend grid message`: Parameterized off-grid start minutes.
- `rejects an off-grid end with the backend grid message`: Checks off-grid end minutes.
- `requires strictly increasing start/end for %j`: Parameterized equal and reversed ranges.
- `enforces the 15-minute minimum below, at, and above the boundary`: Tests the minimum-duration boundary.
- `accepts exactly 14 days and rejects the next valid grid instant over 14 days`: Tests the maximum-duration boundary.
- `rejects 14 days plus one millisecond at least as a strict-format violation`: Rejects fractional-second over-limit input.
- `rejects %s (%s) with the backend future-start message`: Parameterized past and exactly-now starts.
- `accepts an exclusive end exactly 90 days after now`: Accepts the exact booking horizon.
- `rejects an exclusive end just after the 90-day horizon`: Rejects a range beyond the horizon.
- `enforces maximum duration and horizon simultaneously in deterministic rule order`: Verifies rule precedence.
- `orders grid violations before future-start violations using exact backend messages`: Checks grid/future error ordering.
- `accepts Date and epoch nowUtc inputs and throws RangeError only for an invalid programmer-supplied now`: Tests supported clock inputs and programmer errors.

### UTC time helpers

Source: `riva_client/projects/booking-api/src/tests/utc-time-helper.spec.ts`

#### formatUtc

- `uses UTC fields, uppercase Z, and truncates seconds/milliseconds instead of rounding`: Verifies canonical UTC formatting.
- `accepts Date and epoch milliseconds and is independent of host timezone/DST`: Tests supported inputs and timezone independence.
- `throws RangeError for invalid or non-explicit UTC string %s`: Parameterized invalid-string rejection.
- `throws RangeError for invalid Date and numeric inputs`: Rejects invalid non-string inputs.

#### snapToQuarterHour

- `floors, ceils, and rounds nearest using UTC boundaries with zero sub-minute fields`: Tests all snapping modes.
- `rounds nearest ties at exactly 7m30s upward and the instant before a tie downward`: Checks rounding ties.
- `keeps an exact boundary unchanged in %s mode`: Parameterized exact-boundary behavior.
- `ceils across an hour and UTC midnight correctly`: Tests upward snapping across day boundaries.

#### floorNowToQuarterHour

- `implements the supplied Now-line examples without retaining seconds or milliseconds`: Verifies current-time flooring.

#### formatDuration

- `formats whole elapsed units from %s to %s`: Parameterized minute, hour, and day formatting.
- `uses 24-hour days rather than calendar/DST days`: Confirms elapsed-day semantics.
- `rejects equal and reversed ranges`: Rejects invalid duration inputs.

#### overlaps

- `returns true for identical, partial, and contained ranges %s–%s`: Parameterized positive overlap shapes.
- `returns false only for disjoint or endpoint-touching half-open ranges`: Tests negative and adjacent ranges.
- `accepts Date and epoch inputs`: Checks supported timestamp input types.
- `throws RangeError for zero-length or reversed ranges %j`: Parameterized invalid-range rejection.

#### projectToUtcDaySlots

- `returns one structural slice for a single-day range with no IDs or lifecycle statuses`: Checks the single-day projection shape.
- `splits a cross-midnight range into contiguous nonempty slices`: Verifies midnight splitting.
- `includes full UTC intermediate days in ascending order with no gaps or duplicate days`: Checks multi-day continuity.
- `does not create an empty extra day when the exclusive end is exactly midnight`: Prevents empty terminal slices.
- `rejects invalid, reversed, and zero-length ranges %j`: Parameterized invalid projection inputs.

### Shared cancellation dialog

Source: `riva_client/projects/booking-api/src/tests/cancel-booking-dialog.component.spec.ts`

- `derives single-day Upcoming from timestamps and offers only parent cancellation even from its sole slot`: Checks single-day action selection.
- `offers both enabled actions for multi-day Upcoming with an Upcoming selected day and only one filtered child DTO`: Checks multi-day parent/day actions.
- `keeps full cancellation available for multi-day Upcoming without fabricating a day action when no slot is selected`: Handles a missing day selection.
- `disables full cancellation for multi-day InProgress with an explanation but allows an Upcoming selected day`: Checks in-progress cancellation rules.
- `offers no enabled day cancellation for a selected %s slot`: Parameterized Past and InProgress day restrictions.
- `makes a %s parent read-only with no destructive action`: Parameterized Past and Cancelled parent restrictions.
- `makes single-day InProgress read-only even if the filtered DTO status is stale Upcoming`: Prefers timestamps over stale status.
- `shows the room and relevant parent and selected-slot UTC ranges`: Verifies cancellation context display.
- `uses the parent DELETE route for single-day cancellation, closes on 204, and emits one parent result`: Checks single-day completion.
- `uses the slot DELETE route and emits one slot result with exact IDs`: Checks selected-day completion.
- `uses the full multi-day DELETE route for Cancel Entire Booking`: Checks multi-day parent cancellation.
- `shows pending, disables every action, blocks duplicate DELETE and dismissal, then recovers on success`: Verifies pending-state guards.
- `keeps failure open with normalized alert detail, emits nothing, restores actions, and permits retry`: Checks failure and retry behavior.
- `keeps a failed selected-day cancellation open with the exact API title and detail`: Verifies API-provided day errors.
- `keeps a later retry pending state free of the stale failure alert`: Clears stale errors on retry.
- `Keep Booking dismisses without HTTP or completion emission`: Checks non-destructive dismissal.
- `uses native showModal and accessible native semantics without redundant roles, with contained overscroll`: Verifies native dialog accessibility.
- `closes only for an outside-to-outside pointer fallback gesture`: Checks valid outside dismissal.
- `does not close for an %s pointer gesture`: Parameterized mixed inside/outside gesture rejection.

## Resource Timeline application

### Booking state

Source: `riva_client/projects/resource-timeline/src/tests/bookings-state.service.spec.ts`

- `defaults to Active and calls only getUserBookings for the current active user`: Checks the initial user-scoped query.
- `uses getPastBookings({ userId }) for Past and refreshes the current scope on demand`: Checks mode-specific API selection and refresh.
- `cancels a slow previous-user Active response so it cannot replace the current user content`: Prevents stale user responses.
- `cancels stale Active work when Past is selected rapidly and ignores a late previous response`: Prevents stale mode responses.
- `clears scoped content while no active user exists and issues no user request`: Handles missing user selection.

### Timeline selection

Source: `riva_client/projects/resource-timeline/src/tests/timeline-selection.spec.ts`

- `proposes one snapped hour for a plain click and leaks no seconds or milliseconds`: Checks click selection defaults.
- `snaps forward and reverse drags to the same ascending covered UTC range`: Normalizes drag direction.
- `accepts exactly 15 minutes but rejects a drag that snaps below the minimum`: Tests minimum selection duration.
- `shortens a plain click at the following occupied boundary but keeps at least 15 minutes`: Clamps click selection to occupancy.
- `clamps a forward drag before occupancy and a reverse drag after occupancy`: Clamps both drag directions.
- `allows endpoint-touching ranges and rejects an anchor genuinely inside occupancy`: Checks half-open occupancy rules.
- `rejects starts equal to actual now and clamps reverse drags to the first future quarter hour`: Enforces future selection.
- `shortens at the exclusive 24:00 endpoint and never proposes beyond the UTC day`: Checks day-end bounds.
- `shows the snapped UTC tooltip only during the active gesture, never on hover, focus, or rest`: Controls tooltip visibility.

### Bookings view

Source: `riva_client/projects/resource-timeline/src/tests/bookings-view.component.spec.ts`

- `renders parent room/time data and per-day Past, InProgress, and Upcoming chips using explicit now`: Checks booking and lifecycle rendering.
- `opens the shared dialog with parent, selected future day, and explicit now for Cancel Day`: Verifies day-cancellation inputs.
- `opens an unstarted single-day full cancellation without a selected slot`: Checks single-day parent cancellation.
- `locks full cancellation for an InProgress multi-day parent while retaining its future day action`: Enforces multi-day cancellation cutoffs.
- `renders %s content read-only without cancellation actions`: Parameterized Past and Cancelled rendering.
- `keeps the embedded shared dialog open with exact API cancellation title/detail after a direct DELETE failure`: Preserves API errors after failure.
- `emits one shared refresh request on cancelCompleted without optimistic removal`: Refreshes only after successful cancellation.

### Timeline clock

Source: `riva_client/projects/resource-timeline/src/tests/timeline-clock.service.spec.ts`

- `keeps the marker still for seconds within a quarter hour and advances only at the next floor change`: Verifies marker update cadence.
- `uses actual now, not the floored marker, for validation and elapsed shading callers`: Separates actual time from display time.

### Workspace configuration

Source: `riva_client/projects/resource-timeline/src/tests/workspace-configuration.spec.ts`

- `removes the legacy development forwarding file`: Ensures the obsolete proxy file is absent.
- `serves resource-timeline directly on port 4200 with no forwarding option`: Checks the direct development-server configuration.
- `does not introduce an Angular serve forwarding option`: Prevents proxy configuration from returning.

### Timeline geometry

Source: `riva_client/projects/resource-timeline/src/tests/timeline-geometry.spec.ts`

- `uses an eight-hour Slider viewport over a 24-hour canvas and fits the whole day in Fit 24h`: Checks zoom geometry.
- `maps minute %i of the UTC day to shared x position %i`: Parameterized UTC-minute-to-pixel mapping.
- `supports the exclusive 24:00 endpoint and clamps pointer math to the selected UTC day`: Checks pointer bounds.
- `snaps pointer positions to exact 15-minute UTC strings without seconds or milliseconds`: Verifies pointer snapping.
- `keeps scrubber and pan offsets inside one bounded shared scroll range`: Checks scroll bounds.

### Booking drawer

Source: `riva_client/projects/resource-timeline/src/tests/booking-drawer.component.spec.ts`

- `is a non-modal labelled aside with UTC controls and 15-minute steps, leaving no native dialog`: Verifies structure and accessibility.
- `emits an available advisory timeline ghost without rendering drawer status or validation feedback`: Checks available selection preview.
- `emits an occupied advisory ghost using off-day slots but shows no overlap alert before submission`: Checks occupied preview without invented errors.
- `uses half-open ghost overlap, excludes cancelled slots, and keeps incomplete input non-green without a banner`: Tests preview occupancy rules.
- `keeps missing-active-user submission guarded without replacement frontend feedback`: Prevents submission without a user.
- `keeps a missing or unreadable %s prerequisite as a guarded no-op without a validation alert`: Parameterized incomplete-input guards.
- `guards submission when the drawer is closed`: Prevents closed-drawer submission.
- `keeps a locally occupied range advisory and occupied while its create request is pending, but still POSTs`: Leaves overlap decisions to the API.
- `submits exactly one active-user DTO in exact minute-only uppercase-Z UTC format and blocks duplicate submits`: Checks request format and pending deduplication.
- `sends a structurally complete API-invalid $name to creation instead of blocking it locally`: Parameterized API-owned semantic validation.
- `shows no frontend overlap or domain-validation alert for semantically invalid known-overlap input before an API response`: Prevents pre-response error banners.
- `closes and clears ghost/pending state after 201 and emits the created booking for shared refresh`: Checks successful creation.
- `renders exact distinct body-provided $status ProblemDetails title/detail without paraphrasing`: Parameterized API error display.
- `retains every entered value on privacy-safe structured 409 and lists all UTC conflict windows in response order`: Checks conflict privacy and input retention.
- `uses only the generic transport ProblemDetails fallback for a body-less offline status-0 failure`: Checks offline fallback and retry.
- `keeps input open with a usable retry after status %i failure and clears stale errors on retry`: Parameterized server-error retry.
- `dismisses temporary selection and advisory ghost without a create request`: Checks non-submitting dismissal.
- `submits the drawer DTO through a real POST to the direct default absolute bookings URL`: Verifies integration with the real HTTP service.

### Main application

Source: `riva_client/projects/resource-timeline/src/tests/app.component.spec.ts`

- `renders the locked brand and exactly two keyboard-operable primary views`: Checks branding and primary navigation.
- `renders each API room once with no hardcoded extras and filters case-insensitively`: Checks API-driven room rendering and search.
- `renders all 25 hourly ruler labels, subtle half-hour ticks, and actual-now/floored-marker boundaries`: Checks ruler and time display.
- `measures a %ipx viewport for Fit 24h and bounded Slider access through 24:00`: Parameterized viewport geometry.
- `re-measures the timeline viewport after resizing instead of retaining its initial geometry`: Checks resize handling.
- `reloads all-active occupancy when another date-strip day is selected`: Refreshes occupancy after day selection.
- `reloads all-active occupancy after the $accessibleName week shift`: Parameterized week navigation.
- `reloads all-active occupancy after native UTC date selection`: Refreshes occupancy after native date input.
- `switches owned details and anonymous Occupied blocks without identity, cancel actions, or coverage loss`: Checks ownership-dependent privacy.
- `shows a friendly accessible %s failure banner and retries the failed load`: Parameterized network/server recovery.
- `renders exact $operation ProblemDetails title/detail for an initial $status failure`: Parameterized initial-load API errors.
- `renders exact active-user-scoped ProblemDetails propagated through BookingsStateService`: Checks scoped booking errors.
- `refreshes both all-active occupancy and the current user bookings after drawer creation`: Checks post-create refresh.
- `uses the same two-view refresh after Bookings cancellation completes`: Checks post-cancel refresh.

### Timeline view model

Source: `riva_client/projects/resource-timeline/src/tests/timeline-view-model.spec.ts`

#### Rooms and ruler

- `deduplicates API rooms by roomId, preserves first-seen order, and adds no fallback rooms`: Checks room normalization.
- `uses a trimmed case-insensitive room-name search without duplicating rows`: Checks room filtering.
- `returns exactly 00:00 through 24:00 and only subtle unlabeled half-hour ticks`: Verifies ruler labels.
- `floors the Now marker to a quarter hour but shades elapsed time through actual now`: Separates marker and shading time.
- `omits the marker and past shading on future dates and fully shades elapsed dates`: Handles date-specific time decoration.

#### Occupancy, ownership, and multi-day projection

- `reverses owned details and anonymous Occupied presentation without losing coverage`: Checks ownership and privacy projection.
- `derives Day X/Y from the parent UTC range even when the API returns one date-filtered slot`: Checks multi-day labels.
- `blocks every active covered day but ignores cancelled slots`: Verifies active occupancy projection.
- `allows cancellation only for an owned unstarted segment: %s %s`: Parameterized cancellation eligibility.

## Riva Stays application

### My Stays view

Source: `riva_client/projects/riva-stays/src/tests/my-stays.component.spec.ts`

- `filters Active to non-cancelled InProgress/Upcoming parents whose end is after explicit now`: Checks active-stay eligibility.
- `renders parent range, derived lifecycle, and returned active nights while hiding cancelled children`: Checks stay and night rendering.
- `uses structural parent day projection, not filtered slots.length, to expose both multi-day actions`: Preserves multi-day actions with filtered DTOs.
- `offers parent-only full cancellation for an Upcoming single-day stay`: Checks single-day cancellation actions.
- `locks full cancellation for an InProgress multi-day stay but leaves only its future night cancellable`: Enforces multi-day cutoffs.
- `has no cancellation path for an InProgress single-day stay or any Past stay`: Checks unavailable cancellation states.
- `issues the parent DELETE through the shared dialog and refreshes only after success`: Verifies parent cancellation and refresh.
- `issues the selected-night DELETE and refreshes without optimistically removing sibling nights`: Verifies night cancellation and retained siblings.
- `retains data and exact shared API failure details after a failed cancellation`: Preserves state and API errors after failure.

### Reserve dialog

Source: `riva_client/projects/riva-stays/src/tests/reserve-dialog.component.spec.ts`

- `begins the HTML template with a summary comment documenting the native Reserve dialog`: Verifies the required template documentation.
- `opens a native accessible dialog with the fixed API suite and no redundant dialog ARIA`: Checks native dialog semantics.
- `prefills the complete selected range when it is entirely open`: Checks full-range prefill.
- `prefills the earliest open interval for an implicit remaining-Today range with multiple windows`: Checks implicit-range prefill.
- `prefills every explicit field exactly despite $occupancy`: Parameterized explicit-range prefill under partial/no availability.
- `synchronizes a newly authoritative explicit range without redirecting to partial open windows`: Honors explicit outer selections.
- `synchronizes back to chronological implicit earliest-open prefill when the outer mode becomes all blank`: Restores implicit prefill.
- `does not overwrite modal-local edits for unrelated clock, active-user, or occupancy identity changes`: Isolates local edits.
- `keeps native time values, selected options, and blank placeholders synchronized after open and local edits`: Checks native control synchronization.
- `submits exactly the active-user DTO in minute-only uppercase-Z UTC and deduplicates pending requests`: Checks creation request and pending guard.
- `sends a complete semantically invalid $name to POST instead of locally validating it`: Parameterized API-owned semantic validation.
- `does not use known local occupancy as an early-return creation gate`: Leaves overlap enforcement to the API.
- `keeps missing %s input as a quiet guarded no-op`: Parameterized incomplete-input guards.
- `guards a missing active user without inventing a validation banner`: Prevents submission without a user.
- `prevents idle and Escape dismissal while pending, then closes and emits once on 201`: Checks pending dismissal and success behavior.
- `settles pending creation DOM after an asynchronous success without an unrelated click or manual final detection`: Verifies asynchronous DOM settling.
- `dismisses while idle without creating a booking`: Checks non-submitting dismissal.
- `keeps values and renders exact body-provided $status title/detail without paraphrasing`: Parameterized API error display.
- `renders every 409 conflict in response order without untrusted booker identity and retains all input`: Checks privacy-safe conflict rendering.
- `uses only the shared bodyless-offline fallback and retries the retained values`: Checks offline fallback and retry.
- `provides a working retry after 5xx and clears stale errors when values are edited`: Checks server-error recovery.

### Reservation HTTP contract

Source: `riva_client/projects/riva-stays/src/tests/reserve-booking-http.spec.ts`

- `POSTs the exact DTO directly to http://localhost:5050/v1/bookings without a proxy or filters`: Verifies direct booking creation through the real API service.

### Workspace configuration

Source: `riva_client/projects/riva-stays/src/tests/workspace-configuration.spec.ts`

- `registers a standalone application with strict application and test TypeScript configurations`: Checks workspace and TypeScript setup.
- `defines the exact port-4201 startup and ordered aggregate build/test scripts`: Verifies application scripts and port.
- `keeps direct absolute API configuration and introduces no development proxy`: Checks direct API access.

### Stay availability

Source: `riva_client/projects/riva-stays/src/tests/stay-availability.spec.ts`

- `returns the complete selected half-open range when the room has no occupancy`: Handles a completely available room.
- `subtracts partial occupancy and returns every ordered remaining open window`: Computes remaining availability.
- `omits a room range with no positive free interval`: Removes fully occupied ranges.
- `clips busy slots to the selected range instead of extending them`: Bounds occupancy subtraction to the search range.
- `merges overlapping and touching occupied slots before subtraction`: Normalizes occupied intervals.
- `uses half-open overlap so endpoint-touching occupancy does not block the range`: Preserves adjacent availability.
- `keeps an exactly 15-minute gap but discards a positive sub-15-minute gap`: Enforces minimum bookable gaps.
- `ignores a cancelled parent and all of its returned slots`: Reopens fully cancelled occupancy.
- `reopens a cancelled returned night even though the parent spans the full stay`: Handles returned cancelled children.
- `reopens a cancelled night omitted by the API rather than filling the parent continuous range`: Avoids treating the parent span as continuous occupancy.
- `derives a stable nonempty accent from room identity independent of card order and availability`: Checks stable room accents.

### Stay search and presets

Source: `riva_client/projects/riva-stays/src/tests/stay-search.spec.ts`

#### StayPresets

- `calculates the first quarter-hour strictly after $now`: Parameterized next-start calculation.
- `computes Tonight dynamically $name`: Parameterized Tonight presets across aligned and late-evening times.
- `computes Weekend · 2 Nights $name`: Parameterized weekend presets around Friday check-in.
- `computes Day-Use · 4h from nextStart at %s without fixed prototype dates`: Parameterized dynamic four-hour presets.

#### UTC controls and eligibility

- `offers all 96 accessible quarter-hour values on a future UTC date`: Checks future-day time options.
- `disables today options at or before an exactly aligned now`: Checks aligned current-time disabling.
- `disables only options at or before an unaligned now`: Checks unaligned current-time disabling.
- `validates finder eligibility for a $name without governing Reserve submission`: Parameterized finder-only range eligibility.
- `requires start strictly after now and end no later than the exact 90-day horizon`: Tests future-start and horizon limits.

#### Implicit remaining-Today range

- `starts strictly after $name and ends at the next UTC midnight`: Parameterized supported clock-input types.
- `returns the final positive 15-minute interval immediately before the late-evening boundary`: Checks the last usable interval.
- `returns a detectable zero-duration range during the final quarter-hour at %s`: Parameterized late-evening empty ranges.
- `uses exactly next-day midnight through 01:00 for the late-evening fallback at %s`: Parameterized fallback bounds.
- `rolls remaining-Today and fallback bounds across a UTC year boundary without local-time fields`: Checks UTC year rollover.

#### Next available window

- `chooses the globally earliest same-duration window across rooms, not a preferred room`: Searches globally by earliest time.
- `breaks equal-time ties by original API room order`: Checks deterministic ties.
- `raises an off-grid selected start and advances in exact 15-minute steps with unchanged duration`: Preserves duration while snapping.
- `never begins before nextStart when the selected range starts in the past`: Enforces future search starts.
- `reopens cancelled and omitted slots during the jump search`: Excludes cancelled occupancy from the search.
- `returns null when no same-duration candidate ends within the 90-day horizon`: Handles exhausted search horizons.

### My Stays state

Source: `riva_client/projects/riva-stays/src/tests/my-stays-state.service.spec.ts`

- `defaults to Active and calls only getUserBookings for the selected user`: Checks initial active-scope loading.
- `uses getPastBookings({ userId }) for Past and restores Active when switched back`: Checks mode-specific API selection.
- `refreshes only the current user and mode`: Verifies scoped refresh.
- `cancels a slow previous-user request so it cannot overwrite the current active user`: Prevents stale user responses.
- `cancels stale Active work when Past is selected and ignores a late Active response`: Prevents stale mode responses.
- `clears content and issues no request while no active user exists`: Handles missing user selection.
- `retains nonempty rows throughout a same-scope pending refresh and replaces them only on success`: Avoids clearing content during refresh.
- `publishes a normalized same-scope failure without wiping the last successful rows`: Preserves data on refresh failure.
- `clears loaded rows immediately on real user and mode changes before replacement responses arrive`: Prevents cross-scope content display.
- `keeps a newly selected failed scope empty instead of resurrecting the prior user rows`: Handles failure after scope changes.

### Main application

Source: `riva_client/projects/riva-stays/src/tests/app.component.spec.ts`

- `renders the locked brand, API users, live accessible UTC clock, and exactly two selected-state views`: Checks shell rendering and navigation.
- `keeps all four controls blank while immediately rendering every API room with its exact remaining-Today window`: Checks initial implicit availability.
- `recalculates suite availability only when the range, rooms, or occupancy change`: Checks calculation dependencies.
- `renders initial blank-finder cards and native placeholders after asynchronous startup without a final detection hack`: Verifies asynchronous startup rendering.
- `updates the visible scoped-stay DOM after an asynchronous user-scope response without another click`: Verifies asynchronous My Stays rendering.
- `renders every partial remaining-Today window and omits an unavailable room with a singular subtle count`: Checks partial availability and omitted counts.
- `changes active user and My Stays immediately without reloading or changing suite occupancy`: Isolates user changes from occupancy.
- `sets the current UTC date minimum and disables today times <= now while future choices stay enabled`: Checks native date/time constraints.
- `keeps finder native values, selected options, and blank placeholders aligned through edits, presets, and reset`: Checks control synchronization.
- `keeps partial or ineligible nonblank values quiet and never falls back to implicit Today`: Handles incomplete custom input quietly.
- `replaces implicit Today filtering with a complete eligible custom range whose availability differs`: Checks explicit custom searches.
- `immediately replaces differing implicit Today results with the $label preset`: Parameterized Tonight, Weekend, and Day-Use presets.
- `renders exact API room card titles/badges and every partial open window with singular omitted count and no identity`: Checks room-card content and privacy.
- `omits a fully booked room without a placeholder and uses readable plural omitted wording`: Checks fully booked room presentation.
- `keeps a room accent stable across active-user and availability rerenders`: Verifies accent stability.
- `shows all-booked remaining-Today recovery and jumps by the exact implicit duration without another occupancy request`: Checks all-booked recovery.
- `uses the dedicated late-evening empty state and an enabled exact one-hour next-day fallback jump`: Checks late-evening recovery.
- `does not call zero API rooms fully booked or offer a meaningless jump in the $state blank state`: Parameterized empty-API-room handling.
- `jumps to the globally earliest same-duration window and immediately rerenders the winning fully open card`: Checks next-window navigation.
- `opens an explicit partially occupied card with every exact outer value, never an earliest-open redirect`: Preserves explicit selections in Reserve.
- `synchronizes manual and preset explicit selections one-way while quiet edits retain submittable modal values`: Checks explicit-selection synchronization.
- `synchronizes a fixed open suite back to implicit earliest-open prefill on an all-blank return`: Restores implicit prefill.
- `re-prefills the same explicit range after local edits and quiet invalid finder states without reopening`: Checks explicit range re-prefill.
- `re-prefills the same implicit Today selection after local edits and quiet invalid finder states without reopening`: Checks implicit range re-prefill.
- `applies Jump to Next Available Window to the open fixed suite as an exact explicit selection`: Updates an open suite after jump.
- `isolates modal-local edits from the finder and uses fresh current outer values on reopen`: Checks modal edit isolation.
- `opens Reserve from blank outer controls with the implicit range and earliest open window, then refreshes without filling the finder`: Checks implicit reservation and refresh.
- `preserves cards and finder values while clearing parent Reserve state after $dismissal`: Parameterized Reserve dismissal behavior.
- `keeps pending creation guarded, then closes once and applies refreshed availability without a transient card wipe`: Checks creation pending and refresh stability.
- `refreshes unfiltered occupancy and hidden My Stays after creation while retaining finder values`: Checks post-create refresh scope.
- `keeps cancellation siblings visible during refresh and after the cancelled row is removed`: Checks cancellation refresh stability.
- `uses the same two-view refresh after shared cancellation completion`: Checks shared cancellation refresh.
- `refreshes exactly rooms, unfiltered occupancy, and the current hidden My Stays scope from the top bar`: Checks manual refresh scope.
- `clears a successful asynchronous retry banner and renders its rooms without manual final detection`: Verifies asynchronous retry recovery.
- `shows exact $operation API title/detail and retries the actual failed operation`: Parameterized operation-specific errors and retries.
- `shows a friendly offline rooms banner and clears it after a successful real retry`: Checks offline room-load recovery.
