# RIVA-8 Backend End-to-End Verification

> **Note — recorded 2026-12-17; the code has changed since.** This log is the RIVA-8 live run as executed. It
> was captured with the reusable seed script added in commit `d58cc49` (the revision line below names the RIVA-8 base
> commit it started from). Later changes that this log does not reflect:
>
> - Compose PostgreSQL moved from host port `5433` to **`5440`** (the API is still on `5050`).
> - Startup now retries transient database-connection failures instead of failing immediately.
> - Foreign-key indexes were added, and `POST /v1/bookings` now runs as a single SQL statement
>   (see [Performance-Improvements.md](Performance-Improvements.md)). The HTTP contract, status codes and response
>   bodies are unchanged.
> - The automated suite has grown from 225 tests (13 concurrency cases) to 232 tests (15 concurrency cases).
>
> To re-verify against the current code, repeat the steps below using port `5440` for direct database access.

## Scope and Environment

This is a fresh, data-backed live End-to-End verification record executed directly against the running `riva_BookingService` Kestrel process (`http://localhost:5050`) and a freshly reset local Docker Compose PostgreSQL 16 instance (`localhost:5433`). No xUnit, `WebApplicationFactory`, TestServer, or Testcontainers request is used as live evidence below; automated build/test checks are recorded separately in the Build & Automated Verification section.

Every scenario below is backed by real persisted data — either loaded once from the reusable idempotent seed script ([seed_e2e_bookings.sql](../riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql)) covering single-day, few-hours, midnight-crossing, and multi-day spans across `Past`, `InProgress`, and `Upcoming` states, or populated live through `POST /v1/bookings`.

- **Execution date:** 2026-12-17 (UTC)
- **Repository base revision:** `9a56244` (`main`)
- **Platform:** macOS on arm64
- **Database:** Fresh local Docker Compose `postgres:16-alpine` (`riva_takehome-postgres-1`, host port `5433`)
- **API base URL:** `http://localhost:5050` (started with literal `dotnet run --project riva_BookingService`)
- **Reusable booking seed script:** [`riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql`](../riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql) (8 bookings, 17 daily slots across `bookings` and `booking_slots`)
- **HTTP client convention:** `curl` for cold-start/restart smoke checks; independent Python `http.client.HTTPConnection` calls (and `threading.Barrier` for simultaneous concurrency launches) for Steps 7–50. All JSON `POST` requests sent `Content-Type: application/json`.

---

## Phase A — Fresh-Volume Cold Start, API-Only Restart & Reusable E2E Seeding

### Command Log A1 — Fresh Disposable Docker Compose Reset

```text
$ docker compose down -v && docker compose up -d --wait
Container riva_takehome-postgres-1 Removed
Volume riva_takehome_riva_postgres_data Removed
Network riva_takehome_default Created
Volume riva_takehome_riva_postgres_data Created
Container riva_takehome-postgres-1 Healthy
```

`docker compose ps` confirmed `riva_takehome-postgres-1` (`postgres:16-alpine`) running and healthy on `0.0.0.0:5433->5432/tcp`. Only the disposable local Compose volume `riva_takehome_riva_postgres_data` was recreated.

### Command Log A2 — Literal Cold Start

```text
$ dotnet run --project riva_BookingService
Using launch settings from riva_BookingService/Properties/launchSettings.json...
Now listening on: http://localhost:5050
Application started.
Hosting environment: Development
```

No initializer or startup error occurred.

### Step 1 — phase: cold start — `GET http://localhost:5050/v1/rooms`
- **Expected:** `200`; paginated envelope with `page=1`, `pageSize=2`, `totalCount=5`, `totalPages=3`, and 2 default items.
- **Actual:** `200 application/json; charset=utf-8`
```json
{"items":[{"roomId":"10000000-0000-0000-0000-000000000002","roomName":"Batman"},{"roomId":"10000000-0000-0000-0000-000000000001","roomName":"Iron Man"}],"page":1,"pageSize":2,"totalCount":5,"totalPages":3}
```
- **Result:** **PASS**

### Step 2 — phase: cold start — `GET http://localhost:5050/v1/rooms?page=1&pageSize=50`
- **Expected:** `200`; all 5 seeded superhero rooms (`totalCount=5`, `totalPages=1`).
- **Actual:** `200 application/json; charset=utf-8`; 5 items in ascending name order (`Batman`, `Iron Man`, `Spider-Man`, `Superman`, `Wonder Woman`), `totalCount=5`, `totalPages=1`.
- **Result:** **PASS**

### Step 3 — phase: cold start — `GET http://localhost:5050/v1/users`
- **Expected:** `200`; JSON array of 15 active seeded users (`Alice`–`Olivia`).
- **Actual:** `200 application/json; charset=utf-8`; 15 users with deterministic IDs `20000000-0000-0000-0000-000000000001` through `...0015`.
- **Result:** **PASS**

### Command Log A3 — API-Only Restart (Database Preserved)

Stopped only the `dotnet run` API process while keeping `riva_takehome-postgres-1` and its volume intact, then restarted with the exact literal command `dotnet run --project riva_BookingService`. Bound cleanly to `http://localhost:5050` with zero initializer errors.

### Step 4 — phase: restart — `GET http://localhost:5050/v1/rooms`
- **Expected:** Identical paginated envelope to Step 1 (`totalCount=5`, 2 default items).
- **Actual:** `200 application/json; charset=utf-8`; body identical to Step 1 (`Batman`, `Iron Man`, `totalCount=5`, `totalPages=3`).
- **Result:** **PASS**

### Step 5 — phase: restart — `GET http://localhost:5050/v1/rooms?page=1&pageSize=50`
- **Expected:** Identical 5-room payload to Step 2 (no duplicate rooms).
- **Actual:** `200 application/json; charset=utf-8`; identical 5 rooms and deterministic IDs.
- **Result:** **PASS**

### Step 6 — phase: restart — `GET http://localhost:5050/v1/users`
- **Expected:** Identical 15-user array to Step 3 (no duplicate users).
- **Actual:** `200 application/json; charset=utf-8`; identical 15 users and deterministic IDs.
- **Result:** **PASS**

### Command Log A4 — Load Reusable E2E Seed Dataset (Verified Idempotent)

```text
$ docker compose exec -T postgres psql -U riva -d riva_booking < riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql
BEGIN
INSERT 0 8
INSERT 0 17
COMMIT

$ docker compose exec -T postgres psql -U riva -d riva_booking < riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql
BEGIN
INSERT 0 0
INSERT 0 0
COMMIT

$ docker compose exec -T postgres psql -U riva -d riva_booking -c "SELECT count(*) AS bookings_count FROM bookings; SELECT count(*) AS slots_count FROM booking_slots;"
bookings_count: 8
slots_count:    17
```

Seeded reusable archetypes (all dates relative to UTC `2026-12-17`):
1. `30000000-...0001` — Past few-hours single day (`2026-12-10 09:00–11:30Z`, Iron Man, Alice, 1 slot)
2. `30000000-...0002` — Past multi-day (`2026-12-12 10:00Z → 2026-12-14 15:00Z`, Batman, Bob, 3 slots)
3. `30000000-...0003` — Past crossing UTC midnight (`2026-12-15 22:30Z → 2026-12-16 01:30Z`, Superman, Carol, 2 slots)
4. `30000000-...0004` — In-Progress multi-day (`2026-12-16 10:00Z → 2026-12-19 14:00Z`, Wonder Woman, David, 4 slots: `Past`, `InProgress`, `Upcoming`, `Upcoming`)
5. `30000000-...0005` — Upcoming single full business day (`2026-12-27 09:00–17:00Z`, Iron Man, Emma, 1 slot)
6. `30000000-...0006` — Upcoming few-hours single day (`2026-12-28 13:00–15:30Z`, Batman, Frank, 1 slot)
7. `30000000-...0007` — Upcoming crossing UTC midnight (`2026-12-29 23:00Z → 2026-12-30 01:30Z`, Spider-Man, Grace, 2 slots)
8. `30000000-...0008` — Upcoming multi-day (`2026-12-31 10:00Z → 2027-01-02 14:00Z`, Superman, Henry, 3 slots)

---

## Phase B — Swagger & Seeded Active/Past Read Verification (All Non-Empty)

### Step 7 — phase: Swagger — `GET http://localhost:5050/swagger`
- **Expected:** Redirect to `200 text/html` Swagger UI.
- **Actual:** `301` (`Location: swagger/index.html`) → `200 text/html;charset=utf-8` containing `<title>Swagger UI</title>`.
- **Result:** **PASS**

### Step 8 — phase: Swagger — `GET http://localhost:5050/swagger/v1/swagger.json`
- **Expected:** `200` OpenAPI v1 JSON document.
- **Actual:** `200 application/json;charset=utf-8`; `openapi: "3.0.4"`, `title: "Riva Meeting Room Booking API"`, `version: "v1"`, 8 path keys covering all 10 `/v1` operations.
- **Result:** **PASS**

### Step 9 — phase: seeded active read — `GET http://localhost:5050/v1/bookings`
- **Expected:** `200` non-empty array with all 5 active seeded bookings (`1 InProgress + 4 Upcoming`) ordered ascending by `startUtc`.
- **Actual:** `200 application/json`; 5 bookings returned:
  1. `30000000-0000-0000-0000-000000000004` (Wonder Woman, David, `InProgress`, 3 active slots)
  2. `30000000-0000-0000-0000-000000000005` (Iron Man, Emma, `Upcoming`, 1 slot)
  3. `30000000-0000-0000-0000-000000000006` (Batman, Frank, `Upcoming`, 1 slot)
  4. `30000000-0000-0000-0000-000000000007` (Spider-Man, Grace, `Upcoming`, 2 slots)
  5. `30000000-0000-0000-0000-000000000008` (Superman, Henry, `Upcoming`, 3 slots)
- **Result:** **PASS**

### Step 10 — phase: seeded midnight-crossing read (day 1) — `GET http://localhost:5050/v1/bookings?date=2026-12-29&roomId=10000000-0000-0000-0000-000000000005`
- **Expected:** `200` returning Grace's midnight-crossing booking Day 1 slot `[2026-12-29T23:00:00Z, 2026-12-30T00:00:00Z)`.
- **Actual:** `200 application/json`; 1 booking (`30000000-...0007`, Spider-Man, Grace, original span `2026-12-29T23:00:00Z`–`2026-12-30T01:30:00Z`, 1 matching slot `40000000-...0013` `[23:00Z, 00:00Z)`).
- **Result:** **PASS**

### Step 11 — phase: seeded midnight-crossing read (day 2) — `GET http://localhost:5050/v1/rooms/10000000-0000-0000-0000-000000000005/bookings?date=2026-12-30`
- **Expected:** `200` returning Grace's midnight-crossing booking Day 2 slot `[2026-12-30T00:00:00Z, 2026-12-30T01:30:00Z)`.
- **Actual:** `200 application/json`; 1 booking (`30000000-...0007`, 1 matching slot `40000000-...0014` `[00:00Z, 01:30Z)`).
- **Result:** **PASS**

### Step 12 — phase: seeded multi-day middle-day read — `GET http://localhost:5050/v1/rooms/10000000-0000-0000-0000-000000000003/bookings?date=2027-01-01`
- **Expected:** `200` returning Henry's 3-day booking middle-day slot `[2027-01-01T00:00:00Z, 2027-01-02T00:00:00Z)`.
- **Actual:** `200 application/json`; 1 booking (`30000000-...0008`, Superman, Henry, 1 matching slot `40000000-...0016` `[2027-01-01T00:00:00Z, 2027-01-02T00:00:00Z)`).
- **Result:** **PASS**

### Step 13 — phase: seeded in-progress user read — `GET http://localhost:5050/v1/users/20000000-0000-0000-0000-000000000004/bookings`
- **Expected:** `200` returning David's `InProgress` booking with 3 active slots (`InProgress`, `Upcoming`, `Upcoming`) and yesterday's `Past` slot excluded.
- **Actual:** `200 application/json`; 1 booking (`30000000-...0004`, Wonder Woman, `status: "InProgress"`, 3 slots: `40000000-...0008` `InProgress`, `...0009` `Upcoming`, `...0010` `Upcoming`).
- **Result:** **PASS**

### Step 14 — phase: seeded past read (all) — `GET http://localhost:5050/v1/bookings/past`
- **Expected:** `200` non-empty array returning all 4 bookings with elapsed slots in descending `startUtc` order.
- **Actual:** `200 application/json`; 4 non-empty bookings in descending order:
  1. `30000000-0000-0000-0000-000000000004` (Wonder Woman, David, `InProgress`, 1 elapsed yesterday slot)
  2. `30000000-0000-0000-0000-000000000003` (Superman, Carol, `Past`, 2 midnight-crossing slots)
  3. `30000000-0000-0000-0000-000000000002` (Batman, Bob, `Past`, 3 multi-day slots)
  4. `30000000-0000-0000-0000-000000000001` (Iron Man, Alice, `Past`, 1 few-hours slot)
- **Result:** **PASS**

### Step 15 — phase: seeded past read (`roomId` filter) — `GET http://localhost:5050/v1/bookings/past?roomId=10000000-0000-0000-0000-000000000002`
- **Expected:** `200` non-empty array returning Bob's 3-day past booking on Batman with 3 `Past` slots (descending).
- **Actual:** `200 application/json`; 1 booking (`30000000-...0002`, Batman, Bob, `status: "Past"`, 3 slots `40000000-...0004`, `...0003`, `...0002`).
- **Result:** **PASS**

### Step 16 — phase: seeded past read (`userId` + `date`, midnight-crossing) — `GET http://localhost:5050/v1/bookings/past?userId=20000000-0000-0000-0000-000000000003&date=2026-12-15`
- **Expected:** `200` non-empty array returning Carol's midnight-crossing past booking Day 1 slot `[2026-12-15T22:30:00Z, 2026-12-16T00:00:00Z)`.
- **Actual:** `200 application/json`; 1 booking (`30000000-...0003`, Superman, Carol, 1 slot `40000000-...0005` `[22:30Z, 00:00Z)` `Past`).
- **Result:** **PASS**

### Step 17 — phase: seeded past read (combined 3 filters) — `GET http://localhost:5050/v1/bookings/past?roomId=10000000-0000-0000-0000-000000000001&userId=20000000-0000-0000-0000-000000000001&date=2026-12-10`
- **Expected:** `200` non-empty array returning Alice's past 2.5h booking on Iron Man.
- **Actual:** `200 application/json`; 1 booking (`30000000-...0001`, Iron Man, Alice, 1 slot `40000000-...0001` `[09:00Z, 11:30Z)` `Past`).
- **Result:** **PASS**

### Step 18 — phase: seeded unfiltered `GET` by ID — `GET http://localhost:5050/v1/bookings/30000000-0000-0000-0000-000000000004`
- **Expected:** `200` unfiltered booking showing all 4 slots with independent statuses `[Past, InProgress, Upcoming, Upcoming]`.
- **Actual:** `200 application/json`; parent `status: "InProgress"`, slots `40000000-...0007` (`Past`), `...0008` (`InProgress`), `...0009` (`Upcoming`), `...0010` (`Upcoming`).
- **Result:** **PASS**

---

## Phase C — Live `POST /v1/bookings` Creation & `Location` Dereferencing

### Step 19 — phase: live `POST` single-day — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000001","userId":"20000000-0000-0000-0000-000000000009","startUtc":"2027-01-06T10:00:00Z","endUtc":"2027-01-06T11:00:00Z"}`
- **Expected:** `201 Created`, complete `BookingResponse`, exact relative `Location`.
- **Actual:** `201 application/json`; `Location: /v1/bookings/ae2dace9-1b81-4bc1-8067-38a37f80e74c`; booking ID `ae2dace9-1b81-4bc1-8067-38a37f80e74c`, slot `4b9e7e18-99c7-41bc-9099-8cc1c6212a50`, `status: "Upcoming"`.
- **Result:** **PASS**

### Step 20 — phase: live `GET` `Location` dereference — `GET http://localhost:5050/v1/bookings/ae2dace9-1b81-4bc1-8067-38a37f80e74c`
- **Expected:** `200 OK` matching Step 19 booking ID, Iron Man, Ivy, and 1 slot.
- **Actual:** `200 application/json`; booking ID `ae2dace9-1b81-4bc1-8067-38a37f80e74c`, `Iron Man`, `Ivy`, 1 slot.
- **Result:** **PASS**

### Step 21 — phase: live `POST` midnight-ending boundary — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000004","userId":"20000000-0000-0000-0000-000000000010","startUtc":"2027-01-06T23:00:00Z","endUtc":"2027-01-07T00:00:00Z"}`
- **Expected:** `201 Created` with **exactly 1 slot** on `2027-01-06` (zero empty `2027-01-07` slot).
- **Actual:** `201 application/json`; `Location: /v1/bookings/858342b8-350b-41f8-95f5-2a2722cd5b05`; 1 slot `a405ea84-9520-4208-9622-69506059c223` (`dateUtc: "2027-01-06"`, `[2027-01-06T23:00:00Z, 2027-01-07T00:00:00Z)`).
- **Result:** **PASS**

### Step 22 — phase: live `POST` 2-day booking (for slot rollup) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000002","userId":"20000000-0000-0000-0000-000000000011","startUtc":"2027-01-07T10:00:00Z","endUtc":"2027-01-08T12:00:00Z"}`
- **Expected:** `201 Created` with 2 ordered UTC-day slots for Karen on Batman.
- **Actual:** `201 application/json`; booking `93ab92f3-4657-4b1a-9b17-648207576cb5`, slots `255f50a6-6e9c-49dd-a410-24356323c17b` (`2027-01-07`) and `d0ebd0db-b09f-4179-bee4-b2015d25f74f` (`2027-01-08`).
- **Result:** **PASS**

---

## Phase D — Occupancy `409 Conflict` & Privacy Checks Against Real Data (All Non-Empty `conflicts`)

### Step 23 — phase: `409` overlap vs. seeded full-day booking — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000001","userId":"20000000-0000-0000-0000-000000000012","startUtc":"2026-12-27T11:00:00Z","endUtc":"2026-12-27T12:00:00Z"}`
- **Expected:** `409 application/problem+json` citing Emma's seeded `09:00–17:00Z` occupied window, zero user identity.
- **Actual:** `409 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"The requested booking overlaps one or more occupied time windows.","instance":"/v1/bookings","conflicts":[{"startUtc":"2026-12-27T09:00:00Z","endUtc":"2026-12-27T17:00:00Z"}],"traceId":"00-781881e90dead6bd18cea9813bfa5143-6704d02f680889a2-00"}
```
- **Privacy scan:** Confirmed absence of `bookedByUserId`, `bookedByUserName`, and all 15 user names/GUIDs. **PASS**

### Step 24 — phase: `409` overlap vs. seeded midnight-crossing booking — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000005","userId":"20000000-0000-0000-0000-000000000013","startUtc":"2026-12-30T00:30:00Z","endUtc":"2026-12-30T02:00:00Z"}`
- **Expected:** `409 application/problem+json` citing Grace's Day-2 `[00:00Z, 01:30Z)` slot, zero user identity.
- **Actual:** `409 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"The requested booking overlaps one or more occupied time windows.","instance":"/v1/bookings","conflicts":[{"startUtc":"2026-12-30T00:00:00Z","endUtc":"2026-12-30T01:30:00Z"}],"traceId":"00-aad8153f33cefcb46321c3e20d2adb41-26143ba7bd69fcdc-00"}
```
- **Privacy scan:** Zero user identity present. **PASS**

### Step 25 — phase: `409` overlap vs. seeded 3-day booking middle day — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000014","startUtc":"2027-01-01T12:00:00Z","endUtc":"2027-01-01T12:15:00Z"}`
- **Expected:** `409 application/problem+json` citing Henry's Day-2 `[2027-01-01T00:00:00Z, 2027-01-02T00:00:00Z)` slot, zero user identity.
- **Actual:** `409 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"The requested booking overlaps one or more occupied time windows.","instance":"/v1/bookings","conflicts":[{"startUtc":"2027-01-01T00:00:00Z","endUtc":"2027-01-02T00:00:00Z"}],"traceId":"00-27614096ea71483b64943aa0896836ed-b44f645f255c490e-00"}
```
- **Privacy scan:** Zero user identity present. **PASS**

### Step 26 — phase: multi-window `409` setup — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000001","userId":"20000000-0000-0000-0000-000000000001","startUtc":"2026-12-28T14:00:00Z","endUtc":"2026-12-28T15:00:00Z"}`
- **Expected:** `201 Created` on Iron Man Day +11 alongside Emma's seeded Day +10 booking.
- **Actual:** `201 application/json`; `Location: /v1/bookings/be0c2588-44c6-4583-a28d-4ef3c338bfd7`.
- **Result:** **PASS**

### Step 27 — phase: multi-window `409` (2 occupied windows) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000001","userId":"20000000-0000-0000-0000-000000000015","startUtc":"2026-12-27T15:00:00Z","endUtc":"2026-12-28T16:00:00Z"}`
- **Expected:** `409 application/problem+json` returning **both** occupied windows across `2026-12-27` and `2026-12-28`, zero user identity.
- **Actual:** `409 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"The requested booking overlaps one or more occupied time windows.","instance":"/v1/bookings","conflicts":[{"startUtc":"2026-12-27T09:00:00Z","endUtc":"2026-12-27T17:00:00Z"},{"startUtc":"2026-12-28T14:00:00Z","endUtc":"2026-12-28T15:00:00Z"}],"traceId":"00-c4204dd936fbeacd9a753db7d6790f8f-0817641cf57ef895-00"}
```
- **Privacy scan:** Zero user identity present. **PASS**

---

## Phase E — Two-Tier Soft Cancellation, Cutoffs & Last-Slot Auto-Rollup

### Step 28 — phase: in-progress parent `DELETE` rejected — `DELETE http://localhost:5050/v1/bookings/30000000-0000-0000-0000-000000000004`
- **Expected:** `400 application/problem+json` rejecting full cancellation of started booking.
- **Actual:** `400 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"Booking '30000000-0000-0000-0000-000000000004' cannot be cancelled because it has already started.","instance":"/v1/bookings/30000000-0000-0000-0000-000000000004","traceId":"00-17a88e602b37ef39120c4609b67e07b5-eb594d78fddf5809-00"}
```
- **Result:** **PASS**

### Step 29 — phase: in-progress started-slot `DELETE` rejected — `DELETE http://localhost:5050/v1/bookings/30000000-0000-0000-0000-000000000004/slots/40000000-0000-0000-0000-000000000008`
- **Expected:** `400 application/problem+json` rejecting cancellation of already-started today slot.
- **Actual:** `400 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"Booking slot '40000000-0000-0000-0000-000000000008' cannot be cancelled because it has already started.","instance":"/v1/bookings/30000000-0000-0000-0000-000000000004/slots/40000000-0000-0000-0000-000000000008","traceId":"00-878438c74dcb08e19e5bb32f18db84bd-65fde1e44a692fe1-00"}
```
- **Result:** **PASS**

### Step 30 — phase: in-progress future-slot `DELETE` succeeds — `DELETE http://localhost:5050/v1/bookings/30000000-0000-0000-0000-000000000004/slots/40000000-0000-0000-0000-000000000009`
- **Expected:** `204 No Content`, empty body (0 bytes).
- **Actual:** `204`; body length `0`.
- **Result:** **PASS**

### Step 31 — phase: in-progress follow-up `GET` — `GET http://localhost:5050/v1/bookings/30000000-0000-0000-0000-000000000004`
- **Expected:** `200 OK`; parent stays `InProgress`; slots are `[Past, InProgress, Cancelled, Upcoming]`.
- **Actual:** `200 application/json`; parent `status: "InProgress"`, slots `...0007` (`Past`), `...0008` (`InProgress`), `...0009` (`Cancelled`), `...0010` (`Upcoming`).
- **Result:** **PASS**

### Step 32 — phase: upcoming full-parent `DELETE` — `DELETE http://localhost:5050/v1/bookings/ae2dace9-1b81-4bc1-8067-38a37f80e74c`
- **Expected:** `204 No Content`, empty body.
- **Actual:** `204`; body length `0`.
- **Result:** **PASS**

### Step 33 — phase: repeat full-parent `DELETE` (`409`) — `DELETE http://localhost:5050/v1/bookings/ae2dace9-1b81-4bc1-8067-38a37f80e74c`
- **Expected:** `409 application/problem+json` (`already been cancelled`, zero user identity; `conflicts: []` is expected because duplicate cancellation is not a time-window overlap).
- **Actual:** `409 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"Booking 'ae2dace9-1b81-4bc1-8067-38a37f80e74c' has already been cancelled.","instance":"/v1/bookings/ae2dace9-1b81-4bc1-8067-38a37f80e74c","conflicts":[],"traceId":"00-d454b004e474481fa03f78529a7c0c5f-07d35a265252a2af-00"}
```
- **Result:** **PASS**

### Step 34 — phase: 2-day booking slot-1 `DELETE` — `DELETE http://localhost:5050/v1/bookings/93ab92f3-4657-4b1a-9b17-648207576cb5/slots/255f50a6-6e9c-49dd-a410-24356323c17b`
- **Expected:** `204 No Content`, empty body (1 active slot remains).
- **Actual:** `204`; body length `0`.
- **Result:** **PASS**

### Step 35 — phase: 2-day booking last-slot `DELETE` (auto-rollup) — `DELETE http://localhost:5050/v1/bookings/93ab92f3-4657-4b1a-9b17-648207576cb5/slots/d0ebd0db-b09f-4179-bee4-b2015d25f74f`
- **Expected:** `204 No Content`, empty body; 0 active slots remain so parent auto-cancels atomically.
- **Actual:** `204`; body length `0`.
- **Result:** **PASS**

### Step 36 — phase: follow-up `GET` verifying parent auto-rollup — `GET http://localhost:5050/v1/bookings/93ab92f3-4657-4b1a-9b17-648207576cb5`
- **Expected:** `200 OK`; parent `status: "Cancelled"`, both slots `Cancelled`.
- **Actual:** `200 application/json`; parent `status: "Cancelled"`, slots `255f50a6-...` (`Cancelled`) and `d0ebd0db-...` (`Cancelled`).
- **Result:** **PASS**

### Step 37 — phase: `DELETE` rolled-up parent (`409`) — `DELETE http://localhost:5050/v1/bookings/93ab92f3-4657-4b1a-9b17-648207576cb5`
- **Expected:** `409 application/problem+json` confirming parent was rolled up to cancelled, zero user identity.
- **Actual:** `409 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"Booking '93ab92f3-4657-4b1a-9b17-648207576cb5' has already been cancelled.","instance":"/v1/bookings/93ab92f3-4657-4b1a-9b17-648207576cb5","conflicts":[],"traceId":"00-046b062eb8940c45fbbb51118da7e520-367f0e35f19d6427-00"}
```
- **Result:** **PASS**

---

## Phase F — Validation (`400`) & Not-Found (`404`) Matrix (Verbatim Raw Bodies)

### Step 38 — phase: validation (`+00:00` rejected) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-01-11T10:00:00+00:00","endUtc":"2027-01-11T11:00:00+00:00"}`
- **Expected / Actual:** `400 application/problem+json; charset=utf-8`
```json
{"type":"https://datatracker.ietf.org/doc/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"One or more request parameters are invalid.","instance":"/v1/bookings","errors":{"request":["The request field is required."],"$.startUtc":["Expected a UTC timestamp string ending in 'Z'."]}}
```
- **Result:** **PASS**

### Step 39 — phase: validation (off-grid `:07`) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-01-11T10:07:00Z","endUtc":"2027-01-11T11:07:00Z"}`
- **Expected / Actual:** `400 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.","instance":"/v1/bookings","traceId":"00-bc102d602e3d2e0fd29157e4639c5dcb-93b9dda801d0303d-00"}
```
- **Result:** **PASS**

### Step 40 — phase: validation (`< 15 minutes`) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-01-11T10:00:00Z","endUtc":"2027-01-11T10:10:00Z"}`
- **Expected / Actual:** `400 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"A booking must be at least 15 minutes.","instance":"/v1/bookings","traceId":"00-de0731b051cd635bf8677bedbe1ec56d-66cd73695a7fee86-00"}
```
- **Result:** **PASS**

### Step 41 — phase: validation (`> 14 days`) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-01-11T10:00:00Z","endUtc":"2027-01-25T10:15:00Z"}`
- **Expected / Actual:** `400 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"A booking cannot exceed 14 days. Create a separate booking for the remaining time.","instance":"/v1/bookings","traceId":"00-9c5bfce6fdd1c313de803b345b1abcd0-a4a81989be82bcf8-00"}
```
- **Result:** **PASS**

### Step 42 — phase: validation (past `startUtc`) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2026-12-16T10:00:00Z","endUtc":"2026-12-16T11:00:00Z"}`
- **Expected / Actual:** `400 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"startUtc must be strictly later than the current UTC time.","instance":"/v1/bookings","traceId":"00-09cc955967812f5fc177c5553a0a6a3e-b3d8924083529170-00"}
```
- **Result:** **PASS**

### Step 43 — phase: not found (unknown room) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-00000000ffff","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-01-12T10:00:00Z","endUtc":"2027-01-12T11:00:00Z"}`
- **Expected / Actual:** `404 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.5","title":"Not Found","status":404,"detail":"Room '10000000-0000-0000-0000-00000000ffff' was not found.","instance":"/v1/bookings","traceId":"00-da43461f45b101849bb55ad32866825c-ddeaab495ef60cb1-00"}
```
- **Result:** **PASS**

### Step 44 — phase: not found (unknown user) — `POST http://localhost:5050/v1/bookings`
- **Body:** `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-00000000ffff","startUtc":"2027-01-12T12:00:00Z","endUtc":"2027-01-12T13:00:00Z"}`
- **Expected / Actual:** `404 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.5","title":"Not Found","status":404,"detail":"Active user '20000000-0000-0000-0000-00000000ffff' was not found.","instance":"/v1/bookings","traceId":"00-d42403199101429ce79c79ebb62077da-89199d855685ab25-00"}
```
- **Result:** **PASS**

### Step 45 — phase: not found (unknown booking) — `GET http://localhost:5050/v1/bookings/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`
- **Expected / Actual:** `404 application/problem+json`
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.5","title":"Not Found","status":404,"detail":"Booking 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' was not found.","instance":"/v1/bookings/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","traceId":"00-710fd0f13ca40a236f66842851146dd6-1ad45c8d6247e43b-00"}
```
- **Result:** **PASS**

---

## Phase G — Live HTTP Concurrency Verification Directly Against `http://localhost:5050` + Compose PostgreSQL

All concurrency races prepared independent HTTP connections and payloads first and released all worker threads simultaneously via a Python `threading.Barrier(N)`.

### Step 46 — phase: live concurrency — 100-request single-room overlapping `POST` burst
- **Requests:** 100 × `POST http://localhost:5050/v1/bookings` on Spider-Man (`10000000-...0005`), cycling all 15 seeded users with pairwise-overlapping windows on `2027-01-16` (`10:00/15/30/45Z → 11:15/30/45Z`).
- **Expected:** Exact `{201: 1, 409: 99}`, `500: 0`, zero transport faults; all 99 conflicts non-empty citing the winning window with zero user identity.
- **Actual complete histogram:** **`{201: 1, 409: 99}`**, `500: 0`, transport faults: `0`.
  - **Winner:** booking `fe03b185-0bb7-4230-8385-23258f8c7782`, window `[2027-01-16T10:45:00Z, 2027-01-16T11:15:00Z)`.
  - **Representative raw `409` body (verified across all 99 conflicts):**
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"The requested booking overlaps one or more occupied time windows.","instance":"/v1/bookings","conflicts":[{"startUtc":"2027-01-16T10:45:00Z","endUtc":"2027-01-16T11:15:00Z"}],"traceId":"00-fe2a2edf0ee112f03b2b8c86a90b6dd4-d3b3792792bcae8e-00"}
```
- **Result:** **PASS**

### Step 47 — phase: live concurrency — different rooms, identical window
- **Requests:** 2 × `POST http://localhost:5050/v1/bookings` for `2027-01-17T10:00:00Z → 11:00:00Z` on Batman (Bob) and Superman (Carol), released on a 2-party barrier.
- **Expected / Actual:** **`{201: 2}`**, `409: 0`, `500: 0`; created IDs `3cc55cf5-4286-4b09-bc35-85971cf76107` and `ed8caa44-e808-45b4-98f1-993181c45de5`.
- **Result:** **PASS**

### Step 48 — phase: live concurrency — adjacent same-room half-open windows
- **Requests:** 2 × `POST http://localhost:5050/v1/bookings` on Wonder Woman for `2027-01-18T10:00:00Z → 11:00:00Z` (David) and `2027-01-18T11:00:00Z → 12:00:00Z` (Emma), released on a 2-party barrier.
- **Expected / Actual:** **`{201: 2}`**, `409: 0`, `500: 0`; created IDs `ae1d21a0-138d-4079-9a53-87864f332841` and `5512c800-8209-43dd-8cc6-948aec4f3bb1`.
- **Result:** **PASS**

### Step 49 — phase: live concurrency setup — duplicate parent `DELETE` target
- **Request:** `POST http://localhost:5050/v1/bookings` with `{"roomId":"10000000-0000-0000-0000-000000000001","userId":"20000000-0000-0000-0000-000000000006","startUtc":"2027-01-19T10:00:00Z","endUtc":"2027-01-19T11:00:00Z"}`.
- **Actual:** `201 application/json`; `Location: /v1/bookings/5a44856d-0b17-4e5f-ba64-16918990f369`.
- **Result:** **PASS**

### Step 50 — phase: live concurrency — duplicate parent `DELETE`
- **Requests:** 2 identical `DELETE http://localhost:5050/v1/bookings/5a44856d-0b17-4e5f-ba64-16918990f369` calls released simultaneously on a 2-party barrier.
- **Expected / Actual:** **`{204: 1, 409: 1}`**, `500: 0`, transport faults: `0`; `204` body length `0`; raw `409` body (empty `conflicts` expected for duplicate cancellation; zero user identity):
```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"Booking '5a44856d-0b17-4e5f-ba64-16918990f369' has already been cancelled.","instance":"/v1/bookings/5a44856d-0b17-4e5f-ba64-16918990f369","conflicts":[],"traceId":"00-220b8087c3a5ab30093c1387a6864832-04c15b666eb8df13-00"}
```
- **Result:** **PASS**

---

## Build & Automated Verification (Current Run)

```text
$ dotnet build RivaBooking.sln --nologo
Build succeeded.
    0 Warning(s)
    0 Error(s)

$ dotnet test RivaBooking.sln --nologo --no-build --verbosity minimal
Passed! - Failed: 0, Passed: 225, Skipped: 0, Total: 225, Duration: 6 s
```

Three consecutive no-build concurrency suite runs (`dotnet test RivaBooking.sln --nologo --no-build --filter FullyQualifiedName~BookingServiceTest.ConcurrencyTests`):

| Run | Passed / Total | Failed | Skipped | Duration |
|---|---:|---:|---:|---:|
| 1 | 13 / 13 | 0 | 0 | 2 s |
| 2 | 13 / 13 | 0 | 0 | 2 s |
| 3 | 13 / 13 | 0 | 0 | 2 s |

---

## Final Totals and Coverage

| Measure | Observed result |
|---|---|
| Live HTTP steps executed / passed / failed | **50 executed / 50 passed / 0 failed** |
| Seeded reusable bookings & slots loaded | **8 bookings / 17 daily slots** (idempotent `ON CONFLICT DO NOTHING` verified on second run: `0` inserts) |
| Routes covered (`/v1`, all with non-empty data) | **10/10** (including non-empty `GET /v1/bookings/past` across 0, 1, 2, and 3 combinable filters) |
| Occupancy `409` conflict scenarios (all non-empty `conflicts`) | **5/5** (seeded full-day, seeded midnight-crossing, seeded 3-day middle day, multi-window 2-slot `conflicts`, and 99 losers in the live 100-request burst) |
| Two-tier cancellation & cutoff scenarios | In-progress parent `400`, started slot `400`, unstarted future slot `204`, upcoming parent `204` + repeat `409`, 2-day last-slot auto-rollup `204` → `Cancelled` → `409` |
| Validation (`400`) & Not-Found (`404`) matrix | All 5 `400` cases + all 3 `404` cases captured with verbatim RFC 7807 JSON bodies |
| Live HTTP concurrency scenarios covered | **4/4** including **100-request** single-room burst (`{201: 1, 409: 99}`), different rooms (`{201: 2}`), adjacent (`{201: 2}`), duplicate `DELETE` (`{204: 1, 409: 1}`) |
| Swagger coverage | `/swagger` (`301` → `200` HTML) + `/swagger/v1/swagger.json` (`200` OpenAPI `3.0.4`) |
| Unexpected HTTP `500` count | **0** across all 50 live steps (including all 106 concurrent HTTP requests) |
| Build / automated tests | `0` warnings, `0` errors; **225/225** full suite; **3 × 13/13** concurrency runs |
| Related documentation | [README.md](../README.md), [GLOSSARY.md](GLOSSARY.md), [Improvements-Roadmap.md](improvements/Improvements-Roadmap.md), [ADRs 0001–0004](adr/0001-split-bookings-into-per-day-slots.md) |
