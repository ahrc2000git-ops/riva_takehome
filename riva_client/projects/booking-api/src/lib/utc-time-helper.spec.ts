// Deterministic UTC formatting, snapping, durations, half-open overlap, and midnight day-projection tests.
import { describe, expect, it } from 'vitest';
import { UtcTimeHelper } from 'booking-api';

describe('UtcTimeHelper', () => {
  describe('formatUtc', () => {
    it('uses UTC fields, uppercase Z, and truncates seconds/milliseconds instead of rounding', () => {
      expect(UtcTimeHelper.formatUtc('2026-12-17T10:07:29.999Z')).toBe('2026-12-17T10:07:00Z');
      expect(UtcTimeHelper.formatUtc('2026-12-17T23:59:59.999Z')).toBe('2026-12-17T23:59:00Z');
      expect(UtcTimeHelper.formatUtc('2026-12-17T10:07Z')).toBe('2026-12-17T10:07:00Z');
    });

    it('accepts Date and epoch milliseconds and is independent of host timezone/DST', () => {
      const epoch = Date.UTC(2026, 6, 1, 0, 0, 59, 999);
      expect(UtcTimeHelper.formatUtc(new Date(epoch))).toBe('2026-07-01T00:00:00Z');
      expect(UtcTimeHelper.formatUtc(epoch)).toBe('2026-07-01T00:00:00Z');
    });

    it.each([
      '2026-12-17T10:00:00z',
      '2026-12-17T10:00:00',
      '2026-12-17T10:00:00+00:00',
      '2026-12-17T10:00:00+01:00',
      '2026-12-17',
      '2026-02-29T10:00:00Z',
      '2026-13-01T10:00:00Z',
      '2026-12-17T24:00:00Z',
      'not-a-time',
      '',
    ])('throws RangeError for invalid or non-explicit UTC string %s', (value) => {
      expect(() => UtcTimeHelper.formatUtc(value)).toThrow(RangeError);
    });

    it('throws RangeError for invalid Date and numeric inputs', () => {
      expect(() => UtcTimeHelper.formatUtc(new Date(Number.NaN))).toThrow(RangeError);
      expect(() => UtcTimeHelper.formatUtc(Number.NaN)).toThrow(RangeError);
      expect(() => UtcTimeHelper.formatUtc(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    });
  });

  describe('snapToQuarterHour', () => {
    it('floors, ceils, and rounds nearest using UTC boundaries with zero sub-minute fields', () => {
      const value = '2026-12-17T10:07:29.999Z';
      expect(UtcTimeHelper.snapToQuarterHour(value, 'floor').toISOString()).toBe(
        '2026-12-17T10:00:00.000Z',
      );
      expect(UtcTimeHelper.snapToQuarterHour(value, 'ceil').toISOString()).toBe(
        '2026-12-17T10:15:00.000Z',
      );
      expect(UtcTimeHelper.snapToQuarterHour(value).toISOString()).toBe(
        '2026-12-17T10:00:00.000Z',
      );
      expect(UtcTimeHelper.snapToQuarterHour('2026-12-17T10:08:00Z', 'nearest').toISOString()).toBe(
        '2026-12-17T10:15:00.000Z',
      );
    });

    it('rounds nearest ties at exactly 7m30s upward and the instant before a tie downward', () => {
      expect(UtcTimeHelper.snapToQuarterHour('2026-12-17T10:07:29.999Z').toISOString()).toBe(
        '2026-12-17T10:00:00.000Z',
      );
      expect(UtcTimeHelper.snapToQuarterHour('2026-12-17T10:07:30.000Z').toISOString()).toBe(
        '2026-12-17T10:15:00.000Z',
      );
    });

    it.each(['floor', 'ceil', 'nearest'] as const)('keeps an exact boundary unchanged in %s mode', (mode) => {
      const boundary = '2026-12-17T10:45:00Z';
      expect(UtcTimeHelper.snapToQuarterHour(boundary, mode).toISOString()).toBe(
        '2026-12-17T10:45:00.000Z',
      );
    });

    it('ceils across an hour and UTC midnight correctly', () => {
      expect(UtcTimeHelper.snapToQuarterHour('2026-12-31T23:46:00Z', 'ceil').toISOString()).toBe(
        '2027-01-01T00:00:00.000Z',
      );
    });
  });

  describe('floorNowToQuarterHour', () => {
    it('implements the supplied Now-line examples without retaining seconds or milliseconds', () => {
      expect(UtcTimeHelper.floorNowToQuarterHour('2026-12-17T10:14:59.999Z').toISOString()).toBe(
        '2026-12-17T10:00:00.000Z',
      );
      expect(UtcTimeHelper.floorNowToQuarterHour('2026-12-17T10:15:00Z').toISOString()).toBe(
        '2026-12-17T10:15:00.000Z',
      );
    });
  });

  describe('formatDuration', () => {
    it.each([
      ['2026-12-17T10:00:00Z', '2026-12-17T10:15:00Z', '15m'],
      ['2026-12-17T10:00:00Z', '2026-12-17T11:00:00Z', '1h'],
      ['2026-12-17T10:00:00Z', '2026-12-17T11:30:00Z', '1h 30m'],
      ['2026-12-17T10:00:00Z', '2026-12-18T10:00:00Z', '1d'],
      ['2026-12-17T10:00:00Z', '2026-12-18T12:15:00Z', '1d 2h 15m'],
    ])('formats whole elapsed units from %s to %s', (start, end, expected) => {
      expect(UtcTimeHelper.formatDuration(start, end)).toBe(expected);
    });

    it('uses 24-hour days rather than calendar/DST days', () => {
      expect(UtcTimeHelper.formatDuration('2026-03-29T00:00:00Z', '2026-03-30T00:00:00Z')).toBe('1d');
    });

    it('rejects equal and reversed ranges', () => {
      expect(() => UtcTimeHelper.formatDuration('2026-12-17T10:00:00Z', '2026-12-17T10:00:00Z')).toThrow(RangeError);
      expect(() => UtcTimeHelper.formatDuration('2026-12-17T11:00:00Z', '2026-12-17T10:00:00Z')).toThrow(RangeError);
    });
  });

  describe('overlaps', () => {
    const aStart = '2026-12-17T10:00:00Z';
    const aEnd = '2026-12-17T12:00:00Z';

    it.each([
      [aStart, aEnd],
      ['2026-12-17T11:00:00Z', '2026-12-17T13:00:00Z'],
      ['2026-12-17T09:00:00Z', '2026-12-17T11:00:00Z'],
      ['2026-12-17T10:30:00Z', '2026-12-17T11:00:00Z'],
      ['2026-12-17T09:00:00Z', '2026-12-17T13:00:00Z'],
    ])('returns true for identical, partial, and contained ranges %s–%s', (bStart, bEnd) => {
      expect(UtcTimeHelper.overlaps(aStart, aEnd, bStart, bEnd)).toBe(true);
    });

    it('returns false only for disjoint or endpoint-touching half-open ranges', () => {
      expect(UtcTimeHelper.overlaps(aStart, aEnd, aEnd, '2026-12-17T13:00:00Z')).toBe(false);
      expect(UtcTimeHelper.overlaps(aStart, aEnd, '2026-12-17T09:00:00Z', aStart)).toBe(false);
      expect(UtcTimeHelper.overlaps(aStart, aEnd, '2026-12-17T13:00:00Z', '2026-12-17T14:00:00Z')).toBe(false);
    });

    it('accepts Date and epoch inputs', () => {
      expect(UtcTimeHelper.overlaps(
        Date.parse(aStart),
        new Date(aEnd),
        '2026-12-17T11:00:00Z',
        Date.parse('2026-12-17T13:00:00Z'),
      )).toBe(true);
    });

    it.each([
      [aStart, aStart, aStart, aEnd],
      [aEnd, aStart, aStart, aEnd],
      [aStart, aEnd, aStart, aStart],
      [aStart, aEnd, aEnd, aStart],
    ])('throws RangeError for zero-length or reversed ranges %j', (...ranges) => {
      expect(() => UtcTimeHelper.overlaps(ranges[0], ranges[1], ranges[2], ranges[3])).toThrow(RangeError);
    });
  });

  describe('projectToUtcDaySlots', () => {
    it('returns one structural slice for a single-day range with no IDs or lifecycle statuses', () => {
      expect(UtcTimeHelper.projectToUtcDaySlots(
        '2026-12-17T10:00:00Z',
        '2026-12-17T11:30:00Z',
      )).toEqual([{
        dateUtc: '2026-12-17',
        startUtc: '2026-12-17T10:00:00Z',
        endUtc: '2026-12-17T11:30:00Z',
      }]);
    });

    it('splits a cross-midnight range into contiguous nonempty slices', () => {
      const result = UtcTimeHelper.projectToUtcDaySlots(
        '2026-12-17T23:30:00Z',
        '2026-12-18T00:30:00Z',
      );
      expect(result).toEqual([
        {
          dateUtc: '2026-12-17',
          startUtc: '2026-12-17T23:30:00Z',
          endUtc: '2026-12-18T00:00:00Z',
        },
        {
          dateUtc: '2026-12-18',
          startUtc: '2026-12-18T00:00:00Z',
          endUtc: '2026-12-18T00:30:00Z',
        },
      ]);
      expect(Date.parse(result[0].endUtc)).toBe(Date.parse(result[1].startUtc));
    });

    it('includes full UTC intermediate days in ascending order with no gaps or duplicate days', () => {
      const result = UtcTimeHelper.projectToUtcDaySlots(
        '2026-12-17T10:00:00Z',
        '2026-12-19T11:00:00Z',
      );
      expect(result).toEqual([
        { dateUtc: '2026-12-17', startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-18T00:00:00Z' },
        { dateUtc: '2026-12-18', startUtc: '2026-12-18T00:00:00Z', endUtc: '2026-12-19T00:00:00Z' },
        { dateUtc: '2026-12-19', startUtc: '2026-12-19T00:00:00Z', endUtc: '2026-12-19T11:00:00Z' },
      ]);
      expect(new Set(result.map((slot) => slot.dateUtc)).size).toBe(result.length);
      for (let index = 1; index < result.length; index += 1) {
        expect(Date.parse(result[index - 1].endUtc)).toBe(Date.parse(result[index].startUtc));
        expect(Date.parse(result[index - 1].startUtc)).toBeLessThan(Date.parse(result[index - 1].endUtc));
      }
    });

    it('does not create an empty extra day when the exclusive end is exactly midnight', () => {
      expect(UtcTimeHelper.projectToUtcDaySlots(
        '2026-12-17T10:00:00Z',
        '2026-12-18T00:00:00Z',
      )).toEqual([{
        dateUtc: '2026-12-17',
        startUtc: '2026-12-17T10:00:00Z',
        endUtc: '2026-12-18T00:00:00Z',
      }]);
    });

    it.each([
      ['2026-12-17T10:00:00Z', '2026-12-17T10:00:00Z'],
      ['2026-12-17T11:00:00Z', '2026-12-17T10:00:00Z'],
      ['invalid', '2026-12-17T10:00:00Z'],
      ['2026-12-17T10:00:00Z', 'invalid'],
    ])('rejects invalid, reversed, and zero-length ranges %j', (start, end) => {
      expect(() => UtcTimeHelper.projectToUtcDaySlots(start, end)).toThrow(RangeError);
    });
  });
});
