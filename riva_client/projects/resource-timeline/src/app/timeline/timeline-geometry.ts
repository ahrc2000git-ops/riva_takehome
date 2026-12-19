// Linear UTC-day geometry shared by the ruler, tracks, occupancy, selection, marker, and ghost.
import { UtcTimeHelper } from 'booking-api';
import type { TimelineZoom } from './timeline-zoom';

const MINUTES_PER_DAY = 24 * 60;

export class TimelineGeometry {
  /**
   * Calculates the 24-hour canvas width for the selected zoom.
   * Inputs: available viewport width and Slider or Fit 24h mode. Output: a nonnegative canvas width in pixels.
   */
  static canvasWidth(viewportWidth: number, zoom: TimelineZoom): number {
    const viewport = Math.max(0, viewportWidth);
    return zoom === 'Slider' ? viewport * 3 : viewport;
  }

  /**
   * Maps a minute in the UTC day onto the shared horizontal canvas.
   * Inputs: minute from 00:00 through exclusive 24:00 and canvas width. Output: clamped pixel offset.
   */
  static minuteToOffset(minute: number, canvasWidth: number): number {
    const boundedMinute = Math.min(MINUTES_PER_DAY, Math.max(0, minute));
    return boundedMinute / MINUTES_PER_DAY * Math.max(0, canvasWidth);
  }

  /**
   * Maps an exact UTC instant onto the selected day's canvas, including the exclusive next-midnight endpoint.
   * Inputs: selected YYYY-MM-DD date, UTC timestamp, and canvas width. Output: clamped pixel offset.
   */
  static utcToOffset(dateUtc: string, valueUtc: string, canvasWidth: number): number {
    const dayStart = Date.parse(`${dateUtc}T00:00:00Z`);
    const value = Date.parse(valueUtc);
    if (!Number.isFinite(dayStart) || !Number.isFinite(value)) {
      return 0;
    }
    return TimelineGeometry.minuteToOffset((value - dayStart) / 60_000, canvasWidth);
  }

  /**
   * Converts a pointer offset into a snapped 15-minute UTC timestamp within the selected day.
   * Inputs: selected UTC date, horizontal pointer offset, and canvas width. Output: exact minute-only uppercase-Z timestamp.
   */
  static offsetToUtc(dateUtc: string, offset: number, canvasWidth: number): string {
    const width = Math.max(0, canvasWidth);
    const boundedOffset = Math.min(width, Math.max(0, Number.isFinite(offset) ? offset : 0));
    const dayStart = Date.parse(`${dateUtc}T00:00:00Z`);
    const rawInstant = dayStart + (width === 0 ? 0 : boundedOffset / width * MINUTES_PER_DAY * 60_000);
    const snapped = UtcTimeHelper.snapToQuarterHour(rawInstant, 'nearest').getTime();
    const boundedInstant = Math.min(dayStart + MINUTES_PER_DAY * 60_000, Math.max(dayStart, snapped));
    return UtcTimeHelper.formatUtc(boundedInstant);
  }

  /**
   * Restricts scrubber and pan movement to the one shared horizontal scroll range.
   * Inputs: proposed scroll offset, viewport width, and canvas width. Output: bounded scroll offset.
   */
  static clampScroll(offset: number, viewportWidth: number, canvasWidth: number): number {
    const maximum = Math.max(0, canvasWidth - viewportWidth);
    const proposed = Number.isFinite(offset) ? offset : 0;
    return Math.min(maximum, Math.max(0, proposed));
  }
}
