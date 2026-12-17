-- File: seed_e2e_bookings.sql
-- Idempotent reusable E2E booking & booking_slots seed dataset for live manual/E2E verification
-- against local Docker Compose PostgreSQL.
--
-- Prerequisites:
--   1. Run `docker compose down -v && docker compose up -d --wait`
--   2. Start `dotnet run --project riva_BookingService` once so DatabaseInitializer creates
--      the schema and seeds the 5 superhero rooms (10000000-...0001..0005) and 15 active users
--      (20000000-...0001..0015).
--
-- Usage (from repository root):
--   docker compose exec -T postgres psql -U riva -d riva_booking < riva_test/BookingServiceTest/E2eSeedData/seed_e2e_bookings.sql
--
-- Seeded Reusable Booking Archetypes (all dates computed relative to current UTC midnight):
--   1. 30000000-...0001 | Past, few hours on a day (2.5h)                | Iron Man     | Alice | 1 slot
--   2. 30000000-...0002 | Past, multi-day (3 UTC days)                   | Batman       | Bob   | 3 slots
--   3. 30000000-...0003 | Past, few hours crossing UTC midnight (3h)     | Superman     | Carol | 2 slots
--   4. 30000000-...0004 | In-Progress, multi-day (4 UTC days: Yest..+2d) | Wonder Woman | David | 4 slots
--   5. 30000000-...0005 | Upcoming, single full business day (8h)        | Iron Man     | Emma  | 1 slot
--   6. 30000000-...0006 | Upcoming, few hours on a day (2.5h)            | Batman       | Frank | 1 slot
--   7. 30000000-...0007 | Upcoming, few hours crossing UTC midnight (2.5h)| Spider-Man  | Grace | 2 slots
--   8. 30000000-...0008 | Upcoming, multi-day (3 UTC days)               | Superman     | Henry | 3 slots

BEGIN;

WITH anchor AS (
    SELECT date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS today_utc
)
INSERT INTO bookings (
    booking_id,
    room_id,
    booked_by_user_id,
    booking_start_utc,
    booking_end_utc,
    created_at_utc,
    cancelled_at_utc
)
SELECT
    v.booking_id,
    v.room_id,
    v.booked_by_user_id,
    v.booking_start_utc,
    v.booking_end_utc,
    v.created_at_utc,
    NULL
FROM anchor,
LATERAL (VALUES
    -- 1. Past few-hours single-day booking (Iron Man, Alice): today - 7d 09:00Z -> 11:30Z
    (
        '30000000-0000-0000-0000-000000000001'::uuid,
        '10000000-0000-0000-0000-000000000001'::uuid,
        '20000000-0000-0000-0000-000000000001'::uuid,
        anchor.today_utc - INTERVAL '7 days' + INTERVAL '9 hours',
        anchor.today_utc - INTERVAL '7 days' + INTERVAL '11 hours 30 minutes',
        anchor.today_utc - INTERVAL '10 days'
    ),
    -- 2. Past multi-day booking (Batman, Bob): today - 5d 10:00Z -> today - 3d 15:00Z (3 UTC days)
    (
        '30000000-0000-0000-0000-000000000002'::uuid,
        '10000000-0000-0000-0000-000000000002'::uuid,
        '20000000-0000-0000-0000-000000000002'::uuid,
        anchor.today_utc - INTERVAL '5 days' + INTERVAL '10 hours',
        anchor.today_utc - INTERVAL '3 days' + INTERVAL '15 hours',
        anchor.today_utc - INTERVAL '8 days'
    ),
    -- 3. Past few-hours crossing UTC midnight (Superman, Carol): today - 2d 22:30Z -> today - 1d 01:30Z
    (
        '30000000-0000-0000-0000-000000000003'::uuid,
        '10000000-0000-0000-0000-000000000003'::uuid,
        '20000000-0000-0000-0000-000000000003'::uuid,
        anchor.today_utc - INTERVAL '2 days' + INTERVAL '22 hours 30 minutes',
        anchor.today_utc - INTERVAL '1 day'  + INTERVAL '1 hour 30 minutes',
        anchor.today_utc - INTERVAL '4 days'
    ),
    -- 4. In-Progress multi-day booking (Wonder Woman, David): today - 1d 10:00Z -> today + 2d 14:00Z (4 UTC days)
    (
        '30000000-0000-0000-0000-000000000004'::uuid,
        '10000000-0000-0000-0000-000000000004'::uuid,
        '20000000-0000-0000-0000-000000000004'::uuid,
        anchor.today_utc - INTERVAL '1 day'  + INTERVAL '10 hours',
        anchor.today_utc + INTERVAL '2 days' + INTERVAL '14 hours',
        anchor.today_utc - INTERVAL '3 days'
    ),
    -- 5. Upcoming single full business day (Iron Man, Emma): today + 10d 09:00Z -> 17:00Z
    (
        '30000000-0000-0000-0000-000000000005'::uuid,
        '10000000-0000-0000-0000-000000000001'::uuid,
        '20000000-0000-0000-0000-000000000005'::uuid,
        anchor.today_utc + INTERVAL '10 days' + INTERVAL '9 hours',
        anchor.today_utc + INTERVAL '10 days' + INTERVAL '17 hours',
        anchor.today_utc - INTERVAL '1 day'
    ),
    -- 6. Upcoming few-hours on a day (Batman, Frank): today + 11d 13:00Z -> 15:30Z
    (
        '30000000-0000-0000-0000-000000000006'::uuid,
        '10000000-0000-0000-0000-000000000002'::uuid,
        '20000000-0000-0000-0000-000000000006'::uuid,
        anchor.today_utc + INTERVAL '11 days' + INTERVAL '13 hours',
        anchor.today_utc + INTERVAL '11 days' + INTERVAL '15 hours 30 minutes',
        anchor.today_utc - INTERVAL '1 day'
    ),
    -- 7. Upcoming few-hours crossing UTC midnight (Spider-Man, Grace): today + 12d 23:00Z -> today + 13d 01:30Z
    (
        '30000000-0000-0000-0000-000000000007'::uuid,
        '10000000-0000-0000-0000-000000000005'::uuid,
        '20000000-0000-0000-0000-000000000007'::uuid,
        anchor.today_utc + INTERVAL '12 days' + INTERVAL '23 hours',
        anchor.today_utc + INTERVAL '13 days' + INTERVAL '1 hour 30 minutes',
        anchor.today_utc - INTERVAL '1 day'
    ),
    -- 8. Upcoming multi-day booking (Superman, Henry): today + 14d 10:00Z -> today + 16d 14:00Z (3 UTC days)
    (
        '30000000-0000-0000-0000-000000000008'::uuid,
        '10000000-0000-0000-0000-000000000003'::uuid,
        '20000000-0000-0000-0000-000000000008'::uuid,
        anchor.today_utc + INTERVAL '14 days' + INTERVAL '10 hours',
        anchor.today_utc + INTERVAL '16 days' + INTERVAL '14 hours',
        anchor.today_utc - INTERVAL '1 day'
    )
) AS v(booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc)
ON CONFLICT (booking_id) DO NOTHING;

WITH anchor AS (
    SELECT date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS today_utc
)
INSERT INTO booking_slots (
    booking_slot_id,
    booking_id,
    room_id,
    slot_date_utc,
    slot_start_utc,
    slot_end_utc,
    cancelled_at_utc
)
SELECT
    v.booking_slot_id,
    v.booking_id,
    v.room_id,
    (v.slot_start_utc AT TIME ZONE 'UTC')::date,
    v.slot_start_utc,
    v.slot_end_utc,
    NULL
FROM anchor,
LATERAL (VALUES
    -- Booking 1 (Past few hours, Iron Man): 1 slot
    (
        '40000000-0000-0000-0000-000000000001'::uuid,
        '30000000-0000-0000-0000-000000000001'::uuid,
        '10000000-0000-0000-0000-000000000001'::uuid,
        anchor.today_utc - INTERVAL '7 days' + INTERVAL '9 hours',
        anchor.today_utc - INTERVAL '7 days' + INTERVAL '11 hours 30 minutes'
    ),

    -- Booking 2 (Past multi-day, Batman): 3 slots
    (
        '40000000-0000-0000-0000-000000000002'::uuid,
        '30000000-0000-0000-0000-000000000002'::uuid,
        '10000000-0000-0000-0000-000000000002'::uuid,
        anchor.today_utc - INTERVAL '5 days' + INTERVAL '10 hours',
        anchor.today_utc - INTERVAL '4 days'
    ),
    (
        '40000000-0000-0000-0000-000000000003'::uuid,
        '30000000-0000-0000-0000-000000000002'::uuid,
        '10000000-0000-0000-0000-000000000002'::uuid,
        anchor.today_utc - INTERVAL '4 days',
        anchor.today_utc - INTERVAL '3 days'
    ),
    (
        '40000000-0000-0000-0000-000000000004'::uuid,
        '30000000-0000-0000-0000-000000000002'::uuid,
        '10000000-0000-0000-0000-000000000002'::uuid,
        anchor.today_utc - INTERVAL '3 days',
        anchor.today_utc - INTERVAL '3 days' + INTERVAL '15 hours'
    ),

    -- Booking 3 (Past crossing midnight, Superman): 2 slots
    (
        '40000000-0000-0000-0000-000000000005'::uuid,
        '30000000-0000-0000-0000-000000000003'::uuid,
        '10000000-0000-0000-0000-000000000003'::uuid,
        anchor.today_utc - INTERVAL '2 days' + INTERVAL '22 hours 30 minutes',
        anchor.today_utc - INTERVAL '1 day'
    ),
    (
        '40000000-0000-0000-0000-000000000006'::uuid,
        '30000000-0000-0000-0000-000000000003'::uuid,
        '10000000-0000-0000-0000-000000000003'::uuid,
        anchor.today_utc - INTERVAL '1 day',
        anchor.today_utc - INTERVAL '1 day' + INTERVAL '1 hour 30 minutes'
    ),

    -- Booking 4 (In-Progress multi-day, Wonder Woman): 4 slots (Past, InProgress, Upcoming, Upcoming)
    (
        '40000000-0000-0000-0000-000000000007'::uuid,
        '30000000-0000-0000-0000-000000000004'::uuid,
        '10000000-0000-0000-0000-000000000004'::uuid,
        anchor.today_utc - INTERVAL '1 day' + INTERVAL '10 hours',
        anchor.today_utc
    ),
    (
        '40000000-0000-0000-0000-000000000008'::uuid,
        '30000000-0000-0000-0000-000000000004'::uuid,
        '10000000-0000-0000-0000-000000000004'::uuid,
        anchor.today_utc,
        anchor.today_utc + INTERVAL '1 day'
    ),
    (
        '40000000-0000-0000-0000-000000000009'::uuid,
        '30000000-0000-0000-0000-000000000004'::uuid,
        '10000000-0000-0000-0000-000000000004'::uuid,
        anchor.today_utc + INTERVAL '1 day',
        anchor.today_utc + INTERVAL '2 days'
    ),
    (
        '40000000-0000-0000-0000-000000000010'::uuid,
        '30000000-0000-0000-0000-000000000004'::uuid,
        '10000000-0000-0000-0000-000000000004'::uuid,
        anchor.today_utc + INTERVAL '2 days',
        anchor.today_utc + INTERVAL '2 days' + INTERVAL '14 hours'
    ),

    -- Booking 5 (Upcoming single full business day, Iron Man): 1 slot
    (
        '40000000-0000-0000-0000-000000000011'::uuid,
        '30000000-0000-0000-0000-000000000005'::uuid,
        '10000000-0000-0000-0000-000000000001'::uuid,
        anchor.today_utc + INTERVAL '10 days' + INTERVAL '9 hours',
        anchor.today_utc + INTERVAL '10 days' + INTERVAL '17 hours'
    ),

    -- Booking 6 (Upcoming few hours on a day, Batman): 1 slot
    (
        '40000000-0000-0000-0000-000000000012'::uuid,
        '30000000-0000-0000-0000-000000000006'::uuid,
        '10000000-0000-0000-0000-000000000002'::uuid,
        anchor.today_utc + INTERVAL '11 days' + INTERVAL '13 hours',
        anchor.today_utc + INTERVAL '11 days' + INTERVAL '15 hours 30 minutes'
    ),

    -- Booking 7 (Upcoming crossing midnight, Spider-Man): 2 slots
    (
        '40000000-0000-0000-0000-000000000013'::uuid,
        '30000000-0000-0000-0000-000000000007'::uuid,
        '10000000-0000-0000-0000-000000000005'::uuid,
        anchor.today_utc + INTERVAL '12 days' + INTERVAL '23 hours',
        anchor.today_utc + INTERVAL '13 days'
    ),
    (
        '40000000-0000-0000-0000-000000000014'::uuid,
        '30000000-0000-0000-0000-000000000007'::uuid,
        '10000000-0000-0000-0000-000000000005'::uuid,
        anchor.today_utc + INTERVAL '13 days',
        anchor.today_utc + INTERVAL '13 days' + INTERVAL '1 hour 30 minutes'
    ),

    -- Booking 8 (Upcoming multi-day, Superman): 3 slots
    (
        '40000000-0000-0000-0000-000000000015'::uuid,
        '30000000-0000-0000-0000-000000000008'::uuid,
        '10000000-0000-0000-0000-000000000003'::uuid,
        anchor.today_utc + INTERVAL '14 days' + INTERVAL '10 hours',
        anchor.today_utc + INTERVAL '15 days'
    ),
    (
        '40000000-0000-0000-0000-000000000016'::uuid,
        '30000000-0000-0000-0000-000000000008'::uuid,
        '10000000-0000-0000-0000-000000000003'::uuid,
        anchor.today_utc + INTERVAL '15 days',
        anchor.today_utc + INTERVAL '16 days'
    ),
    (
        '40000000-0000-0000-0000-000000000017'::uuid,
        '30000000-0000-0000-0000-000000000008'::uuid,
        '10000000-0000-0000-0000-000000000003'::uuid,
        anchor.today_utc + INTERVAL '16 days',
        anchor.today_utc + INTERVAL '16 days' + INTERVAL '14 hours'
    )
) AS v(booking_slot_id, booking_id, room_id, slot_start_utc, slot_end_utc)
ON CONFLICT (booking_slot_id) DO NOTHING;

COMMIT;
