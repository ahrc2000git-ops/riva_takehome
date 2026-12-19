// Pure BookingSlot-level half-open occupancy subtraction and deterministic suite accents.
import type { BookingResponse, RoomResponse } from 'booking-api';
import type { UtcInterval } from './utc-interval';

const MINIMUM_BOOKABLE_MS = 15 * 60 * 1000;
const ACCENTS = ['#a44e35', '#356554', '#8a6844', '#68608a', '#9a5b67', '#47717d'];

export class StayAvailability {
  /**
   * Clips, merges, and subtracts active child slots from one room's selected range.
   * Inputs: room ID, selected half-open UTC range, and unfiltered API bookings.
   * Output: ordered free windows of at least 15 minutes; parent spans never imply occupancy.
   */
  static openWindows(
    roomId: string,
    selected: UtcInterval,
    bookings: BookingResponse[],
  ): UtcInterval[] {
    const selectedStart = Date.parse(selected.startUtc);
    const selectedEnd = Date.parse(selected.endUtc);
    if (!Number.isFinite(selectedStart) || !Number.isFinite(selectedEnd) || selectedEnd <= selectedStart) {
      return [];
    }

    const occupied: UtcInterval[] = [];
    for (const booking of bookings) {
      if (booking.roomId !== roomId || booking.status === 'Cancelled') {
        continue;
      }
      for (const slot of booking.slots) {
        if (slot.status === 'Cancelled') {
          continue;
        }
        const slotStart = Date.parse(slot.startUtc);
        const slotEnd = Date.parse(slot.endUtc);
        if (!Number.isFinite(slotStart) || !Number.isFinite(slotEnd) || slotEnd <= slotStart) {
          continue;
        }
        if (slotStart < selectedEnd && selectedStart < slotEnd) {
          occupied.push({
            startUtc: StayAvailability.formatEpoch(Math.max(slotStart, selectedStart)),
            endUtc: StayAvailability.formatEpoch(Math.min(slotEnd, selectedEnd)),
          });
        }
      }
    }

    if (occupied.length === 0) {
      return [{ startUtc: selected.startUtc, endUtc: selected.endUtc }];
    }

    const merged = StayAvailability.mergeOccupied(occupied);
    const free: UtcInterval[] = [];
    let cursor = selectedStart;
    for (const busy of merged) {
      const busyStart = Date.parse(busy.startUtc);
      const busyEnd = Date.parse(busy.endUtc);
      if (busyStart - cursor >= MINIMUM_BOOKABLE_MS) {
        free.push({
          startUtc: StayAvailability.formatEpoch(cursor),
          endUtc: StayAvailability.formatEpoch(busyStart),
        });
      }
      cursor = Math.max(cursor, busyEnd);
    }
    if (selectedEnd - cursor >= MINIMUM_BOOKABLE_MS) {
      free.push({
        startUtc: StayAvailability.formatEpoch(cursor),
        endUtc: StayAvailability.formatEpoch(selectedEnd),
      });
    }
    return free;
  }

  /**
   * Chooses a stable visual accent from room identity, never filtered position or availability.
   * Inputs: API room and an ignored legacy position argument. Output: a nonempty CSS color.
   */
  static accentFor(room: RoomResponse, _position?: number): string {
    const identity = room.roomId || room.roomName;
    let hash = 2166136261;
    for (let index = 0; index < identity.length; index += 1) {
      hash ^= identity.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return ACCENTS[(hash >>> 0) % ACCENTS.length];
  }

  /**
   * Sorts and combines overlapping or endpoint-touching occupied intervals.
   * Inputs: clipped occupied windows. Output: ascending non-overlapping occupied windows.
   */
  private static mergeOccupied(intervals: UtcInterval[]): UtcInterval[] {
    const sorted = intervals
      .map((interval) => ({ ...interval }))
      .sort((left, right) => Date.parse(left.startUtc) - Date.parse(right.startUtc) ||
        Date.parse(left.endUtc) - Date.parse(right.endUtc));
    const merged: UtcInterval[] = [];
    for (const interval of sorted) {
      const previous = merged.at(-1);
      if (previous !== undefined && Date.parse(interval.startUtc) <= Date.parse(previous.endUtc)) {
        if (Date.parse(interval.endUtc) > Date.parse(previous.endUtc)) {
          previous.endUtc = interval.endUtc;
        }
      } else {
        merged.push(interval);
      }
    }
    return merged;
  }

  /**
   * Formats epoch bounds as explicit UTC ISO text without host-timezone conversion.
   * Inputs: finite epoch milliseconds. Output: YYYY-MM-DDTHH:mm:ssZ text.
   */
  private static formatEpoch(epoch: number): string {
    return new Date(epoch).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
}
