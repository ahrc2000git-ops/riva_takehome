// Pure frontend booking-input validation aligned with backend rules plus the 90-day horizon.
import { toUtcEpochMilliseconds, UTC_DAY_MS, UTC_MINUTE_MS, UTC_QUARTER_HOUR_MS } from './utc-instant';

const EXACT_BOOKING_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:(\d{2}):00Z$/;
const FORMAT_MESSAGE =
  'startUtc and endUtc must be real calendar instants in exact YYYY-MM-DDTHH:mm:00Z UTC format.';
const ORDERING_MESSAGE = 'endUtc must be later than startUtc.';
const MINIMUM_MESSAGE = 'A booking must be at least 15 minutes.';
const MAXIMUM_MESSAGE =
  'A booking cannot exceed 14 days. Create a separate booking for the remaining time.';
const FUTURE_MESSAGE = 'startUtc must be strictly later than the current UTC time.';
const GRID_MESSAGE =
  'startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.';
const HORIZON_MESSAGE = 'endUtc must be no later than 90 days after the current UTC time.';

export class BookingValidationHelper {
  /**
   * Validates strict creation timestamps, grid, ordering, duration, future start, and horizon.
   * Inputs: exact booking start/end strings and an explicit programmer-supplied current UTC instant.
   * Output: deterministic readable violations, or an empty array when every rule passes.
   */
  static validateBooking(
    startUtc: string,
    endUtc: string,
    nowUtc: Date | string | number,
  ): string[] {
    const now = toUtcEpochMilliseconds(nowUtc);
    const start = BookingValidationHelper.parseBookingInstant(startUtc);
    const end = BookingValidationHelper.parseBookingInstant(endUtc);
    if (start === null || end === null) {
      return [FORMAT_MESSAGE];
    }

    const errors: string[] = [];
    const startMinute = new Date(start).getUTCMinutes();
    const endMinute = new Date(end).getUTCMinutes();
    if (startMinute % 15 !== 0 || endMinute % 15 !== 0) {
      errors.push(GRID_MESSAGE);
    }

    if (end <= start) {
      errors.push(ORDERING_MESSAGE);
    } else {
      const duration = end - start;
      if (duration < UTC_QUARTER_HOUR_MS) {
        errors.push(MINIMUM_MESSAGE);
      }
      if (duration > 14 * UTC_DAY_MS) {
        errors.push(MAXIMUM_MESSAGE);
      }
    }

    if (start <= now) {
      errors.push(FUTURE_MESSAGE);
    }
    if (end > now + 90 * UTC_DAY_MS) {
      errors.push(HORIZON_MESSAGE);
    }

    return errors;
  }

  /**
   * Parses one exact creation timestamp while converting user-input failures into a null result.
   * Inputs: a candidate string requiring zero seconds and uppercase trailing Z.
   * Output: exact epoch milliseconds, or null for malformed/impossible calendar input.
   */
  private static parseBookingInstant(value: string): number | null {
    if (typeof value !== 'string' || !EXACT_BOOKING_PATTERN.test(value)) {
      return null;
    }

    try {
      return toUtcEpochMilliseconds(value);
    } catch (error) {
      if (error instanceof RangeError) {
        return null;
      }
      throw error;
    }
  }
}
