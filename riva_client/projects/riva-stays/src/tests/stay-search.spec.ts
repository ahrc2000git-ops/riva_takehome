// Pure UTC finder tests for presets, remaining-Today boundaries, eligibility, time disabling, and next-window search.
import { describe, expect, it } from 'vitest';
import type { BookingResponse } from 'booking-api';
import {
  createTestBooking,
  createTestRooms,
  createTestSlot,
} from '../../../booking-api/src/testing/booking-fixtures';
import { StayPresets } from '../app/finder/stay-presets';
import { StaySearch } from '../app/finder/stay-search';
import type { UtcInterval } from '../app/finder/utc-interval';

const NOW = '2026-12-17T10:07:44Z';
type TimeOption = { value: string; disabled: boolean };

/** Creates one room booking occupied only by its explicit active slot. Inputs: room ID and slot UTC bounds. Output: API booking DTO. */
function busy(roomId: string, startUtc: string, endUtc: string): BookingResponse {
  return createTestBooking({
    roomId,
    startUtc,
    endUtc,
    slots: [createTestSlot({ startUtc, endUtc, dateUtc: startUtc.slice(0, 10) })],
  });
}

describe('StayPresets', () => {
  it.each([
    { now: '2026-12-17T10:00:00Z', expected: '2026-12-17T10:15:00.000Z' },
    { now: NOW, expected: '2026-12-17T10:15:00.000Z' },
    { now: '2026-12-17T23:59:59Z', expected: '2026-12-18T00:00:00.000Z' },
  ])('calculates the first quarter-hour strictly after $now', ({ now, expected }) => {
    expect(StayPresets.nextStart(now).toISOString()).toBe(expected);
  });

  it.each([
    {
      name: 'at an unaligned morning instant', now: NOW,
      startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-18T12:00:00Z',
    },
    {
      name: 'at an exactly aligned instant', now: '2026-12-17T15:00:00Z',
      startUtc: '2026-12-17T15:15:00Z', endUtc: '2026-12-18T12:00:00Z',
    },
    {
      name: 'late evening across midnight', now: '2026-12-17T23:50:00Z',
      startUtc: '2026-12-18T00:00:00Z', endUtc: '2026-12-18T12:00:00Z',
    },
  ])('computes Tonight dynamically $name', ({ now, startUtc, endUtc }) => {
    expect(StayPresets.tonight(now)).toEqual({ startUtc, endUtc });
  });

  it.each([
    {
      name: 'from Thursday', now: NOW,
      startUtc: '2026-12-18T15:00:00Z', endUtc: '2026-12-20T11:00:00Z',
    },
    {
      name: 'on Friday before the 15:00 boundary', now: '2026-12-18T14:50:00Z',
      startUtc: '2026-12-18T15:00:00Z', endUtc: '2026-12-20T11:00:00Z',
    },
    {
      name: 'on Friday exactly at 15:00 using strictly-after nextStart', now: '2026-12-18T15:00:00Z',
      startUtc: '2026-12-25T15:00:00Z', endUtc: '2026-12-27T11:00:00Z',
    },
    {
      name: 'after Friday check-in', now: '2026-12-18T15:07:00Z',
      startUtc: '2026-12-25T15:00:00Z', endUtc: '2026-12-27T11:00:00Z',
    },
  ])('computes Weekend · 2 Nights $name', ({ now, startUtc, endUtc }) => {
    expect(StayPresets.weekend(now)).toEqual({ startUtc, endUtc });
  });

  it.each([NOW, '2026-12-17T10:00:00Z', '2026-12-17T23:50:00Z'])(
    'computes Day-Use · 4h from nextStart at %s without fixed prototype dates',
    (now) => {
      const range = StayPresets.dayUse(now);
      const expectedStart = StayPresets.nextStart(now);
      expect(range.startUtc).toBe(expectedStart.toISOString().replace(/:\d{2}\.\d{3}Z$/, ':00Z'));
      expect(new Date(range.endUtc).getTime() - new Date(range.startUtc).getTime()).toBe(4 * 60 * 60 * 1000);
      expect(StaySearch.isEligibleRange(range, now)).toBe(true);
    },
  );
});

describe('StaySearch UTC controls and eligibility', () => {
  it('offers all 96 accessible quarter-hour values on a future UTC date', () => {
    const options: TimeOption[] = StaySearch.timeOptions('2026-12-18', NOW);
    expect(options).toHaveLength(96);
    expect(options[0]).toEqual({ value: '00:00', disabled: false });
    expect(options[95]).toEqual({ value: '23:45', disabled: false });
    expect(options.every((option) => !option.disabled)).toBe(true);
  });

  it('disables today options at or before an exactly aligned now', () => {
    const options: TimeOption[] = StaySearch.timeOptions('2026-12-17', '2026-12-17T10:00:00Z');
    expect(options.find((option) => option.value === '09:45')?.disabled).toBe(true);
    expect(options.find((option) => option.value === '10:00')?.disabled).toBe(true);
    expect(options.find((option) => option.value === '10:15')?.disabled).toBe(false);
  });

  it('disables only options at or before an unaligned now', () => {
    const options: TimeOption[] = StaySearch.timeOptions('2026-12-17', NOW);
    expect(options.find((option) => option.value === '10:00')?.disabled).toBe(true);
    expect(options.find((option) => option.value === '10:15')?.disabled).toBe(false);
  });

  it.each([
    { name: 'valid 15-minute range', startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T10:15:00Z', expected: true },
    { name: 'exactly 14 days', startUtc: '2026-12-18T10:00:00Z', endUtc: '2027-01-01T10:00:00Z', expected: true },
    { name: 'over 14 days', startUtc: '2026-12-18T10:00:00Z', endUtc: '2027-01-01T10:15:00Z', expected: false },
    { name: 'sub-15-minute range', startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T10:05:00Z', expected: false },
    { name: 'equal endpoints', startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T10:00:00Z', expected: false },
    { name: 'reversed range', startUtc: '2026-12-18T10:15:00Z', endUtc: '2026-12-18T10:00:00Z', expected: false },
    { name: 'off-grid start', startUtc: '2026-12-18T10:07:00Z', endUtc: '2026-12-18T11:00:00Z', expected: false },
    { name: 'unparseable input', startUtc: 'not-a-date', endUtc: '2026-12-18T11:00:00Z', expected: false },
  ])('validates finder eligibility for a $name without governing Reserve submission', ({ startUtc, endUtc, expected }) => {
    expect(StaySearch.isEligibleRange({ startUtc, endUtc }, NOW)).toBe(expected);
  });

  it('requires start strictly after now and end no later than the exact 90-day horizon', () => {
    const alignedNow = '2026-12-17T10:00:00Z';
    expect(StaySearch.isEligibleRange({
      startUtc: alignedNow, endUtc: '2026-12-17T11:00:00Z',
    }, alignedNow)).toBe(false);
    expect(StaySearch.isEligibleRange({
      startUtc: '2027-03-17T09:00:00Z', endUtc: '2027-03-17T10:00:00Z',
    }, alignedNow)).toBe(true);
    expect(StaySearch.isEligibleRange({
      startUtc: '2027-03-17T09:00:00Z', endUtc: '2027-03-17T10:15:00Z',
    }, alignedNow)).toBe(false);
  });
});

describe('StaySearch implicit remaining-Today range', () => {
  it.each([
    {
      name: 'an aligned string instant',
      now: '2026-12-17T10:00:00Z' as Date | string | number,
      expectedStart: '2026-12-17T10:15:00Z',
    },
    {
      name: 'an unaligned Date instant',
      now: new Date(NOW) as Date | string | number,
      expectedStart: '2026-12-17T10:15:00Z',
    },
    {
      name: 'an unaligned epoch-millisecond instant',
      now: Date.parse('2026-12-17T10:14:59.999Z') as Date | string | number,
      expectedStart: '2026-12-17T10:15:00Z',
    },
  ])('starts strictly after $name and ends at the next UTC midnight', ({ now, expectedStart }) => {
    expect(StaySearch.remainingToday(now)).toEqual({
      startUtc: expectedStart,
      endUtc: '2026-12-18T00:00:00Z',
    });
  });

  it('returns the final positive 15-minute interval immediately before the late-evening boundary', () => {
    expect(StaySearch.remainingToday('2026-12-17T23:30:00Z')).toEqual({
      startUtc: '2026-12-17T23:45:00Z',
      endUtc: '2026-12-18T00:00:00Z',
    });
  });

  it.each([
    '2026-12-17T23:45:00Z',
    '2026-12-17T23:50:00Z',
    '2026-12-17T23:59:59.999Z',
  ])('returns a detectable zero-duration range during the final quarter-hour at %s', (now) => {
    expect(StaySearch.remainingToday(now)).toEqual({
      startUtc: '2026-12-18T00:00:00Z',
      endUtc: '2026-12-18T00:00:00Z',
    });
  });

  it.each([
    '2026-12-17T23:45:00Z',
    '2026-12-17T23:59:59.999Z',
  ])('uses exactly next-day midnight through 01:00 for the late-evening fallback at %s', (now) => {
    expect(StaySearch.lateEveningFallbackRange(now)).toEqual({
      startUtc: '2026-12-18T00:00:00Z',
      endUtc: '2026-12-18T01:00:00Z',
    });
  });

  it('rolls remaining-Today and fallback bounds across a UTC year boundary without local-time fields', () => {
    expect(StaySearch.remainingToday('2026-12-31T10:00:00Z')).toEqual({
      startUtc: '2026-12-31T10:15:00Z',
      endUtc: '2027-01-01T00:00:00Z',
    });
    expect(StaySearch.lateEveningFallbackRange(new Date('2026-12-31T23:59:59.999Z'))).toEqual({
      startUtc: '2027-01-01T00:00:00Z',
      endUtc: '2027-01-01T01:00:00Z',
    });
  });
});

describe('StaySearch next available window', () => {
  const selected: UtcInterval = {
    startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T12:00:00Z',
  };
  const now = '2026-12-18T09:00:00Z';

  it('chooses the globally earliest same-duration window across rooms, not a preferred room', () => {
    const rooms = createTestRooms();
    const bookings = [
      busy('room-1', '2026-12-18T10:00:00Z', '2026-12-18T12:00:00Z'),
      busy('room-2', '2026-12-18T10:00:00Z', '2026-12-18T11:00:00Z'),
    ];
    expect(StaySearch.findNextWindow(rooms, bookings, selected, now)).toEqual({
      roomId: 'room-2', startUtc: '2026-12-18T11:00:00Z', endUtc: '2026-12-18T13:00:00Z',
    });
  });

  it('breaks equal-time ties by original API room order', () => {
    const rooms = createTestRooms();
    const bookings = rooms.map((room) => busy(room.roomId, selected.startUtc, selected.endUtc));
    expect(StaySearch.findNextWindow(rooms, bookings, selected, now)).toEqual({
      roomId: 'room-1', startUtc: '2026-12-18T12:00:00Z', endUtc: '2026-12-18T14:00:00Z',
    });
  });

  it('raises an off-grid selected start and advances in exact 15-minute steps with unchanged duration', () => {
    const rooms = [createTestRooms()[0]];
    const offGrid: UtcInterval = {
      startUtc: '2026-12-18T10:07:00Z', endUtc: '2026-12-18T12:07:00Z',
    };
    const bookings = [busy('room-1', '2026-12-18T10:15:00Z', '2026-12-18T12:15:00Z')];
    expect(StaySearch.findNextWindow(rooms, bookings, offGrid, now)).toEqual({
      roomId: 'room-1', startUtc: '2026-12-18T12:15:00Z', endUtc: '2026-12-18T14:15:00Z',
    });
  });

  it('never begins before nextStart when the selected range starts in the past', () => {
    const rooms = [createTestRooms()[0]];
    expect(StaySearch.findNextWindow(rooms, [], {
      startUtc: '2026-12-18T08:00:00Z', endUtc: '2026-12-18T10:00:00Z',
    }, '2026-12-18T09:07:00Z')).toEqual({
      roomId: 'room-1', startUtc: '2026-12-18T09:15:00Z', endUtc: '2026-12-18T11:15:00Z',
    });
  });

  it('reopens cancelled and omitted slots during the jump search', () => {
    const rooms = [createTestRooms()[0]];
    const reopened = createTestBooking({
      roomId: 'room-1', startUtc: selected.startUtc, endUtc: selected.endUtc,
      slots: [createTestSlot({
        startUtc: selected.startUtc, endUtc: selected.endUtc, status: 'Cancelled',
      })],
    });
    expect(StaySearch.findNextWindow(rooms, [reopened], selected, now)).toEqual({
      roomId: 'room-1', ...selected,
    });
  });

  it('returns null when no same-duration candidate ends within the 90-day horizon', () => {
    const rooms = [createTestRooms()[0]];
    const horizonNow = '2026-12-17T10:00:00Z';
    const occupiedThroughHorizon = busy(
      'room-1', '2026-12-17T00:00:00Z', '2027-03-18T00:00:00Z',
    );
    expect(StaySearch.findNextWindow(rooms, [occupiedThroughHorizon], {
      startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T12:00:00Z',
    }, horizonNow)).toBeNull();
  });
});
