// Pure API-room, UTC ruler, elapsed-time, lifecycle, and privacy-safe occupancy view-model operations.
import { UtcTimeHelper } from 'booking-api';
import type { BookingResponse, BookingSlotResponse, BookingStatus, RoomResponse } from 'booking-api';
import { TimelineGeometry } from './timeline-geometry';
import type { TimelineNowMarker } from './timeline-now-marker';
import type { TimelineOccupancyBlock } from './timeline-occupancy-block';

const DAY_MS = 24 * 60 * 60_000;

export class TimelineViewModel {
  /**
   * Deduplicates API rooms by first-seen roomId and optionally applies a trimmed case-insensitive name search.
   * Inputs: API room response and optional search text. Output: unique matching rooms without fallback entries.
   */
  static filterRooms(rooms: RoomResponse[], search = ''): RoomResponse[] {
    const query = search.trim().toLocaleLowerCase();
    const seen = new Set<string>();
    const result: RoomResponse[] = [];
    for (const room of rooms) {
      if (seen.has(room.roomId)) {
        continue;
      }
      seen.add(room.roomId);
      if (query.length === 0 || room.roomName.toLocaleLowerCase().includes(query)) {
        result.push(room);
      }
    }
    return result;
  }

  /**
   * Builds all hourly ruler labels including the exclusive terminal midnight.
   * Inputs: none. Output: exactly 00:00 through 24:00.
   */
  static hourlyLabels(): string[] {
    return [
      ...Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`),
      '24:00',
    ];
  }

  /**
   * Builds subtle unlabeled half-hour ruler ticks.
   * Inputs: none. Output: 24 values from 00:30 through 23:30.
   */
  static halfHourTicks(): string[] {
    return Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:30`);
  }

  /**
   * Floors actual now for the stable current-day Now marker.
   * Inputs: actual now, selected UTC date, and canvas width. Output: marker position/text or null on another date.
   */
  static nowMarker(nowUtc: string, selectedDateUtc: string, canvasWidth: number): TimelineNowMarker | null {
    const marker = UtcTimeHelper.floorNowToQuarterHour(nowUtc);
    const timeUtc = UtcTimeHelper.formatUtc(marker);
    if (timeUtc.slice(0, 10) !== selectedDateUtc) {
      return null;
    }
    return {
      label: 'Now (UTC)',
      timeUtc,
      left: TimelineGeometry.utcToOffset(selectedDateUtc, timeUtc, canvasWidth),
    };
  }

  /**
   * Shades elapsed time through actual now rather than the floored marker.
   * Inputs: actual now, selected UTC date, and canvas width. Output: clamped elapsed pixel width.
   */
  static pastShadeWidth(nowUtc: string, selectedDateUtc: string, canvasWidth: number): number {
    const now = Date.parse(nowUtc);
    const dayStart = Date.parse(`${selectedDateUtc}T00:00:00Z`);
    if (now <= dayStart) {
      return 0;
    }
    if (now >= dayStart + DAY_MS) {
      return canvasWidth;
    }
    return TimelineGeometry.minuteToOffset((now - dayStart) / 60_000, canvasWidth);
  }

  /**
   * Projects non-cancelled API slots onto one visible UTC day with ownership-safe text and cancellation rules.
   * Inputs: all active bookings, active user ID, visible date, and actual now. Output: intersecting privacy-safe blocks.
   */
  static projectOccupancy(
    bookings: BookingResponse[],
    activeUserId: string,
    selectedDateUtc: string,
    nowUtc: string,
  ): TimelineOccupancyBlock[] {
    const blocks: TimelineOccupancyBlock[] = [];
    const dayStart = Date.parse(`${selectedDateUtc}T00:00:00Z`);
    const dayEnd = dayStart + DAY_MS;

    for (const booking of bookings) {
      if (booking.status === 'Cancelled') {
        continue;
      }
      const owned = booking.bookedByUserId === activeUserId;
      const parentDays = UtcTimeHelper.projectToUtcDaySlots(booking.startUtc, booking.endUtc);
      for (const slot of booking.slots) {
        if (slot.status === 'Cancelled') {
          continue;
        }
        const slotStart = Date.parse(slot.startUtc);
        const slotEnd = Date.parse(slot.endUtc);
        const visibleStart = Math.max(dayStart, slotStart);
        const visibleEnd = Math.min(dayEnd, slotEnd);
        if (visibleEnd <= visibleStart) {
          continue;
        }

        const startUtc = UtcTimeHelper.formatUtc(visibleStart);
        const endUtc = UtcTimeHelper.formatUtc(visibleEnd);
        const dayNumber = Math.max(1, parentDays.findIndex((day) => day.dateUtc === selectedDateUtc) + 1);
        const dayCount = parentDays.length;
        const rangeText = `${TimelineViewModel.displayTime(startUtc, selectedDateUtc, false)}–` +
          `${TimelineViewModel.displayTime(endUtc, selectedDateUtc, true)} UTC`;
        const multiDayText = dayCount > 1 ? `Day ${dayNumber}/${dayCount} · ` : '';
        const lifecycle = TimelineViewModel.lifecycle(slot.status, slot.startUtc, slot.endUtc, nowUtc);
        const text = owned ? `${multiDayText}${rangeText}` : 'Occupied';
        const canCancel = owned && lifecycle === 'Upcoming';
        blocks.push({
          booking,
          selectedSlot: slot,
          owned,
          text,
          title: owned ? `${booking.roomName} · ${text}` : 'Occupied',
          ariaLabel: owned ? `${booking.roomName}, ${text}${canCancel ? ', cancellation available' : ''}` : 'Occupied',
          canCancel,
          startUtc,
          endUtc,
          dayNumber,
          dayCount,
        });
      }
    }
    return blocks;
  }

  /**
   * Derives lifecycle from explicit now with Cancelled precedence and half-open time boundaries.
   * Inputs: API status, range endpoints, and actual now. Output: Past, InProgress, Upcoming, or Cancelled.
   */
  static lifecycle(
    status: BookingStatus,
    startUtc: string,
    endUtc: string,
    nowUtc: string,
  ): BookingStatus {
    if (status === 'Cancelled') {
      return 'Cancelled';
    }
    const now = Date.parse(nowUtc);
    if (Date.parse(startUtc) > now) {
      return 'Upcoming';
    }
    if (Date.parse(endUtc) <= now) {
      return 'Past';
    }
    return 'InProgress';
  }

  /**
   * Determines whether a slot can be cancelled independently of stale API lifecycle labels.
   * Inputs: slot and actual now. Output: true only for a genuinely unstarted non-cancelled day.
   */
  static isUnstarted(slot: BookingSlotResponse, nowUtc: string): boolean {
    return TimelineViewModel.lifecycle(slot.status, slot.startUtc, slot.endUtc, nowUtc) === 'Upcoming';
  }

  /**
   * Formats a segment clock label, rendering next-midnight as the visible day's terminal 24:00.
   * Inputs: exact timestamp, visible date, and whether this is an end boundary. Output: HH:mm label.
   */
  private static displayTime(valueUtc: string, selectedDateUtc: string, isEnd: boolean): string {
    if (isEnd && valueUtc.slice(0, 10) !== selectedDateUtc && valueUtc.slice(11, 16) === '00:00') {
      return '24:00';
    }
    return valueUtc.slice(11, 16);
  }
}
