// Deterministic slot-level availability tests for clipping, merging, subtraction, reopened nights, and stable accents.
import { describe, expect, it } from 'vitest';
import type { BookingResponse, BookingSlotResponse } from 'booking-api';
import {
  createTestBooking,
  createTestRooms,
  createTestSlot,
} from '../../../booking-api/src/testing/booking-fixtures';
import { StayAvailability } from '../app/finder/stay-availability';
import type { UtcInterval } from '../app/finder/utc-interval';

const SELECTED: UtcInterval = {
  startUtc: '2026-12-18T10:00:00Z',
  endUtc: '2026-12-18T14:00:00Z',
};

/** Creates an API booking containing only the supplied occupancy slots. Inputs: room, parent range, and slots. Output: booking DTO. */
function bookingWithSlots(
  roomId: string,
  startUtc: string,
  endUtc: string,
  slots: BookingSlotResponse[],
): BookingResponse {
  return createTestBooking({ roomId, startUtc, endUtc, slots });
}

/** Creates one active child slot without deriving occupancy from the parent range. Inputs: UTC bounds and optional overrides. Output: slot DTO. */
function occupiedSlot(startUtc: string, endUtc: string, overrides: Partial<BookingSlotResponse> = {}): BookingSlotResponse {
  return createTestSlot({ startUtc, endUtc, dateUtc: startUtc.slice(0, 10), ...overrides });
}

/** Calculates open windows for room-1 using the shared API fixtures. Inputs: selected range and bookings. Output: UTC intervals. */
function openWindows(bookings: BookingResponse[], selected: UtcInterval = SELECTED): UtcInterval[] {
  return StayAvailability.openWindows('room-1', selected, bookings);
}

describe('StayAvailability', () => {
  it('returns the complete selected half-open range when the room has no occupancy', () => {
    expect(openWindows([])).toEqual([SELECTED]);
    const otherRoom = bookingWithSlots('room-2', SELECTED.startUtc, SELECTED.endUtc, [
      occupiedSlot(SELECTED.startUtc, SELECTED.endUtc),
    ]);
    expect(openWindows([otherRoom])).toEqual([SELECTED]);
  });

  it('subtracts partial occupancy and returns every ordered remaining open window', () => {
    const booking = bookingWithSlots('room-1', SELECTED.startUtc, SELECTED.endUtc, [
      occupiedSlot('2026-12-18T11:00:00Z', '2026-12-18T12:00:00Z'),
    ]);
    expect(openWindows([booking])).toEqual([
      { startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T11:00:00Z' },
      { startUtc: '2026-12-18T12:00:00Z', endUtc: '2026-12-18T14:00:00Z' },
    ]);
  });

  it('omits a room range with no positive free interval', () => {
    const booking = bookingWithSlots('room-1', SELECTED.startUtc, SELECTED.endUtc, [
      occupiedSlot(SELECTED.startUtc, SELECTED.endUtc),
    ]);
    expect(openWindows([booking])).toEqual([]);
  });

  it('clips busy slots to the selected range instead of extending them', () => {
    const booking = bookingWithSlots('room-1', '2026-12-18T09:00:00Z', '2026-12-18T15:00:00Z', [
      occupiedSlot('2026-12-18T09:00:00Z', '2026-12-18T10:30:00Z'),
      occupiedSlot('2026-12-18T13:30:00Z', '2026-12-18T15:00:00Z'),
    ]);
    expect(openWindows([booking])).toEqual([
      { startUtc: '2026-12-18T10:30:00Z', endUtc: '2026-12-18T13:30:00Z' },
    ]);
  });

  it('merges overlapping and touching occupied slots before subtraction', () => {
    const booking = bookingWithSlots('room-1', SELECTED.startUtc, SELECTED.endUtc, [
      occupiedSlot('2026-12-18T10:45:00Z', '2026-12-18T11:15:00Z'),
      occupiedSlot('2026-12-18T11:00:00Z', '2026-12-18T11:30:00Z'),
      occupiedSlot('2026-12-18T10:30:00Z', '2026-12-18T11:00:00Z'),
    ]);
    expect(openWindows([booking])).toEqual([
      { startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T10:30:00Z' },
      { startUtc: '2026-12-18T11:30:00Z', endUtc: '2026-12-18T14:00:00Z' },
    ]);
  });

  it('uses half-open overlap so endpoint-touching occupancy does not block the range', () => {
    const booking = bookingWithSlots('room-1', '2026-12-18T09:00:00Z', '2026-12-18T15:00:00Z', [
      occupiedSlot('2026-12-18T09:00:00Z', '2026-12-18T10:00:00Z'),
      occupiedSlot('2026-12-18T14:00:00Z', '2026-12-18T15:00:00Z'),
    ]);
    expect(openWindows([booking])).toEqual([SELECTED]);
  });

  it('keeps an exactly 15-minute gap but discards a positive sub-15-minute gap', () => {
    const exact = bookingWithSlots('room-1', SELECTED.startUtc, SELECTED.endUtc, [
      occupiedSlot('2026-12-18T10:00:00Z', '2026-12-18T11:45:00Z'),
      occupiedSlot('2026-12-18T12:00:00Z', '2026-12-18T14:00:00Z'),
    ]);
    expect(openWindows([exact])).toEqual([
      { startUtc: '2026-12-18T11:45:00Z', endUtc: '2026-12-18T12:00:00Z' },
    ]);

    const tiny = bookingWithSlots('room-1', SELECTED.startUtc, SELECTED.endUtc, [
      occupiedSlot('2026-12-18T10:00:00Z', '2026-12-18T11:45:00Z'),
      occupiedSlot('2026-12-18T11:50:00Z', '2026-12-18T14:00:00Z'),
    ]);
    expect(openWindows([tiny])).toEqual([]);
  });

  it('ignores a cancelled parent and all of its returned slots', () => {
    const cancelled = createTestBooking({
      roomId: 'room-1', startUtc: SELECTED.startUtc, endUtc: SELECTED.endUtc,
      slots: [occupiedSlot(SELECTED.startUtc, SELECTED.endUtc, { status: 'Cancelled' })],
    }, 'Cancelled');
    expect(openWindows([cancelled])).toEqual([SELECTED]);
  });

  it('reopens a cancelled returned night even though the parent spans the full stay', () => {
    const startUtc = '2026-12-18T00:00:00Z';
    const endUtc = '2026-12-20T00:00:00Z';
    const booking = bookingWithSlots('room-1', startUtc, endUtc, [
      occupiedSlot('2026-12-18T00:00:00Z', '2026-12-19T00:00:00Z'),
      occupiedSlot('2026-12-19T00:00:00Z', '2026-12-20T00:00:00Z', {
        bookingSlotId: 'cancelled-night', status: 'Cancelled',
      }),
    ]);
    expect(openWindows([booking], { startUtc, endUtc })).toEqual([
      { startUtc: '2026-12-19T00:00:00Z', endUtc: '2026-12-20T00:00:00Z' },
    ]);
  });

  it('reopens a cancelled night omitted by the API rather than filling the parent continuous range', () => {
    const startUtc = '2026-12-18T00:00:00Z';
    const endUtc = '2026-12-20T00:00:00Z';
    const booking = bookingWithSlots('room-1', startUtc, endUtc, [
      occupiedSlot('2026-12-18T00:00:00Z', '2026-12-19T00:00:00Z'),
    ]);
    expect(openWindows([booking], { startUtc, endUtc })).toEqual([
      { startUtc: '2026-12-19T00:00:00Z', endUtc: '2026-12-20T00:00:00Z' },
    ]);
  });

  it('derives a stable nonempty accent from room identity independent of card order and availability', () => {
    const [north, south] = createTestRooms();
    const original = StayAvailability.accentFor(north);
    expect(original).not.toBe('');
    expect(StayAvailability.accentFor({ ...north })).toBe(original);
    expect(StayAvailability.accentFor(north, 0)).toBe(StayAvailability.accentFor(north, 99));
    expect([south, north].map((room) => StayAvailability.accentFor(room))).toEqual([
      StayAvailability.accentFor(south), original,
    ]);
    expect(StayAvailability.accentFor({ roomId: '', roomName: north.roomName })).toBe(
      StayAvailability.accentFor({ roomId: '', roomName: north.roomName }),
    );
  });
});
