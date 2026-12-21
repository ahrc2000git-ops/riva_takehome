# SQL Test Catalog

The standalone PostgreSQL tests live in `riva_test/BookingServiceTest/SqlTests`. Each script runs inside a transaction and rolls back its fixtures. They are executed automatically against real PostgreSQL by `SqlScriptTests.Every_expected_standalone_SQL_script_passes_against_real_PostgreSQL` in `riva_test/BookingServiceTest/SqlScriptTests.cs`.

## GiST overlap rejection

Source: `01_gist_overlap_shapes.sql`

Every case expects PostgreSQL SQLSTATE `23P01` (`exclusion_violation`) from the active-slot exclusion constraint.

- **Exact match**: Rejects a second slot with the identical room and time window.
- **Partial start overlap**: Rejects a slot beginning before the existing slot and ending inside it.
- **Partial end overlap**: Rejects a slot beginning inside the existing slot and ending after it.
- **Contained inside**: Rejects a slot completely contained within the existing window.
- **Wrapping around**: Rejects a slot that completely encloses the existing window.
- **One-minute overlap**: Rejects even a one-minute intersection, proving enforcement does not depend on API duration validation.

## Allowed non-overlapping occupancy

Source: `02_allowed_non_overlapping_slots.sql`

- **Same-room adjacent windows**: Confirms `[10:00, 11:00)` and `[11:00, 12:00)` can both remain active.
- **Different-room identical window**: Confirms the same time window can be occupied independently in another room.
- **Persisted active-row counts**: Verifies all three allowed inserts remain present and active.

## Check constraints

Source: `03_check_constraints.sql`

Every invalid case expects SQLSTATE `23514` (`check_violation`).

- **Zero-length parent booking**: Rejects equal parent start and end timestamps.
- **Reversed parent booking**: Rejects a parent end earlier than its start.
- **Zero-length booking slot**: Rejects equal slot start and end timestamps.
- **Reversed booking slot**: Rejects a slot end earlier than its start.

## Foreign-key enforcement

Source: `04_foreign_keys.sql`

Both cases expect SQLSTATE `23503` (`foreign_key_violation`).

- **Unknown room reference**: Rejects a parent booking whose room ID does not exist.
- **Unknown user reference**: Rejects a parent booking whose user ID does not exist.

## Cancellation and rebooking

Source: `05_cancel_rebook.sql`

- **First cancel/rebook cycle**: Soft-cancels the first parent and slot, then inserts the identical room and window as a new active generation.
- **Second cancel/rebook cycle**: Repeats the process to prove cancelled history does not block later occupancy.
- **Historical slot retention**: Verifies all three slot generations remain persisted.
- **Cancelled and active slot counts**: Verifies exactly two cancelled generations and one active generation.
- **Final active generation**: Confirms the third inserted slot is the sole active slot.
- **Parent audit retention**: Confirms both replaced parent bookings remain soft-cancelled.

## Parent and slot consistency

Source: `06_booking_slot_parent_consistency.sql`

- **Inclusive parent boundaries**: Accepts valid slots beginning at the parent start and ending at the parent end.
- **Different child room**: Rejects a slot whose valid room ID differs from its parent booking's room.
- **Mismatched UTC date**: Rejects a `slot_date_utc` that differs from the UTC date of `slot_start_utc`.
- **Start before parent range**: Rejects a child beginning before the parent's original start.
- **End after parent range**: Rejects a child ending after the parent's original end.
- **Child room update bypass**: Rejects an update that changes a child to a different parent room.
- **Cancellation-only updates**: Confirms soft-cancelling children and their parent does not alter the original room or time range.
