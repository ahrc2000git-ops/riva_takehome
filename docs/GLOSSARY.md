# Meeting Room Booking

Manages bookable meeting rooms, seeded users, and single- or multi-day room bookings while preventing overlapping occupancy.

## Core Concepts

**Room**:
A physical meeting space that can be booked by users for specific UTC time windows.
_Avoid_: Space, venue, conference room, hotel room

**User**:
A pre-seeded person identified by a single first name who can book rooms.
_Avoid_: Account, member, customer, guest

**Booking**:
A user's reservation of a single room across a continuous UTC time range of 15 minutes up to 14 days on 15-minute clock boundaries, composed of one or more daily BookingSlots.
_Avoid_: Reservation, meeting, appointment, schedule

**BookingSlot**:
A single UTC calendar-day occupancy slice (at least 15 minutes, aligned to 15-minute boundaries) belonging to a Booking; the unit on which non-overlapping room occupancy and single-day cancellation are enforced.
_Avoid_: Slot entry, day row, occurrence, block

## Lifecycle States

**Upcoming**:
A Booking or BookingSlot whose start time is strictly in the future and has not been cancelled; eligible for cancellation.
_Avoid_: Pending, scheduled, future

**In-Progress**:
A Booking or BookingSlot that has started, has not yet ended, and has not been cancelled; occupies the room but is no longer cancellable.
_Avoid_: Ongoing, running, current

**Past**:
A non-cancelled Booking or BookingSlot whose end time has elapsed; preserved as a read-only historical record.
_Avoid_: Completed, expired, older, archived

**Cancelled**:
A Booking or BookingSlot that was cancelled before its start time; no longer occupies the room and is retained only for audit history.
_Avoid_: Deleted, removed, voided
