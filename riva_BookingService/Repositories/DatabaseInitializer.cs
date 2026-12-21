// File: DatabaseInitializer.cs
// Runs idempotent PostgreSQL DDL (extension, tables, inline constraints) and deterministic room/user seeding.

using Dapper;
using Npgsql;

namespace RivaBookingService.Repositories;

public sealed class DatabaseInitializer(NpgsqlDataSource dataSource) : IDatabaseInitializer
{
    private const string SchemaSql = """
        CREATE EXTENSION IF NOT EXISTS btree_gist;

        CREATE TABLE IF NOT EXISTS rooms (
            room_id UUID PRIMARY KEY,
            room_name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS users (
            user_id UUID PRIMARY KEY,
            name TEXT NOT NULL,
            active BOOLEAN NOT NULL DEFAULT TRUE
        );

        CREATE TABLE IF NOT EXISTS bookings (
            booking_id UUID PRIMARY KEY,
            room_id UUID NOT NULL REFERENCES rooms(room_id),
            booked_by_user_id UUID NOT NULL REFERENCES users(user_id),
            booking_start_utc TIMESTAMPTZ NOT NULL,
            booking_end_utc TIMESTAMPTZ NOT NULL,
            created_at_utc TIMESTAMPTZ NOT NULL,
            cancelled_at_utc TIMESTAMPTZ NULL,
            CONSTRAINT bookings_time_order CHECK (booking_end_utc > booking_start_utc)
        );

        CREATE TABLE IF NOT EXISTS booking_slots (
            booking_slot_id UUID PRIMARY KEY,
            booking_id UUID NOT NULL REFERENCES bookings(booking_id),
            room_id UUID NOT NULL REFERENCES rooms(room_id),
            slot_date_utc DATE NOT NULL,
            slot_start_utc TIMESTAMPTZ NOT NULL,
            slot_end_utc TIMESTAMPTZ NOT NULL,
            cancelled_at_utc TIMESTAMPTZ NULL,
            CONSTRAINT booking_slots_time_order CHECK (slot_end_utc > slot_start_utc),
            CONSTRAINT booking_slots_date_matches_start CHECK (
                slot_date_utc = (slot_start_utc AT TIME ZONE 'UTC')::date
            ),
            CONSTRAINT booking_slots_no_active_overlap EXCLUDE USING gist (
                room_id WITH =,
                tstzrange(slot_start_utc, slot_end_utc, '[)') WITH &&
            ) WHERE (cancelled_at_utc IS NULL)
        );

        CREATE OR REPLACE FUNCTION enforce_booking_slot_parent_consistency()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        AS $function$
        DECLARE
            parent_room_id UUID;
            parent_start_utc TIMESTAMPTZ;
            parent_end_utc TIMESTAMPTZ;
        BEGIN
            SELECT room_id, booking_start_utc, booking_end_utc
            INTO parent_room_id, parent_start_utc, parent_end_utc
            FROM bookings
            WHERE booking_id = NEW.booking_id;

            IF NEW.room_id <> parent_room_id THEN
                RAISE EXCEPTION 'booking_slots.room_id must match the parent booking room'
                    USING ERRCODE = '23514';
            END IF;

            IF NEW.slot_start_utc < parent_start_utc OR NEW.slot_end_utc > parent_end_utc THEN
                RAISE EXCEPTION 'booking_slots timestamps must lie within the parent booking range'
                    USING ERRCODE = '23514';
            END IF;

            RETURN NEW;
        END
        $function$;

        CREATE OR REPLACE TRIGGER booking_slots_parent_consistency
        BEFORE INSERT OR UPDATE OF booking_id, room_id, slot_start_utc, slot_end_utc
        ON booking_slots
        FOR EACH ROW
        EXECUTE FUNCTION enforce_booking_slot_parent_consistency();

        -- PostgreSQL does not index foreign-key columns automatically. Each FK gets an index whose leading
        -- column is the FK, so joins, slot lookups by booking, and room/user-scoped reads avoid full scans.
        -- booking_slots.room_id is already the leading column of the GiST exclusion constraint above.
        CREATE INDEX IF NOT EXISTS ix_booking_slots_booking_id
            ON booking_slots (booking_id);

        -- Room- and user-scoped list views filter on the FK and order by the original parent start.
        CREATE INDEX IF NOT EXISTS ix_bookings_room_id_start
            ON bookings (room_id, booking_start_utc);

        CREATE INDEX IF NOT EXISTS ix_bookings_booked_by_user_id_start
            ON bookings (booked_by_user_id, booking_start_utc);
        """;

    private static readonly RoomSeed[] Rooms =
    [
        new(Guid.Parse("10000000-0000-0000-0000-000000000001"), "Iron Man"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000002"), "Batman"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000003"), "Superman"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000004"), "Wonder Woman"),
        new(Guid.Parse("10000000-0000-0000-0000-000000000005"), "Spider-Man")
    ];

    private static readonly UserSeed[] Users =
    [
        new(Guid.Parse("20000000-0000-0000-0000-000000000001"), "Alice"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000002"), "Bob"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000003"), "Carol"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000004"), "David"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000005"), "Emma"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000006"), "Frank"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000007"), "Grace"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000008"), "Henry"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000009"), "Ivy"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000010"), "Jack"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000011"), "Karen"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000012"), "Liam"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000013"), "Maya"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000014"), "Noah"),
        new(Guid.Parse("20000000-0000-0000-0000-000000000015"), "Olivia")
    ];

    /// <summary>
    /// Opens a PostgreSQL transaction to create the schema and seed deterministic rooms and users idempotently.
    /// </summary>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>A task representing the asynchronous initialization operation.</returns>
    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        await connection.ExecuteAsync(new CommandDefinition(
            SchemaSql,
            transaction: transaction,
            cancellationToken: cancellationToken));

        const string insertRoomSql = """
            INSERT INTO rooms (room_id, room_name)
            VALUES (@RoomId, @RoomName)
            ON CONFLICT DO NOTHING;
            """;

        foreach (var room in Rooms)
        {
            await connection.ExecuteAsync(new CommandDefinition(
                insertRoomSql,
                new { room.RoomId, room.RoomName },
                transaction: transaction,
                cancellationToken: cancellationToken));
        }

        const string insertUserSql = """
            INSERT INTO users (user_id, name, active)
            VALUES (@UserId, @Name, TRUE)
            ON CONFLICT DO NOTHING;
            """;

        foreach (var user in Users)
        {
            await connection.ExecuteAsync(new CommandDefinition(
                insertUserSql,
                new { user.UserId, user.Name },
                transaction: transaction,
                cancellationToken: cancellationToken));
        }

        await transaction.CommitAsync(cancellationToken);
    }
}
