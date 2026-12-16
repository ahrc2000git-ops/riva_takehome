-- Every overlap probe must fail with exclusion_violation (SQLSTATE 23P01).
-- The one-minute case deliberately bypasses all later API time validation.
BEGIN;

INSERT INTO bookings (
    booking_id, room_id, booked_by_user_id,
    booking_start_utc, booking_end_utc, created_at_utc
) VALUES (
    '91000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z', '2030-01-15T08:00:00Z'
);

INSERT INTO booking_slots (
    booking_slot_id, booking_id, room_id, slot_date_utc,
    slot_start_utc, slot_end_utc
) VALUES (
    '92000000-0000-0000-0000-000000000001',
    '91000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
);

DO $verify$
BEGIN
    -- 1. Exact match: 10:00-11:00Z.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000002',
            '91000000-0000-0000-0000-000000000001',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T10:00:00Z', '2030-01-15T11:00:00Z'
        );
        RAISE EXCEPTION 'Exact-match overlap unexpectedly succeeded';
    EXCEPTION
        WHEN exclusion_violation THEN NULL;
    END;

    -- 2. Partial start overlap: 09:30-10:30Z.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000003',
            '91000000-0000-0000-0000-000000000001',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T09:30:00Z', '2030-01-15T10:30:00Z'
        );
        RAISE EXCEPTION 'Partial-start overlap unexpectedly succeeded';
    EXCEPTION
        WHEN exclusion_violation THEN NULL;
    END;

    -- 3. Partial end overlap: 10:30-11:30Z.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000004',
            '91000000-0000-0000-0000-000000000001',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T10:30:00Z', '2030-01-15T11:30:00Z'
        );
        RAISE EXCEPTION 'Partial-end overlap unexpectedly succeeded';
    EXCEPTION
        WHEN exclusion_violation THEN NULL;
    END;

    -- 4. Contained inside: 10:15-10:45Z.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000005',
            '91000000-0000-0000-0000-000000000001',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T10:15:00Z', '2030-01-15T10:45:00Z'
        );
        RAISE EXCEPTION 'Contained overlap unexpectedly succeeded';
    EXCEPTION
        WHEN exclusion_violation THEN NULL;
    END;

    -- 5. Wrapping around: 09:00-12:00Z.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000006',
            '91000000-0000-0000-0000-000000000001',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T09:00:00Z', '2030-01-15T12:00:00Z'
        );
        RAISE EXCEPTION 'Wrapping overlap unexpectedly succeeded';
    EXCEPTION
        WHEN exclusion_violation THEN NULL;
    END;

    -- 6. One-minute overlap: 10:59-11:59Z.
    BEGIN
        INSERT INTO booking_slots (
            booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc
        ) VALUES (
            '92000000-0000-0000-0000-000000000007',
            '91000000-0000-0000-0000-000000000001',
            '10000000-0000-0000-0000-000000000001',
            '2030-01-15', '2030-01-15T10:59:00Z', '2030-01-15T11:59:00Z'
        );
        RAISE EXCEPTION 'One-minute overlap unexpectedly succeeded';
    EXCEPTION
        WHEN exclusion_violation THEN NULL;
    END;
END
$verify$;

ROLLBACK;
