# RIVA-8 Backend End-to-End Verification

## Scope and Environment

This is a new RIVA-8 execution record against the real Kestrel process and local Docker Compose PostgreSQL. No xUnit, `WebApplicationFactory`, TestServer, or Testcontainers HTTP request is used as live evidence below. Automated tests are reported separately in Phase B.

- **Execution date:** 2026-12-17 (UTC)
- **Repository revision:** `0bc0dee075d44305003d82ad0570bdaebe2eef8d`
- **Platform:** macOS on arm64; Darwin 25.6.0
- **Tools:** .NET SDK 10.0.404; Docker 29.2.1; Docker Compose v5.1.0; curl 8.7.1; jq 1.7.1; Python 3.15.2
- **Database:** fresh local Compose `postgres:16-alpine`, observed as PostgreSQL 16.16; host port 5433
- **API base URL:** `http://localhost:5050`
- **Request convention:** every JSON `POST` below used header `Content-Type: application/json` and exactly the body shown. GET/DELETE requests had no request body. Responses were captured with curl except the barrier races, which used independent Python `http.client.HTTPConnection` requests.
- **Result convention:** `PASS` means every stated expected invariant was observed. Redirect handling for `/swagger` is explicitly disclosed rather than hidden.

## Phase A — Fresh-Volume Cold Start and API-Only Restart

### Command log A1 — approved disposable-volume reset

```text
$ docker compose down -v && docker compose up -d --wait
Container riva_takehome-postgres-1 Stopped / Removed
Volume riva_takehome_riva_postgres_data Removed
Network riva_takehome_default Removed / Created
Volume riva_takehome_riva_postgres_data Created
Container riva_takehome-postgres-1 Started / Healthy
```

`docker compose ps` then showed only `riva_takehome-postgres-1`, healthy, publishing `0.0.0.0:5433->5432/tcp`. `docker compose exec -T postgres pg_isready -U riva -d riva_booking` returned `accepting connections`. The pre-reset volume listing contained only `riva_takehome_riva_postgres_data`; the reset removed and recreated that named disposable Compose volume. No unrelated volume, container, network, or database was removed.

### Command log A2 — literal cold startup

```text
$ dotnet run --project riva_BookingService
Using launch settings from riva_BookingService/Properties/launchSettings.json...
Now listening on: http://localhost:5050
Application started.
Hosting environment: Development
```

There was no initializer or startup error. Readiness was detected from the process log, not an unlogged HTTP request.

### Live cold-start smoke checks

### Step 1 — phase: cold start — `GET http://localhost:5050/v1/rooms`
Expected: `200`; two default items; `page=1`, `pageSize=2`, `totalCount=5`, `totalPages=3`.  
Actual: `200 application/json`; body:

```json
{"items":[{"roomId":"10000000-0000-0000-0000-000000000002","roomName":"Batman"},{"roomId":"10000000-0000-0000-0000-000000000001","roomName":"Iron Man"}],"page":1,"pageSize":2,"totalCount":5,"totalPages":3}
```

**PASS**.

### Step 2 — phase: cold start — `GET http://localhost:5050/v1/rooms?page=1&pageSize=50`
Expected: `200`; exactly five items and `totalCount=5`.  
Actual: `200 application/json`; `page=1`, `pageSize=50`, `totalCount=5`, `totalPages=1`; item names in observed order were Batman, Iron Man, Spider-Man, Superman, Wonder Woman (five total). **PASS**.

### Step 3 — phase: cold start — `GET http://localhost:5050/v1/users`
Expected: `200`; JSON array of exactly 15 users.  
Actual: `200 application/json`; array length 15, with IDs `20000000-0000-0000-0000-000000000001` through `...0015` and names Alice, Bob, Carol, David, Emma, Frank, Grace, Henry, Ivy, Jack, Karen, Liam, Maya, Noah, Olivia. **PASS**.

### Command log A3 — API-only restart

The `dotnet run` API process alone received `kill <API-only dotnet run PID>` and logged `Application is shutting down...`. Compose remained healthy and its data/container were not recreated. The literal startup command was run again:

```text
$ dotnet run --project riva_BookingService
Using launch settings from riva_BookingService/Properties/launchSettings.json...
Now listening on: http://localhost:5050
Application started.
Hosting environment: Development
```

Again there was no initializer/startup error.

### Live restart smoke checks

### Step 4 — phase: restart — `GET http://localhost:5050/v1/rooms`
Expected: same invariants and seed count as step 1.  
Actual: `200 application/json`; two items (Batman, Iron Man), `page=1`, `pageSize=2`, `totalCount=5`, `totalPages=3`; body matched step 1. **PASS**.

### Step 5 — phase: restart — `GET http://localhost:5050/v1/rooms?page=1&pageSize=50`
Expected: same five-item result as step 2.  
Actual: `200 application/json`; exactly Batman, Iron Man, Spider-Man, Superman, Wonder Woman; `totalCount=5`, `pageSize=50`, `totalPages=1`; body matched step 2. **PASS**.

### Step 6 — phase: restart — `GET http://localhost:5050/v1/users`
Expected: same 15-user result as step 3.  
Actual: `200 application/json`; exactly the same 15 IDs/names in the same order as step 3; body matched step 3. **PASS**.

## Phase B — Build and Automated Verification

These are process/test command results, not substitutes for the live HTTP steps.

### Command log B1 — solution build

```text
$ dotnet build RivaBooking.sln --nologo
Build succeeded.
    0 Warning(s)
    0 Error(s)
Time Elapsed 00:00:00.53
```

### Command log B2 — full solution test

```text
$ dotnet test RivaBooking.sln --nologo --verbosity minimal
Passed! - Failed: 0, Passed: 225, Skipped: 0, Total: 225, Duration: 5 s - BookingServiceTest.dll (net10.0)
```

There were no warnings/errors. Discovery remained at the 225-test baseline, including unit, standalone SQL constraint, HTTP integration, and concurrency coverage.

### Command log B3 — three consecutive no-build concurrency runs

Each invocation was exactly:

```text
dotnet test RivaBooking.sln --nologo --no-build --filter FullyQualifiedName~BookingServiceTest.ConcurrencyTests
```

| Run | Actual result | Failed | Skipped | Warnings/errors |
|---|---:|---:|---:|---:|
| 1 | 13 passed / 13 total | 0 | 0 | 0 |
| 2 | 13 passed / 13 total | 0 | 0 | 0 |
| 3 | 13 passed / 13 total | 0 | 0 | 0 |

No retries or rebuilds occurred between runs.

## Phase C — Live Functional HTTP and Swagger Walkthrough

All windows were strictly future relative to the observed 2026-12-17 UTC clock and aligned to 15-minute boundaries.

### Swagger

### Step 7 — phase: Swagger — `GET http://localhost:5050/swagger`
Expected: Swagger UI reachable as `200` HTML.  
Actual: the direct response was `301` with `Location: swagger/index.html`; repeating the same URL with standard curl redirect following (`-L`) recorded one redirect and final `200 text/html;charset=utf-8`. The final body began `<!DOCTYPE html>` and contained `<title>Swagger UI</title>`. **PASS** for the final Swagger UI response; the intermediate redirect is retained here for audit accuracy.

### Step 8 — phase: Swagger — `GET http://localhost:5050/swagger/v1/swagger.json`
Expected: `200` JSON v1 document.  
Actual: `200 application/json;charset=utf-8`; parsed document had `openapi: 3.0.4`, title `Riva Meeting Room Booking API`, `info.version: v1`, and eight path keys (the ten operations include multiple methods on shared paths). **PASS**.

### Successful route walkthrough

### Step 9 — phase: functional — `POST http://localhost:5050/v1/bookings`
Body:

```json
{"roomId":"10000000-0000-0000-0000-000000000001","userId":"20000000-0000-0000-0000-000000000001","startUtc":"2027-02-01T10:00:00Z","endUtc":"2027-02-01T11:00:00Z"}
```

Expected: `201`, complete booking body, exact relative `Location`.  
Actual: `201 application/json`; `Location: /v1/bookings/59ac3478-2f7c-4b09-acca-6a83ed60d71b`; body contained booking ID `59ac3478-2f7c-4b09-acca-6a83ed60d71b`, Iron Man, Alice, requested start/end, status `Upcoming`, and one slot `8b408ddb-729d-497d-a4d5-32a80ccae33f` with the same window/status. **PASS**.

### Step 10 — phase: functional — `GET http://localhost:5050/v1/bookings/59ac3478-2f7c-4b09-acca-6a83ed60d71b` (dereferenced step 9 `Location`)
Expected: `200`, same ID.  
Actual: `200 application/json`; complete body matched step 9, including booking ID `59ac3478-2f7c-4b09-acca-6a83ed60d71b` and its slot. **PASS**.

### Step 11 — phase: functional — `GET http://localhost:5050/v1/bookings?date=2027-02-01&roomId=10000000-0000-0000-0000-000000000001`
Expected: `200`; created active booking.  
Actual: `200 application/json`; one-element array containing booking `59ac3478-2f7c-4b09-acca-6a83ed60d71b`, Iron Man/Alice and its active slot. **PASS**.

### Step 12 — phase: functional — `GET http://localhost:5050/v1/rooms/10000000-0000-0000-0000-000000000001/bookings?date=2027-02-01`
Expected: `200`; relevant active room booking.  
Actual: `200 application/json`; one-element array containing booking `59ac3478-2f7c-4b09-acca-6a83ed60d71b`. **PASS**.

### Step 13 — phase: functional — `GET http://localhost:5050/v1/users/20000000-0000-0000-0000-000000000001/bookings`
Expected: `200`; relevant active/upcoming user booking.  
Actual: `200 application/json`; one-element array containing booking `59ac3478-2f7c-4b09-acca-6a83ed60d71b`. **PASS**.

### Step 14 — phase: functional — `GET http://localhost:5050/v1/bookings/past`
Expected: `200` contracted JSON array; empty is valid on this fresh database.  
Actual: `200 application/json`; body exactly `[]`. This proves only the empty fresh-database behavior, not a nonempty historical record. **PASS**.

### Step 15 — phase: functional — `DELETE http://localhost:5050/v1/bookings/59ac3478-2f7c-4b09-acca-6a83ed60d71b`
Expected: `204`, empty body, all-or-nothing parent cancellation.  
Actual: `204`; downloaded body size 0 and no response content type. **PASS**.

### Step 16 — phase: functional setup — `POST http://localhost:5050/v1/bookings`
Body:

```json
{"roomId":"10000000-0000-0000-0000-000000000002","userId":"20000000-0000-0000-0000-000000000002","startUtc":"2027-02-02T23:00:00Z","endUtc":"2027-02-04T01:00:00Z"}
```

Expected: `201` multi-day booking with ordered UTC-day slots.  
Actual: `201 application/json`; booking `b86d5524-9ed8-4de4-bf95-7436c90c26a0`; `Location: /v1/bookings/b86d5524-9ed8-4de4-bf95-7436c90c26a0`; slots:
- `0ca858cf-7a35-432b-934b-33a619539260`: 2027-02-02 23:00Z–2027-02-03 00:00Z, Upcoming
- `f7c4c5e1-0e14-4bae-9cc7-47872bac447f`: 2027-02-03 00:00Z–2027-02-04 00:00Z, Upcoming
- `d17261e7-548d-4052-a47f-f72f991af8a0`: 2027-02-04 00:00Z–01:00Z, Upcoming

The unstarted middle slot `f7c4c5e1-0e14-4bae-9cc7-47872bac447f` was selected. **PASS**.

### Step 17 — phase: functional — `DELETE http://localhost:5050/v1/bookings/b86d5524-9ed8-4de4-bf95-7436c90c26a0/slots/f7c4c5e1-0e14-4bae-9cc7-47872bac447f`
Expected: `204`, empty body.  
Actual: `204`; downloaded body size 0 and no response content type. **PASS**.

### Step 18 — phase: functional follow-up — `GET http://localhost:5050/v1/bookings/b86d5524-9ed8-4de4-bf95-7436c90c26a0`
Expected: `200`; parent remains active with remaining slots and cancelled target visible on this persisted-by-ID read.  
Actual: `200 application/json`; all three original slots remained in this audit-inclusive GET-by-ID response: two were `Upcoming` and the target slot `f7c4c5e1-0e14-4bae-9cc7-47872bac447f` was `Cancelled`. Parent status remained `Upcoming` and the original parent span was preserved. **PASS**.

### Creation validation failures

The required `400` coverage sequence was: `+00:00` rejected; off-grid `:07` rejected; duration below 15 minutes rejected; duration greater than 14 days rejected; and a start in the past rejected. All five responses below declared `application/problem+json` and contained RFC 7807 fields. The common success comparator was not applied: each was required to fail with `400`.

### Step 19 — phase: validation — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-02-05T10:00:00+00:00","endUtc":"2027-02-05T11:00:00+00:00"}`  
Expected/actual: expected `400`; actual `400 application/problem+json; charset=utf-8`:

```json
{"type":"https://datatracker.ietf.org/doc/html/rfc9110#section-15.5.1","title":"Bad Request","status":400,"detail":"One or more request parameters are invalid.","instance":"/v1/bookings","errors":{"request":["The request field is required."],"$.startUtc":["Expected a UTC timestamp string ending in 'Z'."]}}
```

**PASS**.

### Step 20 — phase: validation — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-02-05T10:07:00Z","endUtc":"2027-02-05T11:07:00Z"}`  
Expected/actual: expected `400`; actual `400 application/problem+json`, with `title: Bad Request`, `status: 400`, `instance: /v1/bookings`, a `traceId`, and detail `startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.` **PASS**.

### Step 21 — phase: validation — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-02-05T10:00:00Z","endUtc":"2027-02-05T10:10:00Z"}`  
Expected/actual: expected `400`; actual `400 application/problem+json`, with type/title/status/instance/traceId and detail `A booking must be at least 15 minutes.` **PASS**.

### Step 22 — phase: validation — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-02-05T10:00:00Z","endUtc":"2027-02-19T10:15:00Z"}`  
Expected/actual: expected `400`; actual `400 application/problem+json`, with type/title/status/instance/traceId and detail `A booking cannot exceed 14 days. Create a separate booking for the remaining time.` **PASS**.

### Step 23 — phase: validation — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2026-12-17T10:00:00Z","endUtc":"2026-12-17T11:00:00Z"}`  
Expected/actual: expected `400`; actual `400 application/problem+json`, with type/title/status/instance/traceId and detail `startUtc must be strictly later than the current UTC time.` **PASS**.

### Unknown entity failures

Unknown entity coverage comprised an unknown room (`404`), an unknown user (`404`), and an unknown booking (`404`), each with RFC 7807 ProblemDetails.

### Step 24 — phase: unknown room — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-00000000ffff","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-02-06T10:00:00Z","endUtc":"2027-02-06T11:00:00Z"}`  
Expected/actual: expected `404`; actual `404 application/problem+json`:

```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.5","title":"Not Found","status":404,"detail":"Room '10000000-0000-0000-0000-00000000ffff' was not found.","instance":"/v1/bookings","traceId":"00-d5f00da82400baa03a16046c95f79ad8-2bd248e3ca199a76-00"}
```

**PASS**.

### Step 25 — phase: unknown user — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-00000000ffff","startUtc":"2027-02-06T12:00:00Z","endUtc":"2027-02-06T13:00:00Z"}`  
Expected/actual: expected `404`; actual `404 application/problem+json`, with the same RFC 7807 field set and detail `Active user '20000000-0000-0000-0000-00000000ffff' was not found.` **PASS**.

### Step 26 — phase: unknown booking — `GET http://localhost:5050/v1/bookings/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`
Expected/actual: expected `404`; actual `404 application/problem+json`, with `title: Not Found`, `status: 404`, matching `instance`, traceId, and detail `Booking 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' was not found.` **PASS**.

### Occupied-window conflict and privacy

### Step 27 — phase: conflict setup — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000004","userId":"20000000-0000-0000-0000-000000000004","startUtc":"2027-02-07T10:00:00Z","endUtc":"2027-02-07T11:00:00Z"}`  
Expected: `201` committed occupied window.  
Actual: `201 application/json`; booking `1dab85cb-3c19-437a-b5bb-21db6f0b2ca1`; `Location: /v1/bookings/1dab85cb-3c19-437a-b5bb-21db6f0b2ca1`; Wonder Woman, David, requested window, one Upcoming slot. **PASS**.

### Step 28 — phase: conflict/privacy — `POST http://localhost:5050/v1/bookings`
Body: `{"roomId":"10000000-0000-0000-0000-000000000004","userId":"20000000-0000-0000-0000-000000000005","startUtc":"2027-02-07T10:30:00Z","endUtc":"2027-02-07T11:30:00Z"}`  
Expected: `409 application/problem+json`, meaningful detail, nonempty timestamp-only `conflicts`, no David identity.  
Actual raw body (with its traceId retained):

```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"The requested booking overlaps one or more occupied time windows.","instance":"/v1/bookings","conflicts":[{"startUtc":"2027-02-07T10:00:00Z","endUtc":"2027-02-07T11:00:00Z"}],"traceId":"00-4405f8485cf1f8d42c9824aa5fa3c3bd-182ae7f1600dd989-00"}
```

The content type was `application/problem+json`. Raw-body scans found none of `bookedByUserId`, `bookedByUserName`, David's GUID `20000000-0000-0000-0000-000000000004`, or `David`. **PASS**.

## Phase D — Live HTTP Concurrency Verification

The scenarios below used the same API process and Compose database, unique March 2027 windows, and no xUnit/in-memory host. Each race prepared independent requests first, then released all workers through a Python `threading.Barrier` whose party count equalled the exact request count. There were no sleeps, sequential batches, retries, reduced counts, or transport-fault omissions. Complete response bodies were retained during execution and programmatically checked.

### Step 29 — phase: concurrency — overlapping single-day POST burst

- **Method/URL:** 20 × `POST http://localhost:5050/v1/bookings`, all with `Content-Type: application/json`.
- **Exact request template:** `{"roomId":"10000000-0000-0000-0000-000000000001","userId":<participant>,"startUtc":"2027-03-01T10:00:00Z","endUtc":"2027-03-01T11:00:00Z"}`.
- **Varying input:** `<participant>` cycled through seeded IDs ending `0001`–`0015`, then `0001`–`0005`, for 20 requests. Every window pairwise overlapped.
- **Launch:** 20 independent HTTP connections/threads blocked on one 20-party barrier and were released together.
- **Expected:** exactly `1 × 201`, `19 × 409`, zero other statuses, zero 500, zero transport faults; every 409 privacy-safe with nonempty conflicts.
- **Actual complete histogram:** `{201: 1, 409: 19}`; `500: 0`; other statuses: 0; transport faults: 0.
- **Winner:** booking `0a1276bd-39c1-4898-aaa2-a8d7035e3e30`, Carol, requested 10:00–11:00Z window, one Upcoming slot.
- **Representative actual 409:**

```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"The requested booking overlaps one or more occupied time windows.","instance":"/v1/bookings","conflicts":[{"startUtc":"2027-03-01T10:00:00Z","endUtc":"2027-03-01T11:00:00Z"}],"traceId":"00-7a4d3f059a21460c70296dbe913e7473-83bcf9a1d6629c38-00"}
```

All 19 conflicts—not only the representative—declared `application/problem+json`, had complete Conflict ProblemDetails and nonempty conflicts, and passed raw-body scans against `bookedByUserId`, `bookedByUserName`, and every participant's actual GUID/name. **PASS**.

### Step 30 — phase: concurrency — different rooms, identical window

Two independent requests were released together on a two-party barrier:

```json
{"roomId":"10000000-0000-0000-0000-000000000002","userId":"20000000-0000-0000-0000-000000000002","startUtc":"2027-03-02T10:00:00Z","endUtc":"2027-03-02T11:00:00Z"}
{"roomId":"10000000-0000-0000-0000-000000000003","userId":"20000000-0000-0000-0000-000000000003","startUtc":"2027-03-02T10:00:00Z","endUtc":"2027-03-02T11:00:00Z"}
```

Both were `POST http://localhost:5050/v1/bookings` with JSON content type. Expected `2 × 201`, no 409/500/faults. Actual complete histogram: `{201: 2}`; `409: 0`, `500: 0`, other statuses 0, transport faults 0. Created IDs were `17522680-cbe1-4004-9861-b6cef5dceb6b` (Batman) and `741a008a-bb28-42b7-85b1-519f10242525` (Superman). **PASS**.

### Step 31 — phase: concurrency — adjacent same-room windows

Two independent JSON `POST http://localhost:5050/v1/bookings` requests were released together on a two-party barrier:

```json
{"roomId":"10000000-0000-0000-0000-000000000004","userId":"20000000-0000-0000-0000-000000000004","startUtc":"2027-03-03T10:00:00Z","endUtc":"2027-03-03T11:00:00Z"}
{"roomId":"10000000-0000-0000-0000-000000000004","userId":"20000000-0000-0000-0000-000000000005","startUtc":"2027-03-03T11:00:00Z","endUtc":"2027-03-03T12:00:00Z"}
```

Expected `2 × 201`, no 409/500/faults. Actual complete histogram: `{201: 2}`; `409: 0`, `500: 0`, other statuses 0, transport faults 0. Created IDs were `22121818-15be-450a-b957-c8f62ad61546` and `3fbd388f-f88a-4674-9104-719ea749e604`, with the respective contiguous windows. **PASS**.

### Step 32 — phase: concurrency setup — duplicate-parent-DELETE setup

`POST http://localhost:5050/v1/bookings` with JSON content type and body:

```json
{"roomId":"10000000-0000-0000-0000-000000000005","userId":"20000000-0000-0000-0000-000000000006","startUtc":"2027-03-04T10:00:00Z","endUtc":"2027-03-04T11:00:00Z"}
```

Expected: `201` upcoming booking. Actual: `201 application/json`; booking `5f92f690-291c-40d2-ba48-50aa4c364b58`; `Location: /v1/bookings/5f92f690-291c-40d2-ba48-50aa4c364b58`; Spider-Man, Frank, one Upcoming slot. **PASS**.

### Step 33 — phase: concurrency — duplicate parent DELETE

Two identical, independent `DELETE http://localhost:5050/v1/bookings/5f92f690-291c-40d2-ba48-50aa4c364b58` requests were released together on a two-party barrier. Expected exactly `1 × 204`, `1 × 409`, zero 500/faults; empty 204 body and privacy-safe ProblemDetails 409.

Actual complete histogram: `{204: 1, 409: 1}`; `500: 0`, other statuses 0, transport faults 0. The 204 body length was 0. Actual 409 body:

```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.10","title":"Conflict","status":409,"detail":"Booking '5f92f690-291c-40d2-ba48-50aa4c364b58' has already been cancelled.","instance":"/v1/bookings/5f92f690-291c-40d2-ba48-50aa4c364b58","conflicts":[],"traceId":"00-f7a4664f9d74695c2ec8b159ed6a8aa6-1a61af681b41c1e1-00"}
```

It declared `application/problem+json` and contained neither Frank's name/GUID nor `bookedByUserId`/`bookedByUserName`. Empty `conflicts` is acceptable for this cancellation conflict. **PASS**.

## Phase E — Documentation and Workspace Validation

### Command log E1 — every README command

The README's literal commands were executed from the repository root. `dotnet run --project riva_BookingService` was executed for both Phase A startups, and `docker compose down -v && docker compose up -d --wait` was the Phase A reset. The remaining/idempotent executions produced:

```text
$ docker compose up -d
Container riva_takehome-postgres-1 Running

$ docker compose up -d --wait
Container riva_takehome-postgres-1 Running / Healthy

$ dotnet build
Build succeeded. 0 Warning(s), 0 Error(s)

$ dotnet test
Passed! - Failed: 0, Passed: 225, Skipped: 0, Total: 225
```

Thus all commands shown in the README were executed, not merely inspected.

### Command log E2 — relative Markdown links and final diff

A local Python Markdown-link extraction checked every relative target in [README.md](../README.md) and this document. All targets resolved, including this evidence file, [Glossary](GLOSSARY.md), [Exploratory Chat](Exploratory-Chat.md), [Grilling Session](Grilling-Session.md), [Improvements Roadmap](improvements/Improvements-Roadmap.md), and ADRs [0001](adr/0001-split-bookings-into-per-day-slots.md), [0002](adr/0002-postgres-gist-exclusion-constraint-for-concurrency.md), [0003](adr/0003-seeded-users-without-authentication.md), and [0004](adr/0004-explicit-sql-and-idempotent-startup-initializer.md).

The README was reviewed against controllers, initializer, Compose/appsettings, launch settings, ADRs, and the observed bodies above. The final `git diff --check` passed. Final status/diff validation is recorded in the summary below; no temporary harness, response dump, test, or script was added to the repository.

## Final Totals and Coverage

| Measure | Observed result |
|---|---|
| Live steps executed / passed / failed | **33 executed / 33 passed / 0 failed** |
| Routes covered (`/v1`, successful) | **10/10** |
| Concurrency scenarios covered | **4/4** with exact required histograms and zero transport faults |
| Success matrix | `200` reads, `201 + relative Location`, parent `204` with empty body, slot `204` with empty body: all covered |
| Validation matrix | Five required creation `400` cases covered with ProblemDetails content types/fields |
| Not-found matrix | Unknown room, user, and booking `404` cases covered with ProblemDetails content types/fields |
| Conflict/privacy matrix | Creation `409` with nonempty timestamp windows; cancellation `409`; all inspected conflict bodies free of contracted identity fields and actual participant names/GUIDs |
| Swagger coverage | `/swagger` redirect chain ending in `200` HTML; `/swagger/v1/swagger.json` direct `200` JSON |
| Unexpected HTTP `500` count | **0** across all live ordinary and race responses |
| Automated-test skips | **0 skipped** in the full 225-test run and all three concurrency runs |
| Cold start / API-only restart | Both literal startups succeeded on port 5050; both complete smoke sets returned identical seed counts |
| Build / automated tests | Build 0 warnings/0 errors; full suite 225/225; three no-build concurrency runs each 13/13 |
| Unresolved verification failures | **0** |
| Authorized final diff | `riva_BookingService/Properties/launchSettings.json`, `README.md`, and this new `docs/E2E-Verification.md` only |
