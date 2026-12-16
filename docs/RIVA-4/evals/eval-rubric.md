# Eval Rubric

## RIVA-4 Independent Evaluation — Atomic Booking Creation, Retrieval, and Conflict Safety

### Evaluation Standard

Judge observable behavior through independent HTTP requests, direct PostgreSQL queries, source inspection, and clean build/runtime verification. Do not infer correctness from test names, a green submitted suite, DTO names, or transaction-looking code alone. Use raw JSON and raw response bodies where contract and privacy matter.

Approval requires at least **90/100** and satisfaction of every critical gate. Critical failures cannot be offset by other points. RIVA-5 list endpoints, RIVA-6 cancellation behavior, and RIVA-7's dedicated race suite are neither required nor substitutes for missing RIVA-4 behavior.

## Critical Gates

1. The complete .NET 10 solution builds and the full existing-plus-new suite passes against real PostgreSQL without disabling, skipping, or weakening earlier schema, validation, serialization, middleware, room/user, or SQL checks.
2. A successful POST genuinely commits one parent and the complete daily slot set atomically, returns `201` with the exact relative `Location`, and that URI returns the same complete booking through GET.
3. Every active same-room overlap is rejected by the GiST-backed path with no partial parent or child persistence. Multi-day failure on the first, middle, or last day is all-or-nothing.
4. A 409 reports all overlapping active slot ranges in an identity-free `conflicts` array; neither the existing booker's GUID nor name occurs anywhere in the raw body.
5. Required malformed/invalid inputs produce 400, missing/inactive entities and foreign-key races produce 404, and no listed case becomes an unhandled 500.
6. Persistence uses one explicit parameterized-Dapper transaction with ascending slot insertion and a usable post-rollback conflict query. Controllers, services, and repositories retain their required separation and DI lifetimes.

## Scored Criteria — 100 Points

### 1. Creation, Retrieval, JSON, and Lifecycle Behavior — 18 points

- **5 points:** An independent single-day POST returns `201 Created`, exact `Location: /v1/bookings/{bookingId}`, and a complete body. Following that relative URI returns `200`, not 404/500, with matching booking and slot IDs.
- **4 points:** POST and GET contain exactly the locked parent and slot fields, correct room/user display data, original parent span, persisted `createdAtUtc`, camelCase names, trailing-`Z` timestamps, ISO slot dates, string statuses, and ascending slots. No identity is omitted from successful read responses.
- **3 points:** Lifecycle derivation is correct at exact boundaries: cancellation takes precedence, future start is Upcoming, started-but-not-ended is InProgress, and end at/before now is Past. Parent and slot calculations use their own timestamps and the injected clock.
- **3 points:** Same-room adjacent bookings and identical windows in different rooms both succeed; no false positive occurs at half-open endpoints or across rooms.
- **3 points:** The POST representation and subsequent GET agree in display fields, timestamps, statuses, slot ordering, and slot contents rather than returning a partially assembled creation-only object.

### 2. Validation, Reference Checks, and Error Fidelity — 14 points

- **6 points:** Independently exercise offset-less input, `-07:00`, `+00:00`, off-grid `:07`, under-15-minute duration, over-14-day duration, start equal to now, past start, zero-length, reversed, empty GUID, and malformed GUID. Every case returns 400; exact 15-minute and exact 14-day spans remain valid.
- **2 points:** Minimum-duration detail retains `at least 15 minutes`, and over-limit detail separately advises a `separate booking`; existing validation wording has not been casually changed.
- **3 points:** Unknown valid room, unknown valid user, committed inactive user, unknown GET booking ID, empty GET GUID, and malformed GET GUID yield their respective 404/400 outcomes without creating rows.
- **3 points:** Domain and binding failures are RFC 7807 `application/problem+json` with useful detail and request-path instance. A direct or otherwise deterministic SQLSTATE `23503` path is translated to 404/domain not-found with rollback rather than surfacing a database exception or generic 500.

### 3. Atomic Persistence, Splitting, and Insert Discipline — 18 points

- **5 points:** Direct SQL after a three-day success shows exactly one parent and three correct child rows: Dec 16 `10:00Z` through midnight, full Dec 17, and Dec 17 midnight through Dec 18 `14:00Z`. Slots are nonempty, contiguous, UTC-day bounded, active, and linked to the parent and room.
- **3 points:** The Dec 16 `23:00Z` to Dec 17 `00:00Z` boundary creates exactly one Dec 16 slot and no Dec 17 empty row. The original parent endpoints remain unchanged.
- **3 points:** A booking starting at Dec 18 `14:00Z` immediately after that multi-day span succeeds, proving the split's exclusive tail and database range semantics agree.
- **4 points:** Source and behavior confirm one transaction covers parent plus every slot, commit occurs only after all inserts, failures roll back, and slots are explicitly inserted by ascending `slot_start_utc`, not accidental list order.
- **3 points:** Existing schema remains the occupancy foundation: the partial GiST exclusion is only on active `booking_slots`, no parent exclusion or application-wide lock is introduced, and creation timestamps/status decisions use `TimeProvider` rather than system-clock calls.

### 4. Conflict Accuracy, Rollback, and Privacy — 24 points

- **7 points:** Against existing `10:00–11:00Z`, exact, partial-start, partial-end, contained, and wrapping requests each return 409 with nonempty detail and the actual occupied range. Each scenario leaves database state unchanged.
- **6 points:** A pre-existing 15-minute booking on the first, middle, and last day of separate three-day attempts rejects the entire attempt. Scoped direct-SQL comparisons show zero new parent and zero new child rows in every case, including no parent-only orphan.
- **5 points:** With occupied Dec 16 `10:00–11:00Z` and Dec 17 `14:00–15:00Z`, a spanning request returns both exact ranges in deterministic ascending order. Results are active BookingSlot ranges, not only the first exception, a merged approximation, or expanded parent spans.
- **4 points:** Across all conflict shapes and the multiple-conflict case, the entire raw body is free of the existing booker's GUID and name. Conflict items contain only `startUtc` and `endUtc`; `conflicts` is an array and normal ProblemDetails fields do not leak identity.
- **2 points:** The conflict lookup excludes cancelled slots, filters by requested room and half-open overlap predicates, and runs only after rollback on a fresh/usable connection or transaction.

### 5. Architecture, Maintainability, Swagger, and Scope — 14 points

- **4 points:** `BookingsController` only binds, delegates, logs, and forms HTTP results. Separate interface-backed booking service/repository implementations are scoped; existing validator, splitter, room lookup, active-user lookup, data source, and clock are reused with correct lifetimes.
- **3 points:** SQL is explicit, snake_case, and parameterized. Joined booking-read projection and DTO/status mapping are shared between POST and GET rather than duplicated; conflict SQL does not join/select user identity.
- **3 points:** Controller/service logging and rethrow conventions are present, only intended SQLSTATEs are translated, unexpected failures remain visible to global handling, classes are one per file, and file/method comments plus readable code satisfy repository conventions.
- **2 points:** Development Swagger remains operational and exposes both routes, request/success schemas, and documented validation/not-found/conflict outcomes for manual use.
- **2 points:** Existing DTO shapes/accessors and public contracts are unchanged, and no schedule, cancellation, authentication, frontend, schema-redesign, or dedicated race-suite work obscures this ticket's scope.

### 6. Build Health and Substantive End-to-End Verification — 12 points

- **5 points:** From a clean workspace, `dotnet build RivaBooking.sln` and `dotnet test RivaBooking.sln --nologo` complete successfully with substantive discovery, zero failures, and no skipped or weakened pre-existing checks.
- **4 points:** Submitted integration coverage genuinely uses the real application pipeline and shared PostgreSQL/FakeTimeProvider harness, includes direct database assertions for atomicity and rollback, and isolates shared-state scenarios without assuming globally empty booking tables.
- **3 points:** Independent reproduction confirms success, all overlap shapes, multi-day rollback positions, multiple conflicts, every listed 400/404 case, and Location dereferencing without relying exclusively on implementation-provided helpers or tautological assertions.

## Independent Holdout Verification Guidance

Start from a clean checkout and run the full build/test commands. Issue raw HTTP requests with distinct rooms and future December 2026 windows. Capture response status, headers, content type, and unparsed body. Follow the exact returned `Location` rather than reconstructing an ID manually.

Use direct SQL before and after each failed multi-day attempt, scoped to the selected room or unique fixtures, to detect both partial slots and an orphaned parent. Query slot dates/ranges directly for midnight and three-day cases. Do not treat HTTP 409 alone as proof of rollback.

For privacy, search the complete raw 409 body for both the seeded booker's deterministic GUID and display name, including `detail` and all extensions. For multiple occupancy, verify both exact daily windows and their ordering. Inspect conflict SQL and exception flow to ensure the read is post-rollback and does not expose identity.

Probe malformed route GUID and all-zero GUID separately, and create a committed inactive user for the inactive 404 case. Where practical, invoke the repository with a missing reference to verify the 23503 backstop independently of preliminary service checks. Inspect DI descriptors and source for scoped layers, transaction boundaries, ordered insertion, shared mapping, and absence of an application lock. Do not require cancellation visibility rules or simultaneous-request tests reserved for later tickets.
