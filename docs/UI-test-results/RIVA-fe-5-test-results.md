# RIVA-fe-5 UI Test Results

## Run Summary

- **Command:** `npx playwright test --reporter=json --timeout=600000`
- **Working directory:** `riva_test/BookingClientTest/`
- **Started:** `2026-12-20T05:10:43.089Z`
- **Overall duration:** 30.826 seconds
- **Browser project:** Chromium
- **Playwright result:** 10 passed, 0 failed, 0 skipped, 0 flaky
- **Replicated backend verification:** 50 / 50 steps passed
- **Exit code:** 0
- **Source matrix:** `docs/E2E-Verification.md`
- **Replica implementation:** `riva_test/BookingClientTest/specs/e2e-verification-replica.spec.ts`

The replica executes every `/v1` verification request from the loaded Riva Stays browser origin. Swagger is checked through real browser navigation because it is outside the frontend CORS contract. Historical and in-progress fixtures use isolated relative-UTC SQL setup; all assertions and subsequent lifecycle operations run through the browser. Fixture IDs and existing database rows are cleaned up independently.

Steps 4–6 verify fresh frontend reload behavior and identical API-driven payloads. The backend process-restart command itself remains part of the backend verification record.

## Playwright Test Descriptions, Expected Results, and Observed Results

### Test 1 — API-driven application boot

**Description:** Timeline and Stays render only the live API rooms and users.

**Expected:** Both applications request the live room and user endpoints successfully. The API supplies exactly 5 unique rooms and 15 unique users. Timeline renders one row per API room; Stays renders 15 user options, four initially blank finder controls, and unique API-backed suite cards without hardcoded extras.

**Observed:** Both room and user requests returned 200 with payloads identical to the direct API responses. Timeline rendered the exact 5 API rooms once each. Both applications rendered the exact 15 users. Stays retained all four blank controls and generated only unique cards sourced from API rooms with the expected room names.

**Source:** `riva_test/BookingClientTest/specs/api-driven-boot.spec.ts`

```text
Result: PASS
Duration: 457 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 2 — Twenty Stays tabs racing for one room

**Description:** Twenty Stays tabs produce one creation and nineteen privacy-safe conflicts for one room.

**Expected:** Twenty prepared Reserve dialogs submit the same room and UTC window together. Exactly one request returns 201 and nineteen return 409. The winning dialog closes without an alert; all losing dialogs remain open and display their own API ProblemDetails and occupied UTC windows. No identity or deadlock evidence is exposed, and exactly one active winning booking persists.

**Observed:** The completed histogram was exactly `{201: 1, 409: 19}`. One winner dialog closed cleanly and 19 losing dialogs remained open with verbatim API title/detail and covering conflict windows. Raw and visible conflicts contained only UTC window keys and no participant identity. No deadlock text appeared. One active booking persisted with the winner's booking ID, room, user, and exact requested bounds.

**Source:** `riva_test/BookingClientTest/specs/concurrency.spec.ts`

```text
Result: PASS
Duration: 6539 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 3 — Cross-app creation race

**Description:** Ten Stays and ten Timeline tabs race across apps and synchronize explicitly.

**Expected:** Ten Stays submissions and ten Timeline drawer submissions compete for one room/window, producing exactly one 201 and nineteen 409 responses. Winner UI closes, loser UI remains open with privacy-safe API errors, and one active winner persists. Explicit Stays refresh removes the unavailable suite, while My Stays and a fresh Timeline show the winning booking.

**Observed:** The cross-app histogram was exactly `{201: 1, 409: 19}` with no transport failures or deadlock evidence. The winning dialog or drawer closed and all 19 losing interfaces stayed open with matching API conflict alerts. Exactly one active booking persisted. After refresh, Stays omitted the suite and displayed the winner in My Stays; a fresh Timeline displayed the owned occupancy block.

**Source:** `riva_test/BookingClientTest/specs/concurrency.spec.ts`

```text
Result: PASS
Duration: 9523 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 4 — Browser-origin POSTs across five rooms

**Description:** Twenty browser-origin POSTs across five rooms yield exactly five winners and fifteen conflicts.

**Expected:** Four simultaneous requests per room produce one 201 and three 409 responses per room: five winners and fifteen conflicts overall. Each room persists exactly one active booking. All conflicts are privacy-safe. After refresh, all five suites disappear from Find a Stay and all five winners appear in My Stays.

**Observed:** The overall histogram was `{201: 5, 409: 15}`, and each of the five rooms independently returned `{201: 1, 409: 3}`. All 20 browser operations completed without transport or deadlock evidence. Exactly five distinct active bookings persisted, one per room, matching the tracked winners. Refresh removed all five suite cards and My Stays displayed every winning booking.

**Source:** `riva_test/BookingClientTest/specs/concurrency.spec.ts`

```text
Result: PASS
Duration: 506 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 5 — Concurrent cancellation dialogs

**Description:** Twenty prepared Cancel Booking dialogs produce one 204 and nineteen verbatim 409 alerts.

**Expected:** Twenty users prepared on the same upcoming booking submit full cancellation together. Exactly one DELETE returns an empty 204 and nineteen return 409. The winner dialog closes; every losing dialog remains open and displays its own API title and detail verbatim. The parent and all slots end cancelled with no active occupancy remaining.

**Observed:** The histogram was exactly `{204: 1, 409: 19}` with no deadlock evidence. The 204 winner closed without an alert. All 19 losing dialogs remained visible and showed the exact API ProblemDetails title and detail. The persisted parent was Cancelled, every slot was Cancelled, and the room/range had zero active bookings.

**Source:** `riva_test/BookingClientTest/specs/concurrency.spec.ts`

```text
Result: PASS
Duration: 7546 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 6 — Cancel-and-rebook race

**Description:** A browser-origin cancel-and-rebook wave allows at most one tracked replacement with privacy-safe conflicts.

**Expected:** One parent DELETE and 19 overlapping POSTs start together. The DELETE returns 204, at most one POST returns 201, and every other POST returns 409 without identity or deadlock evidence. The original parent remains cancelled, and active occupancy exactly matches the number of tracked replacement winners: zero or one.

**Observed:** All 20 operations completed. The sole DELETE returned 204 and all POSTs returned only 201 or 409. The number of 201 replacements was at most one; all conflicts were privacy-safe and no 500 or deadlock response occurred. The original booking was Cancelled, and the active booking count and identity exactly matched the tracked replacement winner set.

**Source:** `riva_test/BookingClientTest/specs/concurrency.spec.ts`

```text
Result: PASS
Duration: 399 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 7 — Cross-app consistency and conflict privacy

**Description:** A Stays booking blocks Timeline, an overlapping POST exposes only occupied UTC windows, and explicit refresh restores availability.

**Expected:** A Stays creation persists and appears in Timeline. Another user's overlapping Timeline submission returns a privacy-safe 409 and creates no booking. After the owner cancels through Timeline, Stays remains stale until explicit Refresh, then displays the suite and exact reopened UTC window.

**Observed:** The Stays booking appeared as an owned block and then as anonymous Occupied after switching users. The overlapping request returned 409 with non-empty startUtc/endUtc-only conflicts and no user identity; no second booking persisted. Timeline cancellation returned 204 and cancelled the original. Stays still omitted the suite before refresh, then showed it with the exact open window after refresh.

**Source:** `riva_test/BookingClientTest/specs/cross-app-consistency.spec.ts`

```text
Result: PASS
Duration: 1158 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 8 — Resource Timeline booking lifecycle

**Description:** Drag creates a booking, other users see only Occupied, and cancellation immediately reopens the track.

**Expected:** A real pointer drag and drawer submission create one Upcoming booking and slot with exact room/user/bounds. Another user sees only Occupied with no identity, cancel control, or scoped booking card. Owner cancellation returns 204, removes the block without reload, permits another drag over the same range, and preserves a cancelled audit record.

**Observed:** The API persisted the exact Upcoming parent and one matching slot. Switching users produced Occupied text, title, and aria-label with no creator identity or Cancel button; the other user's booking list contained no matching card. Owner cancellation returned 204 and removed the block. The identical range immediately accepted a new drag and displayed the correct proposed range. The stored parent and all slots were Cancelled.

**Source:** `riva_test/BookingClientTest/specs/resource-timeline.spec.ts`

```text
Result: PASS
Duration: 1209 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 9 — Riva Stays multi-day lifecycle

**Description:** Blank native controls, live occupied-room omission, Reserve, Drop This Night, and Cancel Entire Stay are exercised end to end.

**Expected:** Past dates are invalid and elapsed today times are disabled while the next quarter-hour is enabled. A fully occupied room is omitted while an open room shows its exact open window. A three-day reservation creates at least three Upcoming slots. Dropping one night returns 204 and preserves the remaining stay; cancelling the rest returns 204 and cancels the parent and every slot.

**Observed:** Both date controls enforced today's minimum and yesterday failed native validation. The elapsed quarter-hour option was disabled and the next was enabled. The occupied suite was absent and the target suite displayed the exact open window. The booking persisted with at least three Upcoming slots and matching My Stays nights. Drop This Night returned 204, removed only the selected night, and left the parent and other slots Upcoming. Full cancellation returned 204, removed the card, and cancelled the parent and all slots.

**Source:** `riva_test/BookingClientTest/specs/riva-stays.spec.ts`

```text
Result: PASS
Duration: 620 ms
Errors: none
Standard output: none
Standard error: none
```

### Test 10 — Frontend-origin RIVA-8 backend verification replica

**Description:** All 50 backend live checks preserve their expected results from the Riva Stays browser origin.

**Expected:** Every numbered check in `docs/E2E-Verification.md` preserves its HTTP status and substantive payload contract, including room/user bootstrap, Swagger, active/past filtering, creation and Location, conflict privacy, cancellation cutoffs and rollup, validation/not-found responses, and all four source concurrency races. No unexpected 500 or transport fault occurs.

**Observed:** All 50 numbered steps passed. The five 400 validations and three 404 lookups matched. The 100-request burst returned `{201: 1, 409: 99}`; different-room and adjacent-window races each returned `{201: 2}`; duplicate parent DELETE returned `{204: 1, 409: 1}`. All conflict-privacy, persistence, cancellation, and cleanup assertions passed with zero unexpected 500 responses and zero browser transport faults.

**Source:** `riva_test/BookingClientTest/specs/e2e-verification-replica.spec.ts`

```text
Result: PASS
Duration: 2026 ms
Errors: none
Standard output: 50 numbered step observations
Standard error: none
```

## RIVA-8 Frontend Replication — Expected and Observed

Dynamic booking IDs and UTC dates are summarized below by their verified invariant so this table remains comparable across isolated runs.

| Step | Expected | Observed | Result |
|---:|---|---|---|
| 1 | 200; page=1, pageSize=2, totalCount=5, totalPages=3, two default rooms. | 200; exact pagination envelope and two items observed. | PASS |
| 2 | 200; all five seeded rooms, totalCount=5 and totalPages=1. | 200; five rooms in ascending name order with expected totals. | PASS |
| 3 | 200; 15 active seeded users with deterministic identities. | 200; 15 unique active users from Alice through Olivia. | PASS |
| 4 | Fresh frontend reload returns the identical default room envelope without duplicates. | 200; payload byte-for-byte identical to Step 1 after reload. | PASS |
| 5 | Fresh frontend reload returns the identical five-room payload. | 200; payload identical to Step 2 after reload. | PASS |
| 6 | Fresh frontend reload returns the identical 15-user payload. | 200; payload identical to Step 3 after reload. | PASS |
| 7 | Swagger `/swagger` redirects to 200 HTML containing Swagger UI. | 301 → 200; rendered browser title was Swagger UI. | PASS |
| 8 | Swagger JSON returns OpenAPI v1 with eight paths covering ten operations. | 200; OpenAPI 3.0.4, 8 paths, 10 operations. | PASS |
| 9 | Active read contains the isolated InProgress and four Upcoming fixtures in ascending start order. | 200; all five fixtures had expected statuses and global results were ascending. | PASS |
| 10 | Midnight-crossing day-1 read exposes the first split slot ending at midnight. | 200; dynamic booking Day 1 ended exactly at 00:00Z on the next day. | PASS |
| 11 | Midnight-crossing day-2 room route exposes the second split slot. | 200; dynamic booking Day 2 covered 00:00Z through 01:30Z. | PASS |
| 12 | Multi-day middle-day room route exposes one full UTC-day slot. | 200; middle-day slot covered exactly 24 hours. | PASS |
| 13 | In-progress user read excludes the elapsed day and returns InProgress plus two Upcoming slots. | 200; parent InProgress with [InProgress, Upcoming, Upcoming]; elapsed slot excluded. | PASS |
| 14 | Past read contains all four historical archetypes and is descending by startUtc. | 200; all four fixtures were present and global results were descending. | PASS |
| 15 | Past roomId filter returns the three-day Past fixture with three Past slots. | 200; isolated dynamic booking returned three Past slots. | PASS |
| 16 | Past userId+date filter returns midnight-crossing Day 1 only. | 200; only the expected Day 1 slot was projected for the fixture. | PASS |
| 17 | Past roomId+userId+date filters return the isolated past single-day booking. | 200; isolated booking returned exactly one Past slot. | PASS |
| 18 | Unfiltered GET by ID returns all four independently projected in-progress slots. | 200; parent InProgress; slots [Past, InProgress, Upcoming, Upcoming]. | PASS |
| 19 | Single-day browser POST returns 201, complete BookingResponse, and exact relative Location. | 201; exact `/v1/bookings/{id}` Location and one Upcoming slot returned. | PASS |
| 20 | GET Location dereferences the same single-day booking. | 200; Location returned the same booking for Ivy with one slot. | PASS |
| 21 | Midnight-ending POST creates exactly one slot and no empty next-day slot. | 201; exactly one 23:00Z→00:00Z slot and zero empty next-day slots. | PASS |
| 22 | Two-day POST creates two ordered UTC-day slots. | 201; two ordered slots on consecutive UTC dates. | PASS |
| 23 | Overlap with a full-day booking returns 409 and its occupied window without identity. | 409 application/problem+json; exact occupied window returned and identity absent. | PASS |
| 24 | Overlap with midnight-crossing Day 2 returns that slot window without identity. | 409; exact Day 2 occupied window returned and identity absent. | PASS |
| 25 | Fifteen-minute overlap on a multi-day middle day returns the full-day occupied window. | 409; full middle-day occupied window returned and identity absent. | PASS |
| 26 | Setup POST creates the second occupied window on the following day. | 201; second window created on the following UTC day. | PASS |
| 27 | Cross-day overlapping POST returns both occupied windows in order without identity. | 409; exactly two occupied windows across both days; identity absent. | PASS |
| 28 | Full cancellation of an InProgress parent is rejected with 400 ProblemDetails. | 400 application/problem+json; already-started rejection returned. | PASS |
| 29 | Cancellation of the already-started slot is rejected with 400 ProblemDetails. | 400 application/problem+json; started-slot cancellation rejected. | PASS |
| 30 | Cancellation of an unstarted future slot on an InProgress booking returns empty 204. | 204; response body length was zero. | PASS |
| 31 | Follow-up GET preserves InProgress parent and projects future slot as Cancelled. | 200; parent InProgress; slots [Past, InProgress, Cancelled, Upcoming]. | PASS |
| 32 | Upcoming full-parent cancellation returns empty 204. | 204; response body length was zero. | PASS |
| 33 | Repeated full-parent cancellation returns 409 with empty conflicts and no identity. | 409; already-cancelled detail, conflicts=[], identity absent. | PASS |
| 34 | First of two slots cancels with empty 204 while one active slot remains. | 204; one active slot remained and parent stayed Upcoming. | PASS |
| 35 | Last remaining slot cancellation returns empty 204 and auto-cancels the parent. | 204; zero active slots remained and parent auto-cancelled. | PASS |
| 36 | Follow-up GET confirms Cancelled parent and both Cancelled slots. | 200; parent and both slots were Cancelled. | PASS |
| 37 | Deleting the rolled-up parent returns 409 without identity. | 409; already-cancelled detail, conflicts=[], identity absent. | PASS |
| 38 | +00:00 timestamps are rejected with 400 request validation ProblemDetails. | 400; `errors.$.startUtc` required a trailing-Z UTC timestamp. | PASS |
| 39 | Off-grid :07 timestamps are rejected with the 15-minute-grid 400 detail. | 400; exact 15-minute-grid validation detail returned. | PASS |
| 40 | A ten-minute booking is rejected with the minimum-duration 400 detail. | 400; `A booking must be at least 15 minutes.` | PASS |
| 41 | A booking longer than 14 days is rejected with the maximum-duration 400 detail. | 400; exact maximum-14-days validation detail returned. | PASS |
| 42 | A past startUtc is rejected with the strictly-future 400 detail. | 400; `startUtc must be strictly later than the current UTC time.` | PASS |
| 43 | An unknown room returns 404 Not Found ProblemDetails. | 404; exact unknown-room detail returned. | PASS |
| 44 | An unknown active user returns 404 Not Found ProblemDetails. | 404; exact unknown-active-user detail returned. | PASS |
| 45 | An unknown booking ID returns 404 Not Found ProblemDetails. | 404; exact unknown-booking detail returned. | PASS |
| 46 | 100 overlapping browser POSTs return exactly 1×201 and 99×409 with no faults or identity leaks. | {201: 1, 409: 99}; 500=0; transport faults=0; all 99 conflicts non-empty and privacy-safe. | PASS |
| 47 | Different rooms accept two simultaneous POSTs for the identical window. | {201: 2}; 409=0; 500=0; room-scoped isolation preserved. | PASS |
| 48 | Adjacent same-room half-open windows both return 201 without a boundary conflict. | {201: 2}; 409=0; 500=0; both adjacent bookings persisted. | PASS |
| 49 | Setup POST for duplicate parent DELETE returns 201 and a Location. | 201; dynamic cancellation target and exact Location created. | PASS |
| 50 | Two simultaneous duplicate parent DELETEs return exactly 1×204 and 1×409. | {204: 1, 409: 1}; 500=0; transport faults=0; empty 204 body; privacy-safe 409 with conflicts=[]. | PASS |

## Comparison Totals

| Measure | Backend source | Frontend replica |
|---|---:|---:|
| Numbered live checks | 50 / 50 passed | 50 / 50 passed |
| Validation and not-found matrix | 5 × 400 + 3 × 404 | 5 × 400 + 3 × 404 |
| Main concurrency scenarios | 4 / 4 passed | 4 / 4 passed |
| 100-request single-room burst | {201: 1, 409: 99} | {201: 1, 409: 99} |
| Different-room simultaneous creation | {201: 2} | {201: 2} |
| Adjacent half-open creation | {201: 2} | {201: 2} |
| Duplicate parent cancellation | {204: 1, 409: 1} | {204: 1, 409: 1} |
| Unexpected HTTP 500 responses | 0 | 0 |
| Browser transport faults in replicated races | 0 | 0 |
