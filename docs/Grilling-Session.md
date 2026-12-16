# Grilling & Domain Modeling Session — Riva Booking Service

> **Source Document:** `Requirements-Plan.txt` (cross-referenced with `Team_Lead_Take_Home_Assessment_Prevent_Double_Bookings.pdf` and `Exploratory-Chat.md`)  
> **Artifacts Folder:** `/Users/ali/code_assign/riva_takehome/docs`  
> **Environment Verified:** .NET SDK `10.0.201`, Node `v26.13.0` (`ng` not installed globally), Docker `29.2.1`; project subdirectories (`riva_BookingService`, `riva_client`, `riva_test/BookingServiceTest`, `riva_test/BookingClientTest`) are currently empty.

---

## Round 1 — Domain Boundaries, API Semantics & Architecture Frontier

❓ **Q1** - **Domain Framing & Core Terminology**: The assessment brief describes **meeting rooms** limited to one calendar day, while your kickoff call introduced a **hotel**-style multi-day mental model. Should we establish **Meeting Room Booking (with multi-day support)** as the single bounded context, with four canonical domain terms in our glossary—**Room** (a bookable meeting space), **User** (a seeded person who books rooms), **Booking** (a parent reservation spanning one or more UTC calendar days), and **BookingSlot** (a single UTC calendar-day occupancy slice owned by a Booking)—and explicitly avoid overloaded synonyms like *reservation*, *schedule*, *meeting*, or *account*?

➡️ Yes — anchor the domain on **Meeting Room Booking** with multi-day reservations decomposed into single-day **BookingSlots**, and standardize the glossary on `Room`, `User`, `Booking`, and `BookingSlot`.

---

❓ **Q2** - **In-Progress Booking Lifecycle & Cancellation Boundary**: Consider a concrete edge case: it is **Tuesday 10:00 UTC**, and an active booking runs **Monday 09:00 UTC → Wednesday 17:00 UTC** (or a single-day booking runs **09:00–11:00 UTC**). Right now `Requirements-Plan.txt` blocks creating bookings in the past (`startUtc < nowUtc`) and blocks cancelling bookings whose `endUtc <= nowUtc`, which implies an **in-progress** booking (`startUtc <= nowUtc < endUtc`) *can* be cancelled—meaning cancelling it on Tuesday would retroactively soft-cancel Monday's already-completed slot. Should we tighten the rule so a booking is only cancellable **before it starts** (`startUtc > nowUtc`), returning `400 Bad Request` for both **in-progress** and **past** bookings (while still showing in-progress bookings on the active schedule until `endUtc <= nowUtc`)?
- Option A (Recommended): Cancellable only while **Upcoming** (`startUtc > nowUtc`); in-progress bookings stay visible on the active schedule until `endUtc <= nowUtc`, preserving historical slot integrity.
- Option B: Allow cancelling **In-Progress** bookings (`nowUtc < endUtc`), soft-cancelling the parent and *all* child slots including already-elapsed days.
- Option C: Allow cancelling **In-Progress** bookings by soft-cancelling only remaining/future slots (introduces partial cancellation and split parent/child state).

➡️ Yes (Option A) — only allow cancelling **Upcoming** (`startUtc > nowUtc`) bookings, returning `400` once a booking has started so historical slots are never retroactively erased.

---

❓ **Q3** - **Privacy Boundary: Booker Name on Schedule vs. `409 Conflict`**: `Requirements-Plan.txt` states that `409 Conflict` must **not** expose who booked the room, while `Exploratory-Chat.md` notes that showing who booked the room is vital. Should the schedule read endpoints (`GET /v1/rooms/{id}/bookings`, `GET /v1/bookings/past`, `GET /v1/users/{userId}/bookings`) **include** the booker's `userId` and `userName`, while `409 Conflict` responses intentionally **omit** the booker's identity and return only the occupied UTC time range(s)?

➡️ Yes — include `bookedByUserId` and `bookedByUserName` on schedule `GET` responses, and keep `409 Conflict` error payloads strictly free of user identity.

---

❓ **Q4** - **`409 Conflict` Payload for Multi-Day or Multiple Overlaps**: Suppose Room A already has two active bookings: `Dec 15 10:00–11:00Z` and `Dec 16 14:00–15:00Z`, and someone requests `Dec 15 09:00Z → Dec 16 16:00Z` (overlapping both). PostgreSQL's `23P01` exclusion error stops on the *first* conflicting `BookingSlot` inserted. When catching `23P01` (after rolling back the transaction), should the service query and return **all** active conflicting `BookingSlot` time ranges in a structured `conflicts` array inside RFC 7807 `ProblemDetails` extensions (alongside a readable `detail` message listing those UTC windows), rather than only reporting the first conflicting slot?

➡️ Yes — on `23P01`, roll back, query all overlapping active `BookingSlot` ranges for that room and window, and return them in `ProblemDetails` (`detail` + structured `conflicts: [{ startUtc, endUtc }]`), with no user details.

---

❓ **Q5** - **Read Endpoint Shape (`Booking` vs. `BookingSlot`) & Visibility of Past/Cancelled Rows**: When querying `GET /v1/rooms/{id}/bookings?date=2026-12-16` for a multi-day booking (`Dec 15 10:00Z → Dec 17 14:00Z`), the UI needs both that day's occupied slice (`00:00–24:00Z`) and the parent `bookingId` (plus overall span) so a user understands what cancelling it will affect. Should:
1. Room/past/user booking endpoints return **parent `Booking` DTOs** (including `bookingId`, `roomId`, `bookedByUserId`, `bookedByUserName`, `startUtc`, `endUtc`, `status`) with their relevant child `slots` attached (filtered to that day when `?date=` is supplied);
2. `GET /v1/rooms/{id}/bookings` return only **non-cancelled** bookings where `endUtc > nowUtc` (Upcoming + In-Progress);
3. `GET /v1/bookings/past` return only **non-cancelled** bookings where `endUtc <= nowUtc`; and
4. `GET /v1/users/{userId}/bookings` return all **non-cancelled** bookings for that user (both active and past, ordered chronologically, with computed `status`)?

➡️ Yes — return parent `Booking` DTOs with attached `slots`, hide cancelled rows from all three read views by default (retaining them in Postgres for audit), and keep `active` (`endUtc > nowUtc`) vs. `past` (`endUtc <= nowUtc`) cleanly partitioned.

---

❓ **Q6** - **All-Rooms Day View Endpoint**: The assessment brief says *"Seed three meeting rooms and show their bookings for a selected day."* Currently `Requirements-Plan.txt` only exposes per-room lookup (`GET /v1/rooms/{id}/bookings?date=YYYY-MM-DD`), which would force the UI to fire 5 parallel requests to render a multi-room day view. Should we add `GET /v1/bookings?date=YYYY-MM-DD` (returning active bookings across all rooms for that UTC date, with optional `roomId` filter) in addition to `GET /v1/rooms/{id}/bookings`?

➡️ Yes — add `GET /v1/bookings?date=YYYY-MM-DD` (optional `roomId`) so the frontend can render an all-rooms day schedule in a single API call while keeping `/v1/rooms/{id}/bookings` for room-scoped views.

---

❓ **Q7** - **Midnight Boundary, Time Granularity, & Maximum Multi-Day Span**: `Requirements-Plan.txt` mentions both `12:00:00 AM to 11:59:59 pm` (line 218) and half-open `[start, nextMidnight)` UTC ranges (line 36), and does not bound booking duration (so a 1-second or 10-year booking creating 3,650 `BookingSlot` rows would currently be valid). Should we standardize on:
1. **Strict half-open `[startUtc, endUtc)` UTC ranges** everywhere (a full UTC day slot is `[YYYY-MM-DDT00:00:00Z, (YYYY-MM-DD+1)T00:00:00Z)`—zero 1-second dead zone at midnight);
2. **Whole-minute precision** (reject sub-minute seconds/milliseconds or minimum `< 1 minute` with `400`); and
3. **Maximum booking duration of 30 calendar days** (reject longer spans with `400`) to prevent unbounded slot fan-out in one transaction?

➡️ Yes — enforce strict half-open `[startUtc, endUtc)` UTC intervals, whole-minute timestamps with a 1-minute minimum, and a 30-day maximum booking span.

---

❓ **Q8** - **Cancellation Ownership Without Authentication**: Since login/auth is explicitly out of scope, `DELETE /v1/bookings/{id}` does not receive a caller identity. Should `DELETE /v1/bookings/{id}` remain open (any caller can cancel any eligible booking by ID), with user-scoped ownership/admin authorization documented in the README under *What I'd Improve Next*—rather than passing a spoofable `userId` query param/header?

➡️ Yes — keep `DELETE /v1/bookings/{id}` unauthenticated without a fake `userId` check, and document proper JWT/SSO ownership authorization under *What I'd Improve Next*.

---

❓ **Q9** - **Backend Structure, SQL Data Access, & Deterministic Seed Data**: Should `riva_BookingService` be a **single ASP.NET Core 10 Web API project** with clean folder separation (`Controllers/`, `Models/` + `Models/Dtos/`, `Services/` or `Infrastructure/`, `Repositories/`), using **`Npgsql` + `Dapper`** with explicit parameterized SQL, `snake_case` PostgreSQL table/column names mapped to `PascalCase` C# models and `camelCase` JSON DTOs, and **deterministic hardcoded GUIDs** for the 5 seeded superhero rooms and 15 seeded users (`INSERT ... ON CONFLICT DO NOTHING`)?

➡️ Yes — single Web API project with clean folders, `Npgsql` + `Dapper` for explicit SQL, `snake_case` DB naming, and deterministic hardcoded seed GUIDs for 100% idempotent restarts and reproducible curl/test fixtures.

---

❓ **Q10** - **Integration Test PostgreSQL Strategy (`BookingServiceTest`)**: For `BookingServiceTest` (real PostgreSQL integration + concurrency tests), should we use **Testcontainers for .NET (`Testcontainers.PostgreSql`)** so `dotnet test` automatically provisions a fresh, isolated PostgreSQL container with zero manual setup (with an optional environment-variable override to target an external Postgres instance if desired), while `docker-compose.yml` serves local manual runs of the API + Angular app?

➡️ Yes — use `Testcontainers.PostgreSql` (with an optional connection-string env override) so `dotnet test` is completely self-contained and isolated from local dev data.

---

❓ **Q11** - **Grilling Scope (Backend-First vs. Full-Stack Now)**: `Requirements-Plan.txt` notes that the Angular frontend section will be filled out after the backend is completed. Should this grilling session lock down the **domain model, backend API contract, database/concurrency design, and backend test plan** now, and defer detailed Angular UI/UX & frontend test grilling to a focused follow-up round after the backend is built?

➡️ Yes — finish locking down the domain model, backend API, PostgreSQL schema/concurrency, and backend tests in this session, then grill the Angular frontend design once the backend is green.

### User Responses (Round 1)
- **Q1:** Yes — adopt the bounded terms (`Room`, `User`, `Booking`, `BookingSlot`).
- **Q2:** Introduce two categories of cancellation:
  1. **Single-day slot cancellation** for multi-day bookings: any individual day's `BookingSlot` can be cancelled as long as it is cancelled *before that day/slot starts* (e.g., for a Mon 13:00 → Thu 23:00 booking, on Tuesday a user can cancel Wednesday's slot anytime before `Wed 00:00:00Z`).
  2. **General start-time rule:** Once a booking's (or slot's) start time has passed, cancellation is disallowed and returns `400 Bad Request`.
- **Q3:** Yes — include the booking user's ID on read responses. *(Follow-up Q17 to confirm also including `bookedByUserName`.)*
- **Q4:** Yes — `409 Conflict` should return all conflicting occupied time ranges (without user identity).
- **Q5:** *(Unanswered in Round 1 — carried forward to Round 2 as Q12.)*
- **Q6:** Yes — add `GET /v1/bookings?date=YYYY-MM-DD` (core assignment requirement).
- **Q7:** Minimum duration **15 minutes**, maximum duration **2 weeks (14 days)**. Spans longer than 2 weeks return `400` asking the user to create a separate booking (UX rule).
- **Q8:** Yes — `DELETE` requires no caller `userId` (auth out of scope; note in README).
- **Q9:** *(Unanswered in Round 1 — carried forward to Round 2 as Q13.)*
- **Q10:** Yes — `Testcontainers.PostgreSql` is good, AND include direct SQL test scripts run against PostgreSQL to prove the database itself raises the expected constraint errors.
- **Q11:** Yes — lock down and build/test the backend first, then design and build the Angular frontend (tweaking backend if needed).

### Glossary & Artifact Updates After Round 1
- Created `/Users/ali/code_assign/riva_takehome/docs/GLOSSARY.md` with initial canonical terms (`Room`, `User`, `Booking`, `BookingSlot`).

---

## Round 2 — Carry-Overs, Single-Day Cancellation Semantics & Precision Frontier

❓ **Q12** - **Read Endpoint DTO Shape & Visibility of Cancelled/Past Rows** *(carry-over from Q5, updated for single-slot cancellation)*: Because a multi-day `Booking` can now have individual `BookingSlots` cancelled while other days stay active, should:
1. Read endpoints (`GET /v1/bookings`, `GET /v1/rooms/{id}/bookings`, `GET /v1/bookings/past`, `GET /v1/users/{userId}/bookings`) return **parent `Booking` DTOs** (`bookingId`, `roomId`, `roomName`, `bookedByUserId`, `bookedByUserName`, `startUtc`, `endUtc`, `status`) with their non-cancelled child `slots` array attached (filtered to `?date=` when provided);
2. `GET /v1/bookings` and `GET /v1/rooms/{id}/bookings` return only non-cancelled bookings/slots whose `endUtc > nowUtc` (Upcoming + In-Progress), hiding cancelled days so they appear immediately free;
3. `GET /v1/bookings/past` return only non-cancelled bookings/slots whose `endUtc <= nowUtc`; and
4. `GET /v1/users/{userId}/bookings` return all non-cancelled bookings for that user (both active and past, ordered chronologically, with computed `status`)?

➡️ Yes — return parent `Booking` DTOs with active (non-cancelled) `slots` attached, hiding cancelled bookings and cancelled slots from schedule/past/user views while keeping them in PostgreSQL for audit.

---

❓ **Q13** - **Backend Project Structure, SQL Access (`Npgsql` + `Dapper`), Naming & Deterministic Seed Data** *(carry-over from Q9)*: Should `riva_BookingService` be a **single ASP.NET Core 10 Web API project** with clean folder separation (`Controllers/`, `Models/` + `Models/Dtos/`, `Services/` or `Infrastructure/`, `Repositories/`), using **`Npgsql` + `Dapper`** with explicit parameterized SQL, `snake_case` PostgreSQL table/column names mapped to `PascalCase` C# models and `camelCase` JSON DTOs, and **deterministic hardcoded GUIDs** for the 5 seeded superhero rooms and 15 seeded first-name users (`INSERT ... ON CONFLICT DO NOTHING`)?

➡️ Yes — single Web API project with clean folders, `Npgsql` + `Dapper` for explicit parameterized SQL, `snake_case` DB naming, and deterministic hardcoded seed GUIDs for 100% idempotent restarts and reproducible fixtures.

---

❓ **Q14** - **Partial Cancellation: Parent `Booking` State & Last-Slot Rollup**: Walk through two concrete scenarios enabled by your Q2 single-day cancellation rule:
- *Scenario 1 (Middle day cancelled):* A booking spans `Mon 13:00Z → Thu 23:00Z` (Mon, Tue, Wed, Thu slots). On Tuesday, someone cancels **Wednesday's slot**. Mon, Tue, and Thu remain active.
- *Scenario 2 (Last active slot cancelled):* A booking spans `Wed 09:00Z → Thu 17:00Z`. On Tuesday, someone cancels Wed's slot, then cancels Thu's slot (or cancels the sole slot of a 1-day booking). Zero active slots remain.

Should Scenario 1 leave the parent `Booking` active (`cancelled_at_utc = NULL`, original `startUtc`/`endUtc` preserved) with only Wednesday's slot soft-cancelled, and should Scenario 2 atomically soft-cancel the **parent `Booking`** inside the same DB transaction whenever its last remaining active slot is cancelled?

➡️ Yes — keep the parent `Booking` active (preserving its original span) while at least one slot remains active, and automatically soft-cancel the parent `Booking` atomically when its last active slot is cancelled so no booking is ever orphaned with 0 active slots.

---

❓ **Q15** - **Full Booking Cancel (`DELETE /v1/bookings/{id}`) on an In-Progress Multi-Day Booking**: Suppose a booking runs `Mon 13:00Z → Thu 23:00Z` and it is now **Tuesday 10:00Z** (Monday is past, Tuesday is in progress, Wednesday & Thursday have not started yet). If a caller invokes the parent endpoint `DELETE /v1/bookings/{bookingId}`, should it reject with `400 Bad Request` because the parent booking has already started (`startUtc <= nowUtc`)—keeping `DELETE /v1/bookings/{id}` strictly all-or-nothing and directing callers to cancel individual upcoming days via the slot-cancel endpoint—rather than partially cancelling only Wednesday & Thursday?

➡️ Yes — keep `DELETE /v1/bookings/{bookingId}` strictly all-or-nothing (allowed only when `booking.startUtc > nowUtc`; otherwise `400`), and use the single-slot cancel endpoint for individual unstarted days of an in-progress multi-day booking.

---

❓ **Q16** - **Single-Slot Cancellation Endpoint Route & Status Codes**: Should single-day slot cancellation be exposed as `DELETE /v1/bookings/{bookingId}/slots/{slotId}`, returning:
- `204 No Content` when the slot is soft-cancelled (and parent auto-cancelled if it was the last active slot),
- `400 Bad Request` if `slot.startUtc <= nowUtc` (that slot has already started or ended) or either GUID is empty/malformed,
- `404 Not Found` if the booking or slot does not exist (or the slot doesn't belong to `bookingId`),
- `409 Conflict` if that slot is already cancelled?

➡️ Yes — expose `DELETE /v1/bookings/{bookingId}/slots/{slotId}` with `204` / `400` / `404` / `409` mirroring the parent cancel endpoint.

---

❓ **Q17** - **Booker Display Name on Schedule `GET` Responses**: In Q3 you confirmed including the booking user's ID on read responses. Should schedule `GET` responses include **both** `bookedByUserId` **and** `bookedByUserName` (the user's first name, joined from `users`) so the UI can display who booked the room without extra lookups, while `409 Conflict` responses omit both?

➡️ Yes — include both `bookedByUserId` and `bookedByUserName` on schedule `GET` responses, and omit both from `409 Conflict` payloads.

---

❓ **Q18** - **Whole-Minute Alignment & Cross-Midnight 15-Minute Rule**: Two quick edge cases on your Q7 duration rules (`>= 15 minutes` and `<= 14 days`):
1. Should timestamps allow any **whole minute** (e.g., `10:07Z → 10:22Z`, rejecting non-zero seconds/milliseconds with `400`) rather than forcing `:00/:15/:30/:45` clock boundaries?
2. For a cross-midnight booking like `Dec 15 23:55Z → Dec 16 01:00Z` (total = 65 min, but Dec 15's slot is 5 min), should the 15-minute minimum (and 14-day maximum) apply to the **overall `Booking`** duration rather than each individual split `BookingSlot`?

➡️ Yes — accept any whole-minute UTC timestamp (rejecting non-zero seconds/milliseconds with `400`), and enforce the 15-minute minimum and 14-day maximum on the overall `Booking` span (with a clear `400` message advising a separate booking when exceeding 14 days).

---

❓ **Q19** - **Direct PostgreSQL SQL Verification Scripts (`BookingServiceTest`)**: For your Q10 request to run raw SQL scripts against PostgreSQL to verify DB-level constraint enforcement (`23P01` GiST overlap exclusion, `23514` check constraints, `23503` foreign keys, partial-index rebooking after cancel), should we place readable `.sql` scripts under `BookingServiceTest/SqlTests/` and execute them automatically inside xUnit DB-constraint tests against Testcontainers PostgreSQL (so they both pass in `dotnet test` and can be inspected/run manually in `psql`)?

➡️ Yes — store standalone `.sql` verification scripts in `BookingServiceTest/SqlTests/` and run them automatically in xUnit against Testcontainers PostgreSQL.

---

❓ **Q20** - **ADRs to Record Under `docs/adr/`**: Three settled decisions meet all ADR criteria (*hard to reverse*, *surprising without context*, *genuine trade-off*):
1. `0001-split-bookings-into-per-day-slots.md` — Parent `bookings` + per-day `booking_slots` (reconciling the 1-day rule, multi-day bookings, and single-day slot cancellation).
2. `0002-postgres-gist-exclusion-constraint-for-concurrency.md` — Enforcing non-overlapping occupancy via a partial GiST exclusion constraint *only* on `booking_slots` (and deliberately not on `bookings`, nor via an app semaphore or queue).
3. `0003-seeded-users-without-authentication.md` — Normalizing `users` with 15 seeded single-first-name rows and no user-creation/auth endpoints instead of plain-text `booked_by`.
*(Plus `0004-explicit-sql-and-idempotent-startup-initializer.md` once Q13 is confirmed.)*

Should I write these concise ADRs under `/Users/ali/code_assign/riva_takehome/docs/adr/`?

➡️ Yes — create those concise ADRs under `/Users/ali/code_assign/riva_takehome/docs/adr/`.

### User Responses (Round 2)
- **Q12:** For `GET /v1/users/{userId}/bookings`, show only **active + upcoming** (non-cancelled) bookings; enhance `GET /v1/bookings/past` with an optional `userId` query parameter (`?roomId=&userId=&date=`) to fetch past bookings for a user.
- **Q13:** Yes — single ASP.NET Core 10 Web API application (`Npgsql` + `Dapper`, `snake_case` Postgres, deterministic seed GUIDs).
- **Q14:** Yes — keep parent `Booking` active while at least one `BookingSlot` remains active; automatically soft-cancel the parent `Booking` when all of its slots have been cancelled (explicit test case required).
- **Q15:** Yes — reject `DELETE /v1/bookings/{id}` with `400` once the booking has started (explicit test case required); use a dedicated endpoint to cancel individual unstarted slots.
- **Q16:** Yes — expose `DELETE /v1/bookings/{bookingId}/slots/{slotId}` returning `204` / `400` / `404` / `409`.
- **Q17:** *(Unanswered in Round 2 — carried forward to Round 3 as Q21.)*
- **Q18:** Wants to explore time granularity and cross-midnight 15-minute rule further (expanded in Round 3 as Q22).
- **Q19:** Yes — standalone `.sql` verification scripts in `BookingServiceTest/SqlTests/` run automatically via xUnit against Testcontainers PostgreSQL.
- **Q20:** Yes — create the ADRs under `/Users/ali/code_assign/riva_takehome/docs/adr/`.

### Glossary & ADR Updates After Round 2
- Updated `/Users/ali/code_assign/riva_takehome/docs/GLOSSARY.md` with canonical Lifecycle States (`Upcoming`, `In-Progress`, `Past`, `Cancelled`).
- Created 4 concise ADRs under `/Users/ali/code_assign/riva_takehome/docs/adr/`:
  - `0001-split-bookings-into-per-day-slots.md`
  - `0002-postgres-gist-exclusion-constraint-for-concurrency.md`
  - `0003-seeded-users-without-authentication.md`
  - `0004-explicit-sql-and-idempotent-startup-initializer.md`

---

## Round 3 — Final Edge Cases & Contract Precision

❓ **Q21** - **Booker Display Name on Schedule `GET` Responses** *(carry-over from Q17)*: Should all booking read endpoints (`GET /v1/bookings`, `/v1/rooms/{id}/bookings`, `/v1/bookings/past`, `/v1/users/{userId}/bookings`) include **both** `bookedByUserId` **and** `bookedByUserName` (joined from `users`), while `409 Conflict` error payloads omit both?

➡️ Yes — include both `bookedByUserId` and `bookedByUserName` on `GET` responses, and omit both on `409 Conflict`.

---

❓ **Q22** - **Exploring Time Granularity & Cross-Midnight 15-Minute Rule** *(deepening Q18)*: Here is the exact trade-off between the two timestamp rules for your `>= 15 minutes` and `<= 14 days` constraint:
- **Option A — Any whole-minute UTC timestamp (`:ss = 00`, zero ms), 15-min minimum on the overall `Booking`:**
  - *Pros:* Flexible for any API client (`10:07Z → 10:22Z` works); supports testing 1-minute overlaps (e.g., `10:00–10:15` vs `10:14–10:29`); cross-midnight bookings like `Dec 15 23:55Z → Dec 16 01:00Z` (65 min total) succeed even though Dec 15's slice is 5 minutes.
  - *Cons:* Allows odd off-grid times like `10:07–10:22` unless the Angular UI's time picker restricts users to 15-minute dropdown steps.
- **Option B — Strict 15-minute clock increments (`:00, :15, :30, :45`, zero seconds/ms):**
  - *Pros:* Calendar-grid clean (like Outlook/Google Calendar), prevents tiny unusable gaps between meetings, AND because UTC midnight (`00:00Z`) is itself a 15-minute boundary, **every** split cross-midnight `BookingSlot` is automatically `>= 15 minutes` (no 1–14 minute midnight slivers can ever exist!).
  - *Cons:* Rejects off-grid times like `10:07–10:22`, and the smallest possible overlap between two valid API bookings is 15 minutes (not 1 minute—though direct DB SQL tests can still prove 1-minute overlap rejection at the Postgres level).

Should we adopt **Option A** (accept any whole-minute UTC timestamp at the API with `>= 15 minutes` enforced on the overall `Booking`, leaving 15-minute picker steps as an optional frontend UX convenience)?

➡️ Yes (Option A) — accept any whole-minute UTC timestamp (`:ss = 00`), enforce the 15-minute minimum and 14-day maximum on the overall `Booking`, and keep `1-minute` overlap tests working end-to-end through the API. *(Say "Option B" if you'd rather enforce `:00/:15/:30/:45` strictly at the API boundary so every daily slot is guaranteed >= 15 min.)*

---

❓ **Q23** - **Active vs. Past Classification for In-Progress Multi-Day & Partially Cancelled Bookings**: Consider two concrete edge cases from Q12 + Q14:
1. *Mid-span multi-day booking:* A booking runs `Mon 13:00Z → Thu 23:00Z` and it is now **Tuesday 10:00Z**. Monday's slot has already ended (`Mon 24:00Z <= nowUtc`), while Tue/Wed/Thu are active/upcoming.
2. *Trailing days cancelled:* On Tuesday, the user cancels **Wednesday** and **Thursday** (leaving Mon & Tue active). On **Wednesday 01:00Z**, all remaining active slots have ended even though the parent `booking.endUtc` was originally Thu 23:00Z.

Should active vs. past queries classify at the **non-cancelled `BookingSlot` level** (`slot_end_utc > nowUtc` for active endpoints `/v1/bookings`, `/v1/rooms/{id}/bookings`, `/v1/users/{userId}/bookings`; `slot_end_utc <= nowUtc` for `/v1/bookings/past`)—grouped into their parent `Booking` DTO—so completed days appear in `/v1/bookings/past` and a booking whose trailing days were cancelled moves to past as soon as its last remaining active slot finishes?

➡️ Yes — partition active vs. past by non-cancelled `BookingSlots` (`slot_end_utc > nowUtc` vs `<= nowUtc`), grouped under their parent `Booking` DTO.

---

❓ **Q24** - **REST Contract Details: Ordering, Omitted Filters, `404` on Unknown Filter IDs, & `GET /v1/bookings/{id}`**: To lock down the remaining API contract edges before TDD:
1. **Ordering:** Sort active bookings/slots ascending by `startUtc` (soonest first), and `GET /v1/bookings/past` descending by `startUtc` (most recent first).
2. **Omitted filters:** `GET /v1/bookings` without `?date=` returns all active bookings across all rooms; `GET /v1/bookings/past` supports optional combinable `?roomId=&userId=&date=` filters (returning all past non-cancelled bookings when omitted).
3. **Unknown filter IDs:** Valid-format GUIDs in `?roomId=` or `?userId=` that do not exist in `rooms`/`users` return `404 Not Found` (empty/malformed GUIDs or invalid dates like `2026-02-30` return `400 Bad Request`).
4. **`201 Created` `Location` header:** Add `GET /v1/bookings/{id}` (`200 OK` / `404 Not Found`) so the `Location: /v1/bookings/{id}` header returned by `POST /v1/bookings` resolves cleanly.

Should we adopt all four rules?

➡️ Yes — adopt those ordering, filter-validation, and `GET /v1/bookings/{id}` (`Location` header) rules.

---

❓ **Q25** - **Exact UTC Offset & `startUtc == nowUtc` Boundaries**: Should we:
1. Accept both `Z` (`2026-12-16T10:00:00Z`) and `+00:00` (`2026-12-16T10:00:00+00:00`) as valid explicit UTC offsets, rejecting offset-less timestamps and non-zero offsets (`-07:00`, `+02:00`) with `400 Bad Request`; and
2. Allow booking creation when `startUtc >= nowUtc` (not in the past), while requiring strictly `startUtc > nowUtc` for cancellation (once `nowUtc >= startUtc`, the booking or slot has started and returns `400 Bad Request`)?

➡️ Yes — accept `Z` and `+00:00` (rejecting missing/non-UTC offsets with `400`), require `startUtc >= nowUtc` on creation, and require strictly `startUtc > nowUtc` on cancellation.

### User Responses (Round 3)
- **Q21:** Yes — include both `bookedByUserId` and `bookedByUserName` on `GET` responses, and omit both on `409 Conflict`.
- **Q22:** **Option B** — enforce strict **15-minute clock increments** (`:00`, `:15`, `:30`, `:45`, zero seconds/ms) consistently across backend and frontend, with a minimum duration of **15 minutes** (explicit message saying a booking must be at least 15 minutes) and maximum of **14 days** (explicit message advising a separate booking). Because UTC midnight (`00:00Z`) is itself a 15-minute boundary, every split `BookingSlot` is automatically `>= 15 minutes`.
- **Q23:** Confirmed — partition active vs. past by non-cancelled `BookingSlots` (`slot_end_utc > nowUtc` vs `<= nowUtc`), grouped under their parent `Booking` DTO. Once trailing slots are cancelled and earlier active days finish, the booking has no remaining active slots and is complete/past.
- **Q24:** Yes — adopt all four rules, and ensure `GET /v1/bookings` supports optional `?roomId=` alongside `?date=`.
- **Q25:** Creation requires strictly **`startUtc > nowUtc`** (matching cancellation's `startUtc > nowUtc`), and UTC timestamps must strictly end with **`Z`** (rejecting missing offsets, non-UTC offsets, and `+00:00` with `400`).

---

## Shared Understanding Summary (Backend Frontier Complete)

### 1. Domain Model & Docs
- **Glossary:** `/Users/ali/code_assign/riva_takehome/docs/GLOSSARY.md` (`Room`, `User`, `Booking`, `BookingSlot`, plus lifecycle states `Upcoming`, `In-Progress`, `Past`, `Cancelled`).
- **ADRs:**
  - `docs/adr/0001-split-bookings-into-per-day-slots.md`
  - `docs/adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md`
  - `docs/adr/0003-seeded-users-without-authentication.md`
  - `docs/adr/0004-explicit-sql-and-idempotent-startup-initializer.md`

### 2. API Contract (`/v1`, RFC 7807 `ProblemDetails`)
1. `GET /v1/rooms` → `200 OK`
2. `GET /v1/users` → `200 OK` (15 active single-first-name seeded users)
3. `GET /v1/bookings?date=YYYY-MM-DD&roomId={guid}` → `200 OK` (active non-cancelled slots `slot_end_utc > nowUtc`, ascending by `startUtc`; `400` bad date/GUID, `404` unknown `roomId`)
4. `GET /v1/bookings/{id}` → `200 OK` / `400` / `404` (dereferences `201` `Location` header)
5. `GET /v1/rooms/{id}/bookings?date=YYYY-MM-DD` → `200 OK` / `400` / `404` (active non-cancelled slots, ascending)
6. `GET /v1/bookings/past?roomId={guid}&userId={guid}&date=YYYY-MM-DD` → `200 OK` / `400` / `404` (past non-cancelled slots `slot_end_utc <= nowUtc`, descending by `startUtc`)
7. `GET /v1/users/{userId}/bookings` → `200 OK` / `400` / `404` (active + upcoming non-cancelled slots for user, ascending)
8. `POST /v1/bookings` → `201 Created` + `Location: /v1/bookings/{id}` (`400` validation, `404` unknown room or missing/inactive user, `409` conflict with all overlapping occupied slot ranges in `ProblemDetails.Extensions["conflicts"]` and `detail`, zero user info)
9. `DELETE /v1/bookings/{id}` → `204 No Content` (all-or-nothing parent cancel; `400` if `booking.startUtc <= nowUtc` or bad GUID, `404` not found, `409` already cancelled)
10. `DELETE /v1/bookings/{bookingId}/slots/{slotId}` → `204 No Content` (single-day slot cancel; atomically soft-cancels parent if last active slot; `400` if `slot.startUtc <= nowUtc` or bad GUID, `404` booking/slot not found or mismatch, `409` already cancelled)

*Read responses include `bookedByUserId`, `bookedByUserName`, parent `Booking` fields, and relevant non-cancelled child `slots`. Cancelled bookings and cancelled slots are retained in PostgreSQL for audit and excluded from schedule/past/user views.*

### 3. Validation & Time Rules
- **IDs:** Required non-empty GUIDs (`400` empty/malformed, `404` non-existent room or non-existent/inactive user).
- **Timestamps:** ISO-8601 UTC strictly ending with `Z` (reject offset-less, non-UTC offsets, and `+00:00` with `400`), zero seconds/milliseconds, aligned to 15-minute clock increments (`:00`, `:15`, `:30`, `:45`).
- **Duration:** `endUtc > startUtc`, minimum **15 minutes** (explicit `400` message), maximum **14 days / 2 weeks** (explicit `400` message advising a separate booking).
- **Half-open ranges:** `[startUtc, endUtc)` split at UTC midnight `00:00:00Z` into per-day `BookingSlots` (every split slot is guaranteed `>= 15 minutes`).
- **Future boundary (`TimeProvider`):** Strictly `startUtc > nowUtc` for both booking creation and cancellation (parent or slot).
- **Ownership:** No authentication on `DELETE` (out of scope; user-scoped auth documented in README *What I'd Improve Next*).

### 4. Architecture, PostgreSQL & Concurrency
- **Single ASP.NET Core 10 Web API** (`riva_BookingService`) with clean folders (`Controllers/`, `Models/` + `Models/Dtos/`, `Infrastructure/`, `Repositories/`).
- **Data access:** `Npgsql` (`NpgsqlDataSource` Singleton) + `Dapper` with explicit parameterized SQL, Scoped service/repository, `snake_case` PostgreSQL schema, `PascalCase` C# models, `camelCase` JSON DTOs.
- **Startup:** Idempotent `DatabaseInitializer` (`CREATE EXTENSION IF NOT EXISTS btree_gist`, `CREATE TABLE IF NOT EXISTS` with inline `CHECK`/`FK`/`EXCLUDE`, deterministic hardcoded GUIDs for 5 Marvel/DC superhero rooms and 15 active first-name users via `ON CONFLICT DO NOTHING`).
- **Concurrency:** Partial GiST exclusion constraint on `booking_slots` only (`EXCLUDE USING gist (room_id WITH =, tstzrange(slot_start_utc, slot_end_utc, '[)') WITH &&) WHERE (cancelled_at_utc IS NULL)`). Multi-day inserts and last-slot parent auto-cancellations run inside single DB transactions. On SQLSTATE `23P01`, roll back, query all overlapping active `booking_slots`, and return `409 Conflict` without booker details.

### 5. Backend Test Strategy (`riva_test/BookingServiceTest`)
- **TDD with xUnit + `Testcontainers.PostgreSql`** (with optional env-var connection string override) + `FakeTimeProvider`.
- **Direct SQL constraint verification scripts** under `BookingServiceTest/SqlTests/` run automatically against PostgreSQL via xUnit (proving Postgres itself throws `23P01` including 1-minute overlap, `23514` check violations, `23503` FK violations, and permits cancel-rebook cycles).
- **Full API integration & concurrency suite** covering all overlap shapes, adjacent bookings, different rooms, midnight boundary (`23:00Z → 00:00Z`), multi-day rollback on single-day conflict, single-day slot cancellation, auto-cancelling parent when last active slot is cancelled, rejecting parent cancel once started, active vs. past slot partitioning, UTC `Z`-only & 15-min/14-day validation, simultaneous overlapping/adjacent/different-room/duplicate-cancel concurrency, and startup idempotency.

### 6. Deferred Scope
- **Angular frontend (`riva_client`) & `BookingClientTest`:** Deferred to a focused follow-up grilling pass once the backend is built and all backend tests pass.

---

### Confirmation
- User confirmed the Shared Understanding Summary (keeping finalized decisions in `Grilling-Session.md`, `GLOSSARY.md`, and `docs/adr/` as-is).
- Next steps requested:
  1. Break the backend build into smaller verifiable tasks and save them to ClickUp list `1800810000001325` (`https://app.clickup.com/90141825417/v/l/li/1800810000001325?pr=1800810000000529`) using `/Users/ali/beamai-copy-agy/scripts`.
  2. Use the development harness under `/Users/ali/ali-Agents/Agent_learning/harness` for execution.

---

### Post-RIVA-2 / RIVA-3 Refinements
- **Swagger:** Added `Swashbuckle.AspNetCore` in Development (`/swagger`, `/swagger/v1/swagger.json`) so API contracts are inspectable and manually testable.
- **Exceptions Namespace:** Moved domain exceptions (`BookingValidationException`, `EntityNotFoundException`, `BookingConflictException`) into `riva_BookingService/Exceptions/` (`RivaBookingService.Exceptions`).
- **Rooms Pagination (RIVA-3 refinement):** `GET /v1/rooms?page=1&pageSize=2` returns a `PagedResponse<RoomResponse>` (`items`, `page`, `pageSize`, `totalCount`, `totalPages`) defaulting to **2 rooms per page** (max `50`, `400 ProblemDetails` on `page < 1`, `pageSize < 1`, or `pageSize > 50`, `200 OK` with empty `items` when `page > totalPages`) so rooms with many bookings remain readable in the UI. `GET /v1/users` remains unpaginated.
- **Error Handling & Logging:** Controllers and services wrap operations in `try/catch` with injected `ILogger<T>` and rethrow (`throw;`) so `GlobalExceptionHandler` + `AddProblemDetails()` return uniform RFC 7807 `ProblemDetails` (`400`, `404`, `409`, and frontend-safe `500` `detail`) without swallowing exceptions.
