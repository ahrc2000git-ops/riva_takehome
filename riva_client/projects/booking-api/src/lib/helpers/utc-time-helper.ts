// Pure deterministic UTC formatting, snapping, duration, overlap, and day-projection operations.
import type { UtcDaySlotProjection } from '../models/utc-day-slot-projection';
import {
  toUtcEpochMilliseconds,
  UTC_DAY_MS,
  UTC_HOUR_MS,
  UTC_MINUTE_MS,
  UTC_QUARTER_HOUR_MS,
} from './utc-instant';

export class UtcTimeHelper {
  /**
   * Formats an instant with UTC fields and truncates seconds and milliseconds.
   * Inputs: a Date, epoch-millisecond number, or valid explicit uppercase-Z UTC string.
   * Output: a timestamp in exact YYYY-MM-DDTHH:mm:00Z form.
   */
  static formatUtc(value: Date | string | number): string {
    const date = new Date(toUtcEpochMilliseconds(value));
    const year = date.getUTCFullYear();
    if (year < 0 || year > 9999) {
      throw new RangeError('The UTC year must be representable with exactly four digits.');
    }

    const pad = (part: number): string => String(part).padStart(2, '0');
    return `${String(year).padStart(4, '0')}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
      `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:00Z`;
  }

  /**
   * Snaps an instant to an exact UTC quarter-hour boundary.
   * Inputs: an instant and floor, ceil, or nearest rounding mode (nearest by default).
   * Output: a new Date with zero seconds/milliseconds; nearest ties round upward.
   */
  static snapToQuarterHour(
    value: Date | string | number,
    mode: 'floor' | 'ceil' | 'nearest' = 'nearest',
  ): Date {
    const epoch = toUtcEpochMilliseconds(value);
    let snapped: number;
    switch (mode) {
      case 'floor':
        snapped = Math.floor(epoch / UTC_QUARTER_HOUR_MS) * UTC_QUARTER_HOUR_MS;
        break;
      case 'ceil':
        snapped = Math.ceil(epoch / UTC_QUARTER_HOUR_MS) * UTC_QUARTER_HOUR_MS;
        break;
      case 'nearest':
        snapped = Math.floor((epoch + UTC_QUARTER_HOUR_MS / 2) / UTC_QUARTER_HOUR_MS) *
          UTC_QUARTER_HOUR_MS;
        break;
      default:
        throw new RangeError('The quarter-hour snapping mode must be floor, ceil, or nearest.');
    }
    return new Date(snapped);
  }

  /**
   * Floors a supplied current instant for a stable quarter-hour Now line.
   * Inputs: the caller-supplied current UTC instant; the system clock is never read.
   * Output: a new Date at the preceding or equal UTC 15-minute boundary.
   */
  static floorNowToQuarterHour(nowUtc: Date | string | number): Date {
    return UtcTimeHelper.snapToQuarterHour(nowUtc, 'floor');
  }

  /**
   * Formats whole elapsed 24-hour days, hours, and minutes without rounding partial minutes up.
   * Inputs: a valid start and a strictly later valid end instant.
   * Output: a compact duration such as 15m, 1h 30m, or 1d 2h 15m.
   */
  static formatDuration(
    startUtc: Date | string | number,
    endUtc: Date | string | number,
  ): string {
    const { start, end } = UtcTimeHelper.requirePositiveRange(startUtc, endUtc);
    let remainingMinutes = Math.floor((end - start) / UTC_MINUTE_MS);
    const days = Math.floor(remainingMinutes / (UTC_DAY_MS / UTC_MINUTE_MS));
    remainingMinutes -= days * (UTC_DAY_MS / UTC_MINUTE_MS);
    const hours = Math.floor(remainingMinutes / (UTC_HOUR_MS / UTC_MINUTE_MS));
    remainingMinutes -= hours * (UTC_HOUR_MS / UTC_MINUTE_MS);

    const parts: string[] = [];
    if (days > 0) {
      parts.push(`${days}d`);
    }
    if (hours > 0) {
      parts.push(`${hours}h`);
    }
    if (remainingMinutes > 0 || parts.length === 0) {
      parts.push(`${remainingMinutes}m`);
    }
    return parts.join(' ');
  }

  /**
   * Tests strict half-open intersection of two positive-duration ranges.
   * Inputs: start/end instants for range A followed by start/end instants for range B.
   * Output: true for overlap, false for disjoint or endpoint-touching ranges; invalid ranges throw RangeError.
   */
  static overlaps(
    aStart: Date | string | number,
    aEnd: Date | string | number,
    bStart: Date | string | number,
    bEnd: Date | string | number,
  ): boolean {
    const a = UtcTimeHelper.requirePositiveRange(aStart, aEnd);
    const b = UtcTimeHelper.requirePositiveRange(bStart, bEnd);
    return a.start < b.end && b.start < a.end;
  }

  /**
   * Splits a positive half-open parent interval into contiguous nonempty UTC calendar-day slices.
   * Inputs: valid parent start and strictly later exclusive end instants.
   * Output: ascending structural day projections with no IDs or lifecycle statuses.
   */
  static projectToUtcDaySlots(
    startUtc: Date | string | number,
    endUtc: Date | string | number,
  ): UtcDaySlotProjection[] {
    const { start, end } = UtcTimeHelper.requirePositiveRange(startUtc, endUtc);
    const projections: UtcDaySlotProjection[] = [];
    let cursor = start;

    while (cursor < end) {
      const nextMidnightDate = new Date(cursor);
      nextMidnightDate.setUTCHours(24, 0, 0, 0);
      const sliceEnd = Math.min(nextMidnightDate.getTime(), end);
      const startText = UtcTimeHelper.formatUtc(cursor);
      projections.push({
        dateUtc: startText.slice(0, 10),
        startUtc: startText,
        endUtc: UtcTimeHelper.formatUtc(sliceEnd),
      });
      cursor = sliceEnd;
    }

    return projections;
  }

  /**
   * Parses and validates a strictly increasing pair of instants.
   * Inputs: candidate range start and end values.
   * Output: exact epoch-millisecond bounds, or RangeError for invalid/reversed/equal ranges.
   */
  private static requirePositiveRange(
    startUtc: Date | string | number,
    endUtc: Date | string | number,
  ): { start: number; end: number } {
    const start = toUtcEpochMilliseconds(startUtc);
    const end = toUtcEpochMilliseconds(endUtc);
    if (end <= start) {
      throw new RangeError('The UTC range end must be strictly later than its start.');
    }
    return { start, end };
  }
}
