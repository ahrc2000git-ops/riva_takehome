-- Each unknown reference must raise foreign_key_violation (SQLSTATE 23503).
BEGIN;

DO $verify$
BEGIN
    -- Unknown room, valid seeded user Alice.
    BEGIN
        INSERT INTO bookings (
            booking_id, room_id, booked_by_user_id,
            booking_start_utc, booking_end_utc, created_at_utc
        ) VALUES (
            '91000000-0000-0000-0000-000000000031',
            'ffffffff-ffff-ffff-ffff-fffffffffff1',
            '20000000-0000-0000-0000-000000000001',
            '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-15T08:00:00Z'
        );
        RAISE EXCEPTION 'Unknown room reference unexpectedly succeeded';
    EXCEPTION
        WHEN foreign_key_violation THEN NULL;
    END;

    -- Valid seeded room Iron Man, unknown user.
    BEGIN
        INSERT INTO bookings (
            booking_id, room_id, booked_by_user_id,
            booking_start_utc, booking_end_utc, created_at_utc
        ) VALUES (
            '91000000-0000-0000-0000-000000000032',
            '10000000-0000-0000-0000-000000000001',
            'ffffffff-ffff-ffff-ffff-fffffffffff2',
            '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-15T08:00:00Z'
        );
        RAISE EXCEPTION 'Unknown user reference unexpectedly succeeded';
    EXCEPTION
        WHEN foreign_key_violation THEN NULL;
    END;
END
$verify$;

ROLLBACK;
