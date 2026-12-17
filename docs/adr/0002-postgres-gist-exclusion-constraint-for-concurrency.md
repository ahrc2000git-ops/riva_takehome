# Enforce Non-Overlapping Occupancy via PostgreSQL GiST Exclusion Constraint

We enforce the non-overlapping room booking invariant at the database level using a PostgreSQL partial GiST exclusion constraint (`EXCLUDE USING gist (room_id WITH =, tstzrange(slot_start_utc, slot_end_utc, '[)') WITH &&) WHERE (cancelled_at_utc IS NULL)`) on `booking_slots` only, mapping SQLSTATE `23P01` to `409 Conflict`. This guarantees mutual exclusion under simultaneous requests across both single-instance and multi-pod deployments without serializing unrelated rooms, while half-open `[)` ranges natively allow adjacent bookings and the `WHERE (cancelled_at_utc IS NULL)` predicate allows unlimited cancel-and-rebook cycles.

## Considered Options

- **Application-level `SemaphoreSlim(1, 1)` on a singleton repository**: Only works inside a single process, breaks across multiple pods, and blocks unrelated rooms behind one global lock.
- **Request queue / cache serialization**: Adds distributed coordination, durability, and synchronous-HTTP latency complexity while still needing a database invariant as a backstop.
- **Check-then-insert in SQL or C# under Read Committed**: Vulnerable to phantom-read race conditions when two overlapping requests arrive concurrently.
- **Duplicate GiST exclusion constraint on parent `bookings`**: Rejected because `booking_slots` is the single source of truth for occupancy; duplicating the constraint onto `bookings` would double GiST write overhead and break single-day partial cancellation of multi-day bookings.

## Consequences

- Requires the PostgreSQL `btree_gist` extension (enabled idempotently at startup).
- To eliminate PostgreSQL `40P01` deadlocks across concurrent multi-day GiST insertions on the same room without serializing unrelated rooms, `CreateBookingAsync` acquires a room-scoped `SELECT room_id FROM rooms WHERE room_id = @RoomId FOR UPDATE` lock inside the creation transaction before inserting slots in ascending `slot_start_utc` order, while the partial GiST exclusion constraint remains the authoritative occupancy invariant.
- On `23P01`, the transaction rolls back cleanly and the repository reuses the already-open post-rollback connection (preventing nested connection-pool exhaustion under burst load) to return all overlapping active slot windows in the `409 Conflict` response without exposing booker identity.
