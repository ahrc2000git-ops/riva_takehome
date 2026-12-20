// Runtime-only, quarter-hour UTC window generation with run-unique offsets and active-booking collision avoidance.
import { expect } from '@playwright/test';
import type { BookingResponse } from './contracts/booking-response';
import type { RoomWindowSelection } from './contracts/room-window-selection';
import type { UtcInterval } from './contracts/utc-interval';
import type { LiveApiClient } from './live-api-client';

const QUARTER_HOUR_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const HORIZON_MS = 89 * DAY_MS;

export class UtcWindowFinder {
  /**
   * Finds one aligned future range with enough wholly free API rooms for an isolated scenario.
   * Inputs: live API, duration in minutes, required free-room count, and optional aligned UTC start time. Output: dynamic range and API-owned rooms.
   */
  static async isolatedWindow(
    api: LiveApiClient,
    durationMinutes = 120,
    requiredRooms = 1,
    startTimeUtc?: string,
  ): Promise<RoomWindowSelection> {
    expect(durationMinutes).toBeGreaterThanOrEqual(15);
    expect(durationMinutes).toBeLessThanOrEqual(14 * 24 * 60);
    const roomPage = await api.rooms();
    const active = await api.activeBookings();
    const now = Date.now();
    const runUniqueQuarterHours = Math.floor(Math.random() * 7 * 96);
    const earliest = Math.ceil((now + 2 * 60 * 60_000) / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
    let candidate = earliest + runUniqueQuarterHours * QUARTER_HOUR_MS;
    if (startTimeUtc !== undefined) {
      if (!/^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/.test(startTimeUtc)) {
        throw new Error('startTimeUtc must be an aligned HH:mm UTC time.');
      }
      candidate = Date.parse(`${new Date(candidate).toISOString().slice(0, 10)}T${startTimeUtc}:00Z`);
      if (candidate < earliest) {
        candidate += DAY_MS;
      }
    }
    const durationMs = durationMinutes * 60_000;

    while (candidate + durationMs <= now + HORIZON_MS) {
      const sameCalendarDay = new Date(candidate).toISOString().slice(0, 10) ===
        new Date(candidate + durationMs).toISOString().slice(0, 10);
      if (startTimeUtc === undefined && durationMs <= DAY_MS && !sameCalendarDay) {
        candidate += QUARTER_HOUR_MS;
        continue;
      }
      const range = UtcWindowFinder.interval(candidate, candidate + durationMs);
      const rooms = roomPage.items.filter((room) =>
        active.every((booking) => booking.roomId !== room.roomId || !UtcWindowFinder.overlapsBooking(range, booking)));
      if (rooms.length >= requiredRooms) {
        return { rooms: rooms.slice(0, requiredRooms), range };
      }
      candidate += QUARTER_HOUR_MS;
    }
    throw new Error(`No isolated ${durationMinutes}-minute UTC window for ${requiredRooms} live rooms within 90 days.`);
  }

  /**
   * Finds a genuinely open drag target on one API room and dynamic UTC date after a booking already exists.
   * Inputs: live API, room GUID, YYYY-MM-DD, and duration. Output: same-day aligned range disjoint from all active slots.
   */
  static async openWindowOnDate(
    api: LiveApiClient,
    roomId: string,
    dateUtc: string,
    durationMinutes = 60,
  ): Promise<UtcInterval> {
    const active = await api.activeBookings();
    const dayStart = Date.parse(`${dateUtc}T00:00:00Z`);
    const minimumStart = Date.now() + 30 * 60_000;
    const durationMs = durationMinutes * 60_000;
    for (let candidate = dayStart; candidate + durationMs <= dayStart + DAY_MS; candidate += QUARTER_HOUR_MS) {
      if (candidate < minimumStart) {
        continue;
      }
      const range = UtcWindowFinder.interval(candidate, candidate + durationMs);
      const free = active.every((booking) =>
        booking.roomId !== roomId || !UtcWindowFinder.overlapsBooking(range, booking));
      if (free) {
        return range;
      }
    }
    throw new Error(`No open ${durationMinutes}-minute drag window remains for ${roomId} on ${dateUtc}.`);
  }

  /** Formats exact minute-only uppercase-Z bounds. Inputs: aligned epoch bounds. Output: API-compatible UTC interval. */
  private static interval(startMs: number, endMs: number): UtcInterval {
    return { startUtc: UtcWindowFinder.format(startMs), endUtc: UtcWindowFinder.format(endMs) };
  }

  /** Formats one UTC instant without seconds. Inputs: epoch milliseconds. Output: YYYY-MM-DDTHH:mm:00Z. */
  private static format(value: number): string {
    return new Date(value).toISOString().replace(/:\d{2}\.\d{3}Z$/, ':00Z');
  }

  /** Tests active slot overlap rather than trusting parent status alone. Inputs: candidate and booking. Output: true for half-open intersection. */
  private static overlapsBooking(range: UtcInterval, booking: BookingResponse): boolean {
    if (booking.status === 'Cancelled') {
      return false;
    }
    const start = Date.parse(range.startUtc);
    const end = Date.parse(range.endUtc);
    return booking.slots.some((slot) => slot.status !== 'Cancelled' &&
      start < Date.parse(slot.endUtc) && Date.parse(slot.startUtc) < end);
  }
}
