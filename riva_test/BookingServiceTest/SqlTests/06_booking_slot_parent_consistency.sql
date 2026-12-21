-- Slots must match their parent room and range, and their date must match the UTC start date.
BEGIN;

INSERT INTO bookings (
    booking_id, room_id, booked_by_user_id,
    booking_start_utc, booking_end_utc, created_at_utc
) VALUES (
    '91000000-0000-0000-0000-000000000061',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '2030-01-15T09:00:00Z', '2030-01-15T12:00:00Z', '2030-01-15T08:00:00Z'
);

-- Inclusive parent boundaries permit slots at the original start and end.
INSERT INTO booking_slots (
    booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
) VALUES
    ('92000000-0000-0000-0000-000000000061', '91000000-0000-0000-0000-000000000061',
     '10000000-0000-0000-0000-000000000001', '2030-01-15',
     '2030-01-15T09:00:00Z', '2030-01-15T10:00:00Z'),
    ('92000000-0000-0000-0000-000000000062', '91000000-0000-0000-0000-000000000061',
     '10000000-0000-0000-0000-000000000001', '2030-01-15',
     '2030-01-15T11:00:00Z', '2030-01-15T12:00:00Z');

DO $verify$
BEGIN
    -- The slot references a real room, but not the parent booking's room.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000063',
            '91000000-0000-0000-0000-000000000061',
            '10000000-0000-0000-0000-000000000002',
            '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
        );
        RAISE EXCEPTION 'Slot with a different room than its parent unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

    -- The stored date differs from the slot start's UTC calendar date.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000064',
            '91000000-0000-0000-0000-000000000061',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-16', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
        );
        RAISE EXCEPTION 'Slot with a mismatched UTC date unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

    -- The slot starts before the parent booking's original range.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000065',
            '91000000-0000-0000-0000-000000000061',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T08:30:00Z', '2030-01-15T09:00:00Z'
        );
        RAISE EXCEPTION 'Slot starting before its parent unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

    -- The slot ends after the parent booking's original range.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000066',
            '91000000-0000-0000-0000-000000000061',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T12:00:00Z', '2030-01-15T12:30:00Z'
        );
        RAISE EXCEPTION 'Slot ending after its parent unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

    -- Updating relationship columns must not bypass the parent checks.
    BEGIN
        UPDATE booking_slots
        SET room_id = '10000000-0000-0000-0000-000000000002'
        WHERE booking_slot_id = '92000000-0000-0000-0000-000000000061';
        RAISE EXCEPTION 'Slot update to a different parent room unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

END
$verify$;

-- Cancellation-only updates do not alter the parent/child room or range relationship.
UPDATE booking_slots
SET cancelled_at_utc = '2030-01-15T08:45:00Z'
WHERE booking_id = '91000000-0000-0000-0000-000000000061';

UPDATE bookings
SET cancelled_at_utc = '2030-01-15T08:45:00Z'
WHERE booking_id = '91000000-0000-0000-0000-000000000061';

DO $verify_allowed_updates$
DECLARE
    actual_count integer;
BEGIN
    SELECT count(*) INTO actual_count
    FROM bookings
    WHERE booking_id = '91000000-0000-0000-0000-000000000061'
      AND booking_start_utc = '2030-01-15T09:00:00Z'
      AND booking_end_utc = '2030-01-15T12:00:00Z'
      AND cancelled_at_utc = '2030-01-15T08:45:00Z';

    IF actual_count <> 1 THEN
        RAISE EXCEPTION 'Cancellation-only updates were not preserved';
    END IF;
END
$verify_allowed_updates$;

ROLLBACK;
