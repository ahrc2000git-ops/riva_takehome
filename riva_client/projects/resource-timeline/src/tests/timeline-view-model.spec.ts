// Verifies API-only room projection, UTC ruler/Now/past presentation, and privacy-safe occupancy view models.
import { describe, expect, it } from 'vitest';
import type { BookingResponse } from 'booking-api';
import { createTestBooking, createTestRooms, createTestSlot } from '../../../booking-api/src/testing/booking-fixtures';
import { TimelineViewModel } from '../app/timeline/timeline-view-model';

const NOW = '2026-12-17T12:07:44Z';

describe('TimelineViewModel rooms and ruler', () => {
  it('deduplicates API rooms by roomId, preserves first-seen order, and adds no fallback rooms', () => {
    const [north, south] = createTestRooms();
    const rooms = TimelineViewModel.filterRooms([
      north,
      { ...south },
      { ...north, roomName: 'Duplicate API row must not render' },
    ]);

    expect(rooms).toEqual([north, south]);
    expect(rooms.map((room) => room.roomId)).toEqual(['room-1', 'room-2']);
    expect(TimelineViewModel.filterRooms([])).toEqual([]);
  });

  it('uses a trimmed case-insensitive room-name search without duplicating rows', () => {
    const [north, south] = createTestRooms();
    expect(TimelineViewModel.filterRooms([north, south, north], '  nOrTh ')).toEqual([north]);
    expect(TimelineViewModel.filterRooms([north, south], 'missing')).toEqual([]);
    expect(TimelineViewModel.filterRooms([north, south], '')).toEqual([north, south]);
  });

  it('returns exactly 00:00 through 24:00 and only subtle unlabeled half-hour ticks', () => {
    const labels = TimelineViewModel.hourlyLabels();
    expect(labels).toHaveLength(25);
    expect(labels).toEqual([
      ...Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`),
      '24:00',
    ]);
    expect(TimelineViewModel.halfHourTicks()).toEqual(
      Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:30`),
    );
  });

  it('floors the Now marker to a quarter hour but shades elapsed time through actual now', () => {
    const marker = TimelineViewModel.nowMarker(NOW, '2026-12-17', 2400);
    expect(marker).toEqual({
      label: 'Now (UTC)',
      timeUtc: '2026-12-17T12:00:00Z',
      left: 1200,
    });
    expect(TimelineViewModel.pastShadeWidth(NOW, '2026-12-17', 2400)).toBeCloseTo(
      ((12 * 60 + 7 + 44 / 60) / 1440) * 2400,
      8,
    );
  });

  it('omits the marker and past shading on future dates and fully shades elapsed dates', () => {
    expect(TimelineViewModel.nowMarker(NOW, '2026-12-18', 2400)).toBeNull();
    expect(TimelineViewModel.pastShadeWidth(NOW, '2026-12-18', 2400)).toBe(0);
    expect(TimelineViewModel.nowMarker(NOW, '2026-12-16', 2400)).toBeNull();
    expect(TimelineViewModel.pastShadeWidth(NOW, '2026-12-16', 2400)).toBe(2400);
  });
});

describe('TimelineViewModel occupancy, ownership, and multi-day projection', () => {
  it('reverses owned details and anonymous Occupied presentation without losing coverage', () => {
    const booking = createTestBooking({
      bookedByUserId: 'user-2',
      bookedByUserName: 'Private Grace',
      startUtc: '2026-12-17T13:00:00Z',
      endUtc: '2026-12-17T14:30:00Z',
      slots: [createTestSlot({
        startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:30:00Z',
      })],
    });

    const anonymous = TimelineViewModel.projectOccupancy([booking], 'user-1', '2026-12-17', NOW)[0];
    expect(anonymous.owned).toBe(false);
    expect(anonymous.text).toBe('Occupied');
    expect(anonymous.title).toBe('Occupied');
    expect(anonymous.ariaLabel).toBe('Occupied');
    expect(anonymous.canCancel).toBe(false);
    expect(`${anonymous.text} ${anonymous.title} ${anonymous.ariaLabel}`).not.toMatch(/user-2|Private Grace|bookedBy/i);

    const owned = TimelineViewModel.projectOccupancy([booking], 'user-2', '2026-12-17', NOW)[0];
    expect(owned.owned).toBe(true);
    expect(owned.text).toContain('13:00');
    expect(owned.text).toContain('14:30');
    expect(owned.canCancel).toBe(true);
    expect(owned.startUtc).toBe(anonymous.startUtc);
    expect(owned.endUtc).toBe(anonymous.endUtc);
  });

  it('derives Day X/Y from the parent UTC range even when the API returns one date-filtered slot', () => {
    const booking = createTestBooking({
      startUtc: '2026-12-16T22:00:00Z',
      endUtc: '2026-12-19T02:00:00Z',
      slots: [createTestSlot({
        bookingSlotId: 'middle-day',
        dateUtc: '2026-12-18',
        startUtc: '2026-12-18T00:00:00Z',
        endUtc: '2026-12-19T00:00:00Z',
      })],
    });

    const blocks = TimelineViewModel.projectOccupancy([booking], 'user-1', '2026-12-18', NOW);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].dayNumber).toBe(3);
    expect(blocks[0].dayCount).toBe(4);
    expect(blocks[0].text).toContain('Day 3/4');
    expect(blocks[0].text).toContain('00:00');
    expect(blocks[0].text).toContain('24:00');
  });

  it('blocks every active covered day but ignores cancelled slots', () => {
    const active = createTestSlot({
      bookingSlotId: 'active', dateUtc: '2026-12-17',
      startUtc: '2026-12-17T00:00:00Z', endUtc: '2026-12-18T00:00:00Z',
    });
    const cancelled = createTestSlot({
      bookingSlotId: 'cancelled', dateUtc: '2026-12-18', status: 'Cancelled',
      startUtc: '2026-12-18T00:00:00Z', endUtc: '2026-12-19T00:00:00Z',
    });
    const booking = createTestBooking({
      startUtc: active.startUtc, endUtc: cancelled.endUtc, slots: [active, cancelled],
    });

    expect(TimelineViewModel.projectOccupancy([booking], 'user-1', '2026-12-17', NOW)).toHaveLength(1);
    expect(TimelineViewModel.projectOccupancy([booking], 'user-1', '2026-12-18', NOW)).toEqual([]);
  });

  it.each([
    ['Upcoming', '2026-12-17T13:00:00Z', '2026-12-17T14:00:00Z', true],
    ['Upcoming', '2026-12-17T12:07:44Z', '2026-12-17T14:00:00Z', false],
    ['InProgress', '2026-12-17T11:00:00Z', '2026-12-17T14:00:00Z', false],
    ['Past', '2026-12-17T10:00:00Z', '2026-12-17T11:00:00Z', false],
    ['Cancelled', '2026-12-17T13:00:00Z', '2026-12-17T14:00:00Z', false],
  ] as const)('allows cancellation only for an owned unstarted segment: %s %s', (
    status,
    startUtc,
    endUtc,
    expected,
  ) => {
    const booking: BookingResponse = createTestBooking({
      startUtc, endUtc, slots: [createTestSlot({ startUtc, endUtc, status })],
    }, status);
    const block = TimelineViewModel.projectOccupancy([booking], 'user-1', '2026-12-17', NOW)[0];
    expect(block?.canCancel ?? false).toBe(expected);
  });
});
