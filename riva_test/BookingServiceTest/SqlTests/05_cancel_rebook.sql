-- Two full cancel/rebook cycles on one room and one exact time window.
BEGIN;

-- Cycle 1, insertion 1.
INSERT INTO bookings (
    booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc
) VALUES (
    '91000000-0000-0000-0000-000000000041',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-14T08:00:00Z'
);

INSERT INTO booking_slots (
    booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
) VALUES (
    '92000000-0000-0000-0000-000000000041',
    '91000000-0000-0000-0000-000000000041',
    '10000000-0000-0000-0000-000000000001',
    '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
);

UPDATE booking_slots
SET cancelled_at_utc = '2030-01-14T09:00:00Z'
WHERE booking_slot_id = '92000000-0000-0000-0000-000000000041';

UPDATE bookings
SET cancelled_at_utc = '2030-01-14T09:00:00Z'
WHERE booking_id = '91000000-0000-0000-0000-000000000041';

-- Cycle 1 completes with insertion 2 on the identical room/window.
INSERT INTO bookings (
    booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc
) VALUES (
    '91000000-0000-0000-0000-000000000042',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002',
    '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-14T09:01:00Z'
);

INSERT INTO booking_slots (
    booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
) VALUES (
    '92000000-0000-0000-0000-000000000042',
    '91000000-0000-0000-0000-000000000042',
    '10000000-0000-0000-0000-000000000001',
    '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
);

UPDATE booking_slots
SET cancelled_at_utc = '2030-01-14T10:00:00Z'
WHERE booking_slot_id = '92000000-0000-0000-0000-000000000042';

UPDATE bookings
SET cancelled_at_utc = '2030-01-14T10:00:00Z'
WHERE booking_id = '91000000-0000-0000-0000-000000000042';

-- Cycle 2 completes with insertion 3 on the identical room/window.
INSERT INTO bookings (
    booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc
) VALUES (
    '91000000-0000-0000-0000-000000000043',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003',
    '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-14T10:01:00Z'
);

INSERT INTO booking_slots (
    booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
) VALUES (
    '92000000-0000-0000-0000-000000000043',
    '91000000-0000-0000-0000-000000000043',
    '10000000-0000-0000-0000-000000000001',
    '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
);

DO $verify$
DECLARE
    actual_count integer;
BEGIN
    SELECT count(*) INTO actual_count
    FROM booking_slots
    WHERE booking_slot_id IN (
        '92000000-0000-0000-0000-000000000041',
        '92000000-0000-0000-0000-000000000042',
        '92000000-0000-0000-0000-000000000043'
    );

    IF actual_count <> 3 THEN
        RAISE EXCEPTION 'Expected three retained historical slots, found %', actual_count;
    END IF;

    SELECT count(*) INTO actual_count
    FROM booking_slots
    WHERE booking_slot_id IN (
        '92000000-0000-0000-0000-000000000041',
        '92000000-0000-0000-0000-000000000042',
        '92000000-0000-0000-0000-000000000043'
    ) AND cancelled_at_utc IS NOT NULL;

    IF actual_count <> 2 THEN
        RAISE EXCEPTION 'Expected exactly two cancelled slots, found %', actual_count;
    END IF;

    SELECT count(*) INTO actual_count
    FROM booking_slots
    WHERE booking_slot_id IN (
        '92000000-0000-0000-0000-000000000041',
        '92000000-0000-0000-0000-000000000042',
        '92000000-0000-0000-0000-000000000043'
    ) AND cancelled_at_utc IS NULL;

    IF actual_count <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one active slot, found %', actual_count;
    END IF;

    SELECT count(*) INTO actual_count
    FROM booking_slots
    WHERE booking_slot_id = '92000000-0000-0000-0000-000000000043'
      AND cancelled_at_utc IS NULL;

    IF actual_count <> 1 THEN
        RAISE EXCEPTION 'The third insertion must be the sole active slot';
    END IF;

    SELECT count(*) INTO actual_count
    FROM bookings
    WHERE booking_id IN (
        '91000000-0000-0000-0000-000000000041',
        '91000000-0000-0000-0000-000000000042'
    ) AND cancelled_at_utc IS NOT NULL;

    IF actual_count <> 2 THEN
        RAISE EXCEPTION 'Both replaced parent bookings must be soft-cancelled';
    END IF;
END
$verify$;

ROLLBACK;
