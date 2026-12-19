// Internal strict parsing and elapsed-time constants shared by UTC and booking-validation helpers.

export const UTC_MINUTE_MS = 60_000;
export const UTC_HOUR_MS = 60 * UTC_MINUTE_MS;
export const UTC_DAY_MS = 24 * UTC_HOUR_MS;
export const UTC_QUARTER_HOUR_MS = 15 * UTC_MINUTE_MS;

const EXPLICIT_UTC_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?Z$/;

/**
 * Converts a supported instant to epoch milliseconds without using the host timezone.
 * Inputs: a Date, epoch-millisecond number, or explicit uppercase-Z UTC string.
 * Output: finite epoch milliseconds; invalid or non-calendar values throw RangeError.
 */
export function toUtcEpochMilliseconds(value: Date | string | number): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isFinite(new Date(value).getTime())) {
      throw new RangeError('The UTC instant must be a finite, valid epoch-millisecond value.');
    }
    return value;
  }

  if (value instanceof Date) {
    const epoch = value.getTime();
    if (!Number.isFinite(epoch)) {
      throw new RangeError('The UTC instant must be a valid Date.');
    }
    return epoch;
  }

  if (typeof value !== 'string') {
    throw new RangeError('The UTC instant must be a Date, epoch milliseconds, or uppercase-Z string.');
  }

  const match = EXPLICIT_UTC_PATTERN.exec(value);
  if (!match) {
    throw new RangeError('The UTC instant must be an explicit uppercase-Z UTC timestamp.');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    throw new RangeError('The UTC instant contains an invalid calendar or clock field.');
  }

  const epoch = Date.parse(value);
  if (!Number.isFinite(epoch)) {
    throw new RangeError('The UTC instant is not a real calendar instant.');
  }

  const parsed = new Date(epoch);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day ||
    parsed.getUTCHours() !== hour ||
    parsed.getUTCMinutes() !== minute ||
    parsed.getUTCSeconds() !== second
  ) {
    throw new RangeError('The UTC instant is not a real calendar instant.');
  }

  return epoch;
}
