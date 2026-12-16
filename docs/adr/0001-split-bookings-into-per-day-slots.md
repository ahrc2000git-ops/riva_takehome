# Split Bookings into Per-Day BookingSlots

We model every reservation as a parent `bookings` row owning one or more child `booking_slots` rows—one per UTC calendar day—inserted atomically in a single transaction, rather than storing a single continuous multi-day row. This reconciles the written single-calendar-day occupancy rule with the kickoff-call requirement to support multi-day reservations (up to 14 days), keeps day-view queries simple, and enables single-day cancellation of unstarted days within an active multi-day booking.

## Considered Options

- **Single continuous `bookings` row**: Simpler schema, but cannot support cancelling an individual day out of a multi-day booking without splitting rows after the fact.
- **Parent `bookings` + per-day `booking_slots` (Chosen)**: Preserves a strict 1-UTC-day invariant per slot and makes single-day cancellation native.

## Consequences

- Cancelling an individual unstarted `BookingSlot` frees that day immediately while leaving the parent `Booking` active as long as at least one slot remains active.
- Cancelling the last remaining active `BookingSlot` must atomically soft-cancel the parent `Booking` in the same transaction so no parent row is left orphaned with zero active slots.
- Multi-day inserts must insert all slots inside one database transaction so a conflict on any single day rolls back the entire booking cleanly.
