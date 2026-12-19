// Pure finder eligibility, UTC time options, and globally earliest same-duration window search.
import { UtcTimeHelper } from 'booking-api';
import type { BookingResponse, RoomResponse } from 'booking-api';
import type { NextStayWindow } from './next-stay-window';
import { StayAvailability } from './stay-availability';
import { StayPresets } from './stay-presets';
import type { StayTimeOption } from './stay-time-option';
import type { UtcInterval } from './utc-interval';

const MINUTE_MS = 60 * 1000;
const QUARTER_HOUR_MS = 15 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MAX_STAY_MS = 14 * DAY_MS;
const SEARCH_HORIZON_MS = 90 * DAY_MS;
const HOUR_MS = 60 * MINUTE_MS;

export class StaySearch {
  /**
   * Supplies all 96 UTC quarter-hour labels and disables elapsed choices on the current UTC day.
   * Inputs: selected YYYY-MM-DD value and deterministic now. Output: native-select option models.
   */
  static timeOptions(dateUtc: string, nowUtc: Date | string | number): StayTimeOption[] {
    const now = StaySearch.validDate(nowUtc);
    const today = now?.toISOString().slice(0, 10) ?? '';
    const options: StayTimeOption[] = [];
    for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
      const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
      const minutePart = String(minutes % 60).padStart(2, '0');
      const value = `${hours}:${minutePart}`;
      const optionEpoch = Date.parse(`${dateUtc}T${value}:00Z`);
      const disabled = dateUtc < today || (dateUtc === today &&
        Number.isFinite(optionEpoch) && optionEpoch <= (now?.getTime() ?? 0));
      options.push({ value, disabled });
    }
    return options;
  }

  /**
   * Tests finder-only eligibility without imposing these constraints on Reserve submission.
   * Inputs: candidate interval and deterministic now. Output: true for future aligned 15m–14d ranges within 90 days.
   */
  static isEligibleRange(range: UtcInterval, nowUtc: Date | string | number): boolean {
    const start = Date.parse(range.startUtc);
    const end = Date.parse(range.endUtc);
    const now = StaySearch.validDate(nowUtc)?.getTime() ?? Number.NaN;
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(now)) {
      return false;
    }
    const duration = end - start;
    return start > now &&
      start % QUARTER_HOUR_MS === 0 && end % QUARTER_HOUR_MS === 0 &&
      duration >= QUARTER_HOUR_MS && duration <= MAX_STAY_MS &&
      end <= now + SEARCH_HORIZON_MS;
  }

  /**
   * Calculates the implicit half-open range from the next quarter-hour through the next UTC midnight.
   * Inputs: an explicit Date, timestamp, or epoch-millisecond current instant.
   * Output: minute-only uppercase-Z bounds; equal bounds identify the final zero-duration quarter-hour.
   */
  static remainingToday(nowUtc: Date | string | number): UtcInterval {
    const now = StaySearch.validDate(nowUtc);
    if (now === null) {
      throw new RangeError('A valid current UTC instant is required.');
    }
    const start = StayPresets.nextStart(now);
    const end = Date.UTC(
      now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0,
    );
    return {
      startUtc: UtcTimeHelper.formatUtc(start),
      endUtc: UtcTimeHelper.formatUtc(end),
    };
  }

  /**
   * Calculates the deterministic one-hour recovery range used when no time remains Today.
   * Inputs: an explicit Date, timestamp, or epoch-millisecond current instant.
   * Output: nextStart through exactly one hour later as minute-only uppercase-Z UTC bounds.
   */
  static lateEveningFallbackRange(nowUtc: Date | string | number): UtcInterval {
    const start = StayPresets.nextStart(nowUtc).getTime();
    return {
      startUtc: UtcTimeHelper.formatUtc(start),
      endUtc: UtcTimeHelper.formatUtc(start + HOUR_MS),
    };
  }

  /**
   * Searches ascending 15-minute candidate starts across all rooms for the earliest full opening.
   * Inputs: API-order rooms, unfiltered active bookings, selected range, and deterministic now.
   * Output: winning room and unchanged-duration range, or null when the 90-day horizon is exhausted.
   */
  static findNextWindow(
    rooms: RoomResponse[],
    bookings: BookingResponse[],
    selected: UtcInterval,
    nowUtc: Date | string | number,
  ): NextStayWindow | null {
    const selectedStart = Date.parse(selected.startUtc);
    const selectedEnd = Date.parse(selected.endUtc);
    const now = StaySearch.validDate(nowUtc);
    if (!Number.isFinite(selectedStart) || !Number.isFinite(selectedEnd) || now === null ||
      selectedEnd <= selectedStart || rooms.length === 0) {
      return null;
    }

    const duration = selectedEnd - selectedStart;
    const nextStart = StayPresets.nextStart(now).getTime();
    const raisedStart = Math.ceil(selectedStart / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
    const horizonEnd = now.getTime() + SEARCH_HORIZON_MS;
    let candidateStart = Math.max(raisedStart, nextStart);

    while (candidateStart + duration <= horizonEnd) {
      const candidateEnd = candidateStart + duration;
      const candidate: UtcInterval = {
        startUtc: UtcTimeHelper.formatUtc(candidateStart),
        endUtc: UtcTimeHelper.formatUtc(candidateEnd),
      };
      for (const room of rooms) {
        const open = StayAvailability.openWindows(room.roomId, candidate, bookings);
        const entireRangeIsOpen = open.some((interval) =>
          Date.parse(interval.startUtc) <= candidateStart && Date.parse(interval.endUtc) >= candidateEnd);
        if (entireRangeIsOpen) {
          return { roomId: room.roomId, ...candidate };
        }
      }
      candidateStart += QUARTER_HOUR_MS;
    }
    return null;
  }

  /**
   * Converts a supported instant to a valid Date without reading the host clock.
   * Inputs: Date, explicit timestamp, or epoch milliseconds. Output: valid Date or null.
   */
  private static validDate(value: Date | string | number): Date | null {
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }
}
