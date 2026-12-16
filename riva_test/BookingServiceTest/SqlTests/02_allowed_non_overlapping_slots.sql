-- Half-open ranges permit adjacency, and occupancy is scoped to one room.
BEGIN;

INSERT INTO bookings (
    booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc
) VALUES
    ('91000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001',
     '20000000-0000-0000-0000-000000000001', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-15T08:00:00Z'),
    ('91000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000001',
     '20000000-0000-0000-0000-000000000002', '2030-01-15T11:00:00Z', '2030-01-15T12:00:00Z', '2030-01-15T08:00:00Z'),
    ('91000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000002',
     '20000000-0000-0000-0000-000000000003', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-15T08:00:00Z');

-- Same room: [10:00, 11:00) and [11:00, 12:00) must both insert.
INSERT INTO booking_slots (
    booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
) VALUES (
    '92000000-0000-0000-0000-000000000011',
    '91000000-0000-0000-0000-000000000011',
    '10000000-0000-0000-0000-000000000001',
    '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
), (
    '92000000-0000-0000-0000-000000000012',
    '91000000-0000-0000-0000-000000000012',
    '10000000-0000-0000-0000-000000000001',
    '2030-01-15', '2030-01-15T11:00:00Z', '2030-01-15T12:00:00Z'
);

-- Different room: the identical 10:00-11:00Z window must also insert.
INSERT INTO booking_slots (
    booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
) VALUES (
    '92000000-0000-0000-0000-000000000013',
    '91000000-0000-0000-0000-000000000013',
    '10000000-0000-0000-0000-000000000002',
    '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
);

DO $verify$
DECLARE
    actual_count integer;
BEGIN
    SELECT count(*) INTO actual_count
    FROM booking_slots
    WHERE booking_slot_id IN (
        '92000000-0000-0000-0000-000000000011',
        '92000000-0000-0000-0000-000000000012'
    )
      AND room_id = '10000000-0000-0000-0000-000000000001'
      AND cancelled_at_utc IS NULL;

    IF actual_count <> 2 THEN
        RAISE EXCEPTION 'Expected two active adjacent slots in room 1, found %', actual_count;
    END IF;

    SELECT count(*) INTO actual_count
    FROM booking_slots
    WHERE booking_slot_id = '92000000-0000-0000-0000-000000000013'
      AND room_id = '10000000-0000-0000-0000-000000000002'
      AND slot_start_utc = '2030-01-15T10:00:00Z'
      AND slot_end_utc = '2030-01-15T11:00:00Z'
      AND cancelled_at_utc IS NULL;

    IF actual_count <> 1 THEN
        RAISE EXCEPTION 'Expected the identical window in room 2 to be active, found % rows', actual_count;
    END IF;

    SELECT count(*) INTO actual_count
    FROM booking_slots
    WHERE booking_slot_id IN (
        '92000000-0000-0000-0000-000000000011',
        '92000000-0000-0000-0000-000000000012',
        '92000000-0000-0000-0000-000000000013'
    );

    IF actual_count <> 3 THEN
        RAISE EXCEPTION 'Expected all three allowed inserts, found %', actual_count;
    END IF;
END
$verify$;

ROLLBACK;
