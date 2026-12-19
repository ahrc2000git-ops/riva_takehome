// Strict booking-input syntax and deterministic 15-minute, ordering, duration, future, and 90-day boundary tests.
import { describe, expect, it } from 'vitest';
import { BookingValidationHelper } from 'booking-api';

const NOW = '2026-12-01T00:00:00Z';
const ORDERING_MESSAGE = 'endUtc must be later than startUtc.';
const MINIMUM_MESSAGE = 'A booking must be at least 15 minutes.';
const MAXIMUM_MESSAGE = 'A booking cannot exceed 14 days. Create a separate booking for the remaining time.';
const FUTURE_MESSAGE = 'startUtc must be strictly later than the current UTC time.';
const GRID_MESSAGE = 'startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.';

describe('BookingValidationHelper.validateBooking', () => {
  it('returns no errors for a valid future quarter-hour booking', () => {
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z',
      '2026-12-17T10:15:00Z',
      NOW,
    )).toEqual([]);
  });

  it.each([
    '2026-12-17T10:00:00z',
    '2026-12-17T10:00:00',
    '2026-12-17T10:00:00+00:00',
    '2026-12-17T10:00:00+01:00',
    '2026-12-17T10:00Z',
    '2026-12-17T10:00:01Z',
    '2026-12-17T10:00:00.000Z',
    '2026-12-17 10:00:00Z',
    '2026-2-17T10:00:00Z',
    '2026-02-29T10:00:00Z',
    '2026-04-31T10:00:00Z',
    '2026-12-17T24:00:00Z',
    '',
    'not-a-time',
  ])('returns readable exact-format errors rather than throwing for %s', (start) => {
    let errors: string[];
    expect(() => {
      errors = BookingValidationHelper.validateBooking(start, '2026-12-18T10:00:00Z', NOW);
    }).not.toThrow();
    expect(errors!.length).toBeGreaterThan(0);
    expect(errors!.join(' ')).toMatch(/YYYY-MM-DDTHH:mm:00Z|exact|UTC/i);
  });

  it('rejects an invalid end independently without throwing', () => {
    const errors = BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z',
      '2026-12-17T11:00:00+00:00',
      NOW,
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/YYYY-MM-DDTHH:mm:00Z|exact|UTC/i);
  });

  it.each(['01', '14', '16', '29', '31', '44', '46', '59'])('rejects off-grid minute %s with the backend grid message', (minute) => {
    const errors = BookingValidationHelper.validateBooking(
      `2026-12-17T10:${minute}:00Z`,
      '2026-12-17T12:00:00Z',
      NOW,
    );
    expect(errors).toContain(GRID_MESSAGE);
  });

  it('rejects an off-grid end with the backend grid message', () => {
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z',
      '2026-12-17T11:10:00Z',
      NOW,
    )).toContain(GRID_MESSAGE);
  });

  it.each([
    ['2026-12-17T10:00:00Z', '2026-12-17T10:00:00Z'],
    ['2026-12-17T10:00:00Z', '2026-12-17T09:45:00Z'],
  ])('requires strictly increasing start/end for %j', (start, end) => {
    expect(BookingValidationHelper.validateBooking(start, end, NOW)).toContain(ORDERING_MESSAGE);
  });

  it('enforces the 15-minute minimum below, at, and above the boundary', () => {
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z', '2026-12-17T10:14:00Z', NOW,
    )).toContain(MINIMUM_MESSAGE);
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z', '2026-12-17T10:15:00Z', NOW,
    )).not.toContain(MINIMUM_MESSAGE);
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z', '2026-12-17T10:16:00Z', NOW,
    )).not.toContain(MINIMUM_MESSAGE);
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z', '2026-12-17T10:30:00Z', NOW,
    )).toEqual([]);
  });

  it('accepts exactly 14 days and rejects the next valid grid instant over 14 days', () => {
    expect(BookingValidationHelper.validateBooking(
      '2026-12-02T00:00:00Z', '2026-12-16T00:00:00Z', NOW,
    )).toEqual([]);
    expect(BookingValidationHelper.validateBooking(
      '2026-12-02T00:00:00Z', '2026-12-16T00:15:00Z', NOW,
    )).toContain(MAXIMUM_MESSAGE);
  });

  it('rejects 14 days plus one millisecond at least as a strict-format violation', () => {
    const errors = BookingValidationHelper.validateBooking(
      '2026-12-02T00:00:00Z',
      '2026-12-16T00:00:00.001Z',
      NOW,
    );
    expect(errors.length).toBeGreaterThan(0);
  });

  it.each([
    ['2026-11-30T23:45:00Z', 'past start'],
    [NOW, 'start equal to now'],
  ])('rejects %s (%s) with the backend future-start message', (start) => {
    // The second value documents the boundary; only the start argument varies.
    expect(BookingValidationHelper.validateBooking(start, '2026-12-17T10:00:00Z', NOW)).toContain(FUTURE_MESSAGE);
  });

  it('accepts an exclusive end exactly 90 days after now', () => {
    expect(BookingValidationHelper.validateBooking(
      '2027-02-28T23:00:00Z',
      '2027-03-01T00:00:00Z',
      NOW,
    )).toEqual([]);
  });

  it('rejects an exclusive end just after the 90-day horizon', () => {
    const errors = BookingValidationHelper.validateBooking(
      '2027-02-28T23:00:00Z',
      '2027-03-01T00:15:00Z',
      NOW,
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/90 days|90-day/i);
  });

  it('enforces maximum duration and horizon simultaneously in deterministic rule order', () => {
    const errors = BookingValidationHelper.validateBooking(
      '2026-12-02T00:00:00Z',
      '2027-03-02T00:00:00Z',
      NOW,
    );
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBe(MAXIMUM_MESSAGE);
    expect(errors[1]).toMatch(/90 days|90-day/i);
  });

  it('orders grid violations before future-start violations using exact backend messages', () => {
    expect(BookingValidationHelper.validateBooking(
      '2026-11-30T10:10:00Z',
      '2026-11-30T11:10:00Z',
      NOW,
    )).toEqual([GRID_MESSAGE, FUTURE_MESSAGE]);
  });

  it('accepts Date and epoch nowUtc inputs and throws RangeError only for an invalid programmer-supplied now', () => {
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z',
      '2026-12-17T10:15:00Z',
      new Date(NOW),
    )).toEqual([]);
    expect(BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z',
      '2026-12-17T10:15:00Z',
      Date.parse(NOW),
    )).toEqual([]);
    expect(() => BookingValidationHelper.validateBooking(
      '2026-12-17T10:00:00Z',
      '2026-12-17T10:15:00Z',
      'invalid',
    )).toThrow(RangeError);
  });
});
