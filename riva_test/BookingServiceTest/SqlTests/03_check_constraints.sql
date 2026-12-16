-- Every invalid interval must raise check_violation (SQLSTATE 23514).
BEGIN;

INSERT INTO bookings (
    booking_id, room_id, booked_by_user_id,
    booking_start_utc, booking_end_utc, created_at_utc
) VALUES (
    '91000000-0000-0000-0000-000000000023',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '2030-01-15T09:00:00Z', '2030-01-15T12:00:00Z', '2030-01-15T08:00:00Z'
);

DO $verify$
BEGIN
    -- bookings: zero-length 10:00-10:00Z.
    BEGIN
        INSERT INTO bookings (
            booking_id, room_id, booked_by_user_id,
            booking_start_utc, booking_end_utc, created_at_utc
        ) VALUES (
            '91000000-0000-0000-0000-000000000021',
            '10000000-0000-0000-0000-000000000001',
            '20000000-0000-0000-0000-000000000001',
            '2030-01-15T10:00:00Z', '2030-01-15T10:00:00Z', '2030-01-15T08:00:00Z'
        );
        RAISE EXCEPTION 'Zero-length booking unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

    -- bookings: reversed 11:00-10:00Z.
    BEGIN
        INSERT INTO bookings (
            booking_id, room_id, booked_by_user_id,
            booking_start_utc, booking_end_utc, created_at_utc
        ) VALUES (
            '91000000-0000-0000-0000-000000000022',
            '10000000-0000-0000-0000-000000000001',
            '20000000-0000-0000-0000-000000000001',
            '2030-01-15T11:00:00Z', '2030-01-15T10:00:00Z', '2030-01-15T08:00:00Z'
        );
        RAISE EXCEPTION 'Reversed booking unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

    -- booking_slots: zero-length 10:00-10:00Z with valid references.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000021',
            '91000000-0000-0000-0000-000000000023',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T10:00:00Z'
        );
        RAISE EXCEPTION 'Zero-length booking slot unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;

    -- booking_slots: reversed 11:00-10:00Z with valid references.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000022',
            '91000000-0000-0000-0000-000000000023',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T11:00:00Z', '2030-01-15T10:00:00Z'
        );
        RAISE EXCEPTION 'Reversed booking slot unexpectedly succeeded';
    EXCEPTION
        WHEN check_violation THEN NULL;
    END;
END
$verify$;

ROLLBACK;
