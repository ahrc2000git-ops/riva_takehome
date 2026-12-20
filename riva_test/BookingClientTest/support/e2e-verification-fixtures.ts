// Isolated relative-UTC historical fixtures for frontend verification; SQL is setup only and every verification call remains browser-origin.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { BookingResponse } from './contracts/booking-response';
import type { BookingSlotResponse } from './contracts/booking-slot-response';
import type { RoomResponse } from './contracts/room-response';
import type { UserResponse } from './contracts/user-response';
import type { UtcInterval } from './contracts/utc-interval';
import type { LiveApiClient } from './live-api-client';

const DAY_MS = 24 * 60 * 60_000;

export class E2eVerificationFixtures {
  pastSingle!: BookingResponse;
  pastMulti!: BookingResponse;
  pastMidnight!: BookingResponse;
  inProgress!: BookingResponse;
  private readonly created: BookingResponse[] = [];

  /** Creates a fixture manager. Inputs: live API reader. Output: isolated historical fixture lifecycle. */
  constructor(private readonly api: LiveApiClient) {}

  /**
   * Inserts four relative-UTC historical archetypes in one transaction after checking all existing occupancy.
   * Inputs: none. Output: past single-day, past multi-day, past midnight-crossing, and in-progress multi-day bookings.
   */
  async seed(): Promise<void> {
    const [roomPage, users, active, past] = await Promise.all([
      this.api.rooms(), this.api.users(), this.api.activeBookings(), this.api.pastBookings(),
    ]);
    const occupied = [...active, ...past];
    const today = this.utcMidnight(Date.now());
    this.pastSingle = this.makeFixture(
      roomPage.items, users[0]!, occupied, this.interval(today - 40 * DAY_MS + 9 * 60 * 60_000, 150),
    );
    this.pastMulti = this.makeFixture(
      roomPage.items, users[1]!, occupied, this.interval(today - 50 * DAY_MS + 10 * 60 * 60_000, 2 * 24 * 60 + 5 * 60),
    );
    this.pastMidnight = this.makeFixture(
      roomPage.items, users[2]!, occupied, this.interval(today - 60 * DAY_MS + 22.5 * 60 * 60_000, 180),
    );
    this.inProgress = this.makeFixture(
      roomPage.items, users[3]!, occupied,
      { startUtc: this.format(today - DAY_MS + 10 * 60 * 60_000), endUtc: this.format(today + 2 * DAY_MS + 14 * 60 * 60_000) },
    );
    this.created.push(this.pastSingle, this.pastMulti, this.pastMidnight, this.inProgress);
    this.execute(this.insertSql());
  }

  /**
   * Deletes only this run's historical slots and parents in dependency order.
   * Inputs: none. Output: completed targeted cleanup, including records cancelled by verification steps.
   */
  cleanup(): void {
    if (this.created.length === 0) {
      return;
    }
    const ids = this.created.map((booking) => `'${booking.bookingId}'`).join(', ');
    this.execute(`BEGIN; DELETE FROM booking_slots WHERE booking_id IN (${ids}); DELETE FROM bookings WHERE booking_id IN (${ids}); COMMIT;`);
    this.created.length = 0;
  }

  /** Builds one DTO-shaped fixture on a room with no overlapping existing slot. Inputs: rooms, user, occupancy, range. Output: unsaved booking. */
  private makeFixture(
    rooms: readonly RoomResponse[],
    user: UserResponse,
    occupied: readonly BookingResponse[],
    range: UtcInterval,
  ): BookingResponse {
    const room = rooms.find((candidate) => occupied.every((booking) =>
      booking.roomId !== candidate.roomId || booking.status === 'Cancelled' || !this.overlaps(range, booking)));
    if (!room) {
      throw new Error(`No room is free for historical verification range ${range.startUtc} → ${range.endUtc}.`);
    }
    const bookingId = randomUUID();
    const now = Date.now();
    const slots = this.splitSlots(bookingId, range, now);
    const parentStatus = Date.parse(range.endUtc) <= now ? 'Past' : Date.parse(range.startUtc) > now ? 'Upcoming' : 'InProgress';
    return {
      bookingId,
      roomId: room.roomId,
      roomName: room.roomName,
      bookedByUserId: user.userId,
      bookedByUserName: user.name,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
      createdAtUtc: this.format(Date.parse(range.startUtc) - DAY_MS),
      status: parentStatus,
      slots,
    };
  }

  /** Splits one parent at UTC midnight. Inputs: parent ID, half-open range, and current time. Output: ordered DTO-shaped day slots. */
  private splitSlots(bookingId: string, range: UtcInterval, now: number): BookingSlotResponse[] {
    const slots: BookingSlotResponse[] = [];
    let cursor = Date.parse(range.startUtc);
    const end = Date.parse(range.endUtc);
    while (cursor < end) {
      const slotEnd = Math.min(end, this.utcMidnight(cursor) + DAY_MS);
      slots.push({
        bookingSlotId: randomUUID(),
        dateUtc: new Date(cursor).toISOString().slice(0, 10),
        startUtc: this.format(cursor),
        endUtc: this.format(slotEnd),
        status: slotEnd <= now ? 'Past' : cursor >= now ? 'Upcoming' : 'InProgress',
      });
      cursor = slotEnd;
    }
    return slots;
  }

  /** Produces one parameterized-by-construction UUID/timestamp transaction. Inputs: none. Output: executable fixture SQL. */
  private insertSql(): string {
    const parents = this.created.map((booking) =>
      `('${booking.bookingId}', '${booking.roomId}', '${booking.bookedByUserId}', '${booking.startUtc}', '${booking.endUtc}', '${booking.createdAtUtc}', NULL)`).join(',\n');
    const roomByBooking = new Map(this.created.map((booking) => [booking.bookingId, booking.roomId]));
    const slots = this.created.flatMap((booking) => booking.slots.map((slot) =>
      `('${slot.bookingSlotId}', '${booking.bookingId}', '${roomByBooking.get(booking.bookingId)}', '${slot.dateUtc}', '${slot.startUtc}', '${slot.endUtc}', NULL)`)).join(',\n');
    return `BEGIN; INSERT INTO bookings (booking_id, room_id, booked_by_user_id, booking_start_utc, booking_end_utc, created_at_utc, cancelled_at_utc) VALUES\n${parents};\nINSERT INTO booking_slots (booking_slot_id, booking_id, room_id, slot_date_utc, slot_start_utc, slot_end_utc, cancelled_at_utc) VALUES\n${slots};\nCOMMIT;`;
  }

  /** Runs local Compose psql with ON_ERROR_STOP. Inputs: generated fixture SQL. Output: command completion or a descriptive failure. */
  private execute(sql: string): void {
    execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'riva', '-d', 'riva_booking'], {
      cwd: resolve(__dirname, '../../..'),
      input: sql,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }

  /** Creates an interval from a millisecond start and minute duration. Inputs: epoch start and duration. Output: minute-only UTC interval. */
  private interval(startMs: number, durationMinutes: number): UtcInterval {
    return { startUtc: this.format(startMs), endUtc: this.format(startMs + durationMinutes * 60_000) };
  }

  /** Formats an epoch without seconds or fractions. Inputs: milliseconds. Output: uppercase-Z UTC timestamp. */
  private format(value: number): string {
    return new Date(value).toISOString().replace(/:\d{2}\.\d{3}Z$/, ':00Z');
  }

  /** Finds the containing UTC day's midnight. Inputs: epoch milliseconds. Output: UTC-midnight epoch milliseconds. */
  private utcMidnight(value: number): number {
    return Date.parse(`${new Date(value).toISOString().slice(0, 10)}T00:00:00Z`);
  }

  /** Checks a candidate against every non-cancelled existing day slot. Inputs: range and booking. Output: true for half-open overlap. */
  private overlaps(range: UtcInterval, booking: BookingResponse): boolean {
    const start = Date.parse(range.startUtc);
    const end = Date.parse(range.endUtc);
    return booking.slots.some((slot) => slot.status !== 'Cancelled' &&
      start < Date.parse(slot.endUtc) && Date.parse(slot.startUtc) < end);
  }
}
