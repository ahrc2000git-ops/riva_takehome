# Performance improvements

What was measured, what was changed, and what it gained. Two changes were made, each measured with the standalone
harness in [`riva_perf/`](../riva_perf/README.md). The full reports, including every query plan, are:

- foreign-key indexes:
  [`perf-report-20261221-042107.md`](../riva_perf/results/perf-report-20261221-042107.md)
- single-statement `POST`, run after that change:
  [`perf-report-20261221-050909.md`](../riva_perf/results/perf-report-20261221-050909.md)

## Summary

- **Problem:** the schema had no indexes on its foreign keys. PostgreSQL does not create them automatically, so every
  user/room-scoped list, every `GET /v1/bookings/{id}`, and the reload after every successful `POST` scanned the whole
  `bookings` or `booking_slots` table.
- **Change:** three foreign-key indexes in the startup schema, plus a test that fails if any foreign key is ever left
  without one.
- **Result** at 100,000 bookings:
  - user bookings **6.6×** and past bookings **6.8×** more throughput
  - GET-by-ID **3.8×**, successful bookings **1.8×**, room schedule **1.9×**
  - p95 latency down **1.7–6.7×** on those endpoints
  - zero errors across about 223,000 measured requests
- **Still open:**
  - The unfiltered `GET /v1/bookings` that both clients call on load returns 3.2 MB in ~0.6 s. No index fixes that;
    it needs a date-range contract.
  - Two further slot indexes would speed up the `?date=` and room views; they are measured below but not adopted yet.
  - "Further improvements" at the end lists what else could be done across the database, API, client contract and
    infrastructure, ranked by value.
- **Second change:** `POST` now runs one SQL statement instead of 7 + N database round trips. On the same schema,
  successful bookings rose from 402 to **1,236 req/s (3.1×)** and conflicting ones from 156 to **685 req/s (4.4×)**.
  See "Second change: single-statement `POST`" below.

## How it was measured

The harness is a console app outside the service, client, and test projects, and outside `RivaBooking.sln`, so it
never runs with `dotnet test` and never touches the Compose database. One run:

1. **Isolated stack.** Starts a throwaway PostgreSQL 16 container and the real API (Release build, Kestrel,
   Production environment, log level Error). The API creates its own schema, so the measured schema is the shipped one.
2. **Realistic volume.** Bulk-loads 100,001 bookings and slots: about two years of history across 256 rooms and
   1,015 users, with 6,271 upcoming slots and 5,000 cancelled bookings (57 MB).
3. **Three phases on identical data.** Bookings created by each phase's write test are deleted before the next phase.
   1. **Original schema.** The three FK indexes are dropped, after the harness checks the API created them.
   2. **Current schema.** The FK indexes are recreated, exactly as `DatabaseInitializer` creates them.
   3. **Current schema plus two candidate slot indexes**, to decide whether they are worth adding.
4. **Two measurements per phase.**
   - **SQL:** `EXPLAIN (ANALYZE, BUFFERS)` on each read query the API issues, median of 5 warm runs.
   - **HTTP:** 16 concurrent clients per endpoint, 3 s warm-up then 15 s measured, covering every endpoint
     riva_client uses plus `POST` to a free window (201) and an occupied one (409).

The load generator and the API share one machine, so absolute numbers are a lower bound. The ratios between phases
are what matter.

## The change

`riva_BookingService/Repositories/DatabaseInitializer.cs` now creates:

```sql
CREATE INDEX IF NOT EXISTS ix_booking_slots_booking_id
    ON booking_slots (booking_id);

CREATE INDEX IF NOT EXISTS ix_bookings_room_id_start
    ON bookings (room_id, booking_start_utc);

CREATE INDEX IF NOT EXISTS ix_bookings_booked_by_user_id_start
    ON bookings (booked_by_user_id, booking_start_utc);
```

| Foreign key | Index | What it serves |
|---|---|---|
| `booking_slots.booking_id` | `ix_booking_slots_booking_id` | The slot join in every list query, `GET /v1/bookings/{id}`, the reload after `POST` |
| `bookings.room_id` | `ix_bookings_room_id_start` | `/v1/rooms/{id}/bookings` and `?roomId=` filters, ordered by parent start like the API's `ORDER BY` |
| `bookings.booked_by_user_id` | `ix_bookings_booked_by_user_id_start` | `/v1/users/{id}/bookings` and `/past?userId=`, ordered by parent start |
| `booking_slots.room_id` | none added | Already the leading column of the GiST exclusion constraint |

Design choices:

- **Composite with `booking_start_utc`.** The room and user views return rows sorted by the original parent start, so
  the index delivers them already ordered.
- **Not partial.** These indexes deliberately have no `WHERE cancelled_at_utc IS NULL`, so they also support the
  foreign-key checks, which must see every row.
- **Safe to deploy.** `IF NOT EXISTS` keeps startup idempotent (ADR 0004). An existing database, including the Compose
  one, gets the indexes the next time the API starts, with no reset.

Guard rail: `DatabaseInitializerTests.InitializeAsync_creates_a_supporting_index_for_every_foreign_key` reads the
foreign keys from `pg_constraint` and fails if any lacks an index whose leading column is the FK column. It was
checked red first: with the three statements removed it reported exactly `booking_slots.booking_id`,
`bookings.booked_by_user_id` and `bookings.room_id`, and correctly treated `booking_slots.room_id` as covered by GiST.
The full suite passes (232 tests).

## Results

### HTTP throughput (requests per second, 16 concurrent clients)

| Endpoint | 1. Original | 2. FK indexes | Gain | 3. + slot indexes |
|---|---:|---:|---:|---:|
| `GET /v1/users/{id}/bookings` | 131 | **860** | **6.6×** | 965 |
| `GET /v1/bookings/past?userId=` | 103 | **701** | **6.8×** | 687 |
| `GET /v1/bookings/{id}` | 343 | **1,295** | **3.8×** | 1,334 |
| `GET /v1/rooms/{id}/bookings` | 128 | **241** | **1.9×** | 658 |
| `POST /v1/bookings` → 201 | 220 | **402** | **1.8×** | 391 |
| `GET /v1/rooms?page=1&pageSize=50` | 1,325 | 1,626 | 1.2× | 1,558 |
| `GET /v1/bookings?date=` | 257 | 249 | — | 788 |
| `GET /v1/bookings` (all active, client load) | 23 | 29 | 1.3× | 31 |
| `POST /v1/bookings` → 409 (one room) | 173 | 156 | — | 177 |

### HTTP p95 latency (ms)

| Endpoint | 1. Original | 2. FK indexes | 3. + slot indexes |
|---|---:|---:|---:|
| `GET /v1/users/{id}/bookings` | 193 | **34** | 27 |
| `GET /v1/bookings/past?userId=` | 261 | **39** | 40 |
| `GET /v1/bookings/{id}` | 76 | **22** | 21 |
| `GET /v1/rooms/{id}/bookings` | 209 | **108** | 40 |
| `POST /v1/bookings` → 201 | 101 | **58** | 60 |
| `GET /v1/bookings?date=` | 104 | 108 | 37 |
| `GET /v1/bookings` (all active, client load) | 1,086 | 746 | 682 |

### SQL execution time (ms, median of 5)

| Query | Rows | 1. Original | 2. FK indexes | 3. + slot indexes |
|---|---:|---:|---:|---:|
| User active bookings | 7 | 15.93 | **0.66** | 0.94 |
| User past bookings | 96 | 18.22 | **0.53** | 1.18 |
| Slots of one booking (GET by ID, post-create reload) | 1 | 5.09 | **0.02** | 0.04 |
| Room schedule | 31 | 13.62 | **6.15** | 3.68 |
| Active schedule for one date | 123 | 5.50 | 12.42 | 1.53 |
| All active bookings | 6,271 | 48.37 | 60.23 | 28.46 |
| Conflict lookup after 409 | 1 | 0.08 | 0.09 | 0.10 |

Single-digit SQL timings vary between runs by a millisecond or two, which explains the small regressions in some
rows. The HTTP tables, measured over 15 s each, are the more reliable signal. There were no unexpected responses in
any phase: no 500s, timeouts, connection-pool exhaustion, `53300` connection-limit errors or `40P01` deadlocks.

### Why some endpoints got faster and others did not

- **User and past bookings, GET-by-ID: 4–7× faster.** These filter on a foreign key, so they went from sequential
  scans to index scans. The by-booking slot lookup dropped from 5 ms to 0.02 ms.
- **Successful `POST`: 1.8× faster.** After inserting, the API reloads the booking with its slots, and that lookup is
  now indexed.
- **Room schedule: 1.9× faster, with more to gain.** The room index finds the room's ~500 bookings, but the query must
  still discard the elapsed ones. The candidate `slot_end_utc` index takes it to 5.1× (phase 3).
- **`?date=`: unchanged.** It filters on `slot_date_utc`, which is not a foreign key. The candidate date index gives
  3.1× (phase 3).
- **409 path: flat.** Every request targets one room. The room-level `FOR UPDATE` lock added in RIVA-7 to stop
  multi-day insert deadlocks admits one creation per room at a time, so the time each request holds that lock sets
  the ceiling (~150–180 per second here). Indexes did not shorten it; the second change below did.
- **Unfiltered `GET /v1/bookings`: barely faster (23 → 29 req/s).** The cost is the 3.2 MB response, not finding
  the rows; see item 1 under "Further improvements" below.

## Second change: single-statement `POST`

`BookingRepository.CreateBookingAsync` used to make 7 + N database round trips for a successful booking. It now runs
one statement; item 4 under "Further improvements" describes how it works. The table compares phase 2 (FK indexes)
of the two reports, so the schema and data are the same and only the `POST` code differs:

| Endpoint | Before: rps | After: rps | Gain | Before: p95 ms | After: p95 ms |
|---|---:|---:|---:|---:|---:|
| `POST /v1/bookings` → 201 | 402 | **1,236** | **3.1×** | 58 | **25** |
| `POST /v1/bookings` → 409 (one room) | 156 | **685** | **4.4×** | 129 | **38** |

- **201:** one round trip instead of eight for a single-day booking, and no reload. Against the original baseline
  (no FK indexes, old code: 220 req/s), successful bookings are now **5.6×** faster.
- **409:** two round trips instead of about seven. The room lock is now held for one statement instead of
  several round trips, so one busy room admits about 4× as many attempts per second.
- **FK indexes no longer matter for `POST`:** the 201 path used to benefit from them only through the reload, which is
  gone. In the new report the three phases are within noise of each other (1,406 / 1,236 / 1,363 req/s).
- **Reads unchanged:** the read endpoints match the first report within run-to-run noise. There were zero unexpected
  responses across all three phases.

## Further improvements

The foreign-key indexes and the single-statement `POST` (item 4) are the changes made so far. The other items below
are what could be done next to improve the performance of the architecture. Each one is marked:

- **Measured:** this run produced evidence for it.
- **Expected:** reasoned from the code or the observed bottleneck, but not yet measured. Measure it with the harness
  before adopting it.

Suggested order, highest value first:

| # | Improvement | Layer | Evidence | Expected effect | Effort |
|---:|---|---|---|---|---|
| 1 | Bound the clients' initial load (date-range contract) | API contract + client | Measured | Largest: removes the 3.2 MB, ~0.6 s request | Medium |
| 2 | Two partial slot indexes | Database | Measured | `?date=` 3.1×, room schedule 2.7× | Small |
| 3 | Response compression | API | Expected | Several times smaller large JSON responses | Small |
| 4 | One round trip on `POST` (done; was 7 + N) | API + database | Done, measured | 201 3.1×, 409 4.4× | Done |
| 5 | Keyset pagination for history | API contract | Expected | Keeps `/past` cost constant as history grows | Medium |
| 6 | Connection-pool headroom | Configuration | Expected | Prevents connection exhaustion with more instances | Small |
| 7 | Cache reference data and conditional GETs | API | Expected | Removes repeat reads of rooms/users and unchanged lists | Medium |
| 8 | Cheaper logging and serialization | API | Expected | More throughput per instance | Small |
| 9 | Finer-grained creation lock | Database | Expected | Higher write throughput on one busy room | Medium |
| 10 | Scale out: more API instances, pooler, read replica | Infrastructure | Expected | Capacity beyond one instance | Large |
| 11 | Partition or archive old history | Database | Expected | Keeps tables and indexes small over years | Large |
| 12 | Push changes to clients instead of refetching | Architecture | Expected | Removes refetch-after-mutation traffic | Large |

### 1. Bound the clients' initial load (measured)

Both Angular apps call `GET /v1/bookings` with no filter, to draw the timeline and check off-day conflicts. At this
volume that is 6,271 bookings and 3.2 MB of JSON per request, taking ~540–680 ms and topping out at about 30 requests
per second. No index helps, because the cost is the size of the result, not finding it.

Give the list endpoints a `from`/`to` UTC range and have each client request only the window it displays (for
example the visible day or week). Conflict checks for a proposed booking do not need the whole table either: the
API's 409 response already returns the occupied windows. This is the single biggest improvement available.

### 2. Two partial slot indexes (measured)

Phase 3 shows `?date=` at 3.1× and the room schedule at 2.7× on top of the FK indexes. Other endpoints stay within
run-to-run noise (for example past bookings 701 → 687 req/s).

```sql
CREATE INDEX IF NOT EXISTS ix_booking_slots_active_end
    ON booking_slots (slot_end_utc) WHERE cancelled_at_utc IS NULL;
CREATE INDEX IF NOT EXISTS ix_booking_slots_active_date
    ON booking_slots (slot_date_utc) WHERE cancelled_at_utc IS NULL;
```

They are partial because every list query already excludes cancelled slots, so cancelled history does not bloat them.
The cost is slightly slower writes, since each insert or cancellation now maintains two more indexes. The phase 3
`POST` numbers (402 → 391 req/s) suggest that cost is small.

### 3. Response compression (expected)

The API does not compress responses. Booking JSON is highly repetitive (the same property names, room names and
timestamp formats on every row), so Brotli or gzip typically shrinks it several times. That matters most for the large
list responses and for clients on slower networks. ASP.NET Core supports it with `AddResponseCompression` /
`UseResponseCompression`, or a reverse proxy can do it. The trade-off is a little CPU per response, so compress
above a size threshold. This complements item 1; it does not replace it.

### 4. One round trip on `POST` (done, measured)

**Now:** `BookingRepository.CreateBookingAsync` runs one SQL statement on one connection. Its data-modifying CTE
locks the room (`FOR UPDATE`), checks the user is active, inserts the parent, and inserts every daily slot through
`unnest` over arrays. It returns the room name, user name and inserted slot count. A single statement is atomic on
its own, so there is no `BEGIN`/`COMMIT`. The 201 response is built from the values just written, with no reload.

| Outcome | Round trips before | Round trips now |
|---|---:|---:|
| 201 created | 7 + N (8 for one day, 21 for two weeks) | 1 |
| 404 unknown room or inactive user | 1–2 | 1 |
| 409 overlap | about 7 for one day | 2 (the statement, then the occupied-window query) |

The 409 path still needs the second query because the statement's snapshot is taken before it waits for the room
lock. It cannot see a competing booking that committed during that wait; only the exclusion constraint can. The
lock is now held for that single statement instead of 3 + N round trips. All 232 tests pass, including the
concurrency races (the Race 9 multi-day deadlock case and the Race 13 20-request bursts), three runs in a row.
Measured gain: see "Second change: single-statement `POST`" above.

**Before**, a successful booking made **7 + N sequential database round trips**, where N is the number of daily
slots. It also checked out four pooled connections. In order:

1. room-exists check (own connection)
2. active-user check (own connection)
3. room lock, `SELECT ... FOR UPDATE` (the transaction's connection; `BEGIN` is sent with it, not separately)
4. parent insert
5. one `INSERT` per daily slot, issued in a loop: N round trips
6. `COMMIT`
7. parent reload (a fourth connection)
8. slot reload

The room lock was held from step 3 to step 6, so every slot insert lengthened it. A conflicting request (409) also
made about 7 for a single-day booking: the two checks, lock, parent insert, the failing slot insert, `ROLLBACK`, and
the conflict-window query. Folding all of this into one statement removed every step except the conflict-window
query. The lock window no longer grows with booking length, which should raise same-room write throughput (see item 9).

### 5. Keyset pagination for history (expected)

`GET /v1/bookings/past?userId=` returns the user's entire history with no limit, so it grows forever. Paginate it by
the order the API already uses, `(booking_start_utc, booking_id)`, with a "next cursor" rather than page numbers.
Keyset pagination stays fast at any depth, and the user index added here already supports that order.

### 6. Connection-pool headroom (expected)

The Npgsql default `Maximum Pool Size` and PostgreSQL's default `max_connections` are both 100. One API instance can
already use the whole server under load; two instances could exceed it and fail with `53300`. Set an explicit pool
size per instance (for example 30–50) so that instances × pool size stays below the server limit. Requests then
queue briefly for a connection instead of failing.

### 7. Cache reference data and use conditional GETs (expected)

- **Reference data.** Rooms and users change rarely but are read on every client load, and every `POST` checks both.
  An in-memory cache with a short expiry, or `IMemoryCache` invalidated on change, removes those reads.
- **Conditional GETs.** For list endpoints, an `ETag` derived from the latest change lets a client that refreshes
  without anything having changed get a cheap `304 Not Modified` instead of the full body.

The database constraint stays authoritative: caching only affects reads, never the overlap guarantee.

### 8. Cheaper logging and serialization (expected)

- **Logging.** Console logging is synchronous and slow enough that the harness had to turn it down to measure the
  API. Production should log asynchronously to a structured sink, keep request-path logging at `Warning` (as
  `GlobalExceptionHandler` already does), and sample high-volume events.
- **Serialization.** System.Text.Json source generation (`JsonSerializerContext`) removes reflection from
  serialization. It is a modest gain, most visible on large lists.

### 9. Finer-grained creation lock (expected)

Booking creation locks the whole room row (`FOR UPDATE`) to prevent multi-day insert deadlocks (RIVA-7), so
creations in one room run one at a time. With the single-statement `POST`, the 409 scenario reaches ~700 requests
per second on a single room, while writes across rooms reach ~1,200–1,400. If one resource ever becomes a hot spot,
lock per room **and** UTC day with ordered `pg_advisory_xact_lock` calls. Non-overlapping bookings on different days
of the same room could then proceed in parallel, while the GiST constraint stays the final guarantee. Not needed for
meeting-room demand today.

### 10. Scale out (expected)

The API is stateless and correctness lives in PostgreSQL (the GiST exclusion constraint and row locks), so more API
instances behind a load balancer need no coordination. Beyond that:

- **A connection pooler** (PgBouncer in transaction mode) lets many instances share a small number of database
  connections. Check Npgsql prepared-statement settings when using it.
- **A read replica** can serve the list and history reads, if slightly stale reads are acceptable for those views.
  Writes and the conflict check must stay on the primary.

### 11. Partition or archive old history (expected)

Bookings are never deleted, so `bookings` and `booking_slots` grow forever. At much larger volumes, either:

- partition `booking_slots` by time (for example monthly), so queries for upcoming bookings touch only recent
  partitions, or
- move old history to an archive table that only the `/past` endpoint reads.

Either way the active working set and its indexes stay small. This only pays off well beyond the 100,000 rows tested
here.

### 12. Push changes to clients instead of refetching (expected)

After every booking or cancellation the clients refetch their whole data set, and between refetches the screen can be
out of date (a booking that has ended stays on the timeline until the next refetch). Server-sent events or
WebSockets that publish "booking created / cancelled" for a room and day would let clients update in place. That
cuts refetch traffic and keeps screens current. This is the largest architectural change on the list and only worth
it once the clients are used concurrently by many people.

## Reproduce

```powershell
# Docker Desktop running, port 5199 free; about 10 minutes.
dotnet run --project riva_perf/RivaPerf
```

The harness checks that the API created the three FK indexes before dropping them for phase 1. If
`DatabaseInitializer` changes, the run fails until `PerfDatabase.ShippedForeignKeyIndexes` is updated to match.
