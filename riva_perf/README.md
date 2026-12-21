# Riva performance harness

A standalone console app that measures the API and its SQL at realistic data volume. It is deliberately separate
from the service, the client, the test suite and `RivaBooking.sln`: `dotnet test` never runs it, and it never
touches the Compose database.

## What one run does

1. Starts a **throwaway PostgreSQL 16 container** (Testcontainers; needs Docker running).
2. Builds and starts the **real API** in Release, on Kestrel at `http://127.0.0.1:5199`, Production environment,
   pointed at that container. The API creates its schema and seeds rooms/users exactly as it normally does.
3. Bulk-loads **~100,000 single-day bookings** (200 rooms × 500 bookings, 1,000 users, about two years of history,
   ~9% upcoming, ~5% cancelled), plus 50 empty rooms for write tests and one occupied window for conflict tests.
4. Runs **three phases on identical data**. Bookings created by each phase's write test are deleted before the next.
   1. **Original schema:** the foreign-key indexes `DatabaseInitializer` creates are dropped, after checking they exist.
   2. **Current schema:** those FK indexes are recreated.
   3. **Current schema plus candidate indexes:** the two slot indexes not yet in the schema.

   Each phase measures:
   - `EXPLAIN (ANALYZE, BUFFERS)` on every read query shape the API issues (median of 5 warm runs).
   - HTTP load on every endpoint riva_client uses, plus `POST` for both a free window (201) and an occupied window (409).
5. Writes a Markdown report to `riva_perf/results/perf-report-<timestamp>.md` and removes the container.

The write-up of the results is [`docs/Performance-Improvements.md`](../docs/Performance-Improvements.md).

## Run it

```powershell
# From the repo root, with Docker Desktop running and port 5199 free.
dotnet run --project riva_perf/RivaPerf
```

Takes about 10 minutes with the defaults. If `DatabaseInitializer`'s foreign-key indexes change, the run stops with a
message until `PerfDatabase.ShippedForeignKeyIndexes` is updated to match. Options (all positive integers):

| Option | Default | Meaning |
|---|---:|---|
| `--duration` | 15 | Measured seconds per load scenario |
| `--warmup` | 3 | Discarded warm-up seconds per scenario |
| `--concurrency` | 16 | Concurrent closed-loop clients |
| `--rooms` | 200 | Rooms with generated history |
| `--bookings-per-room` | 500 | Bookings per history room |
| `--users` | 1000 | Generated users |
| `--port` | 5199 | Loopback port for the API |

Quick smoke run: `dotnet run --project riva_perf/RivaPerf -- --rooms 20 --bookings-per-room 50 --users 100 --duration 2 --warmup 1 --concurrency 4`

## Reading the numbers

- The load generator and the API share one machine, so absolute throughput is a lower bound. Compare the
  phase columns from the same run rather than numbers across machines.
- The API runs with log level `Error`: console logging is a throughput bottleneck that would otherwise dominate.
- Latencies include reading the whole response body, so large responses (the unfiltered `GET /v1/bookings`) show
  their real cost.
- "Unexpected" counts any response other than the scenario's expected status (200, 201 or 409), including
  timeouts and connection errors.
