// Pure click/drag snapping, directional occupancy clamping, past rejection, and gesture-only tooltip logic.
import { UtcTimeHelper } from 'booking-api';
import type { TimelineSelectionInput } from './timeline-selection-input';
import type { TimelineSelectionProposal } from './timeline-selection-proposal';

const QUARTER_HOUR_MS = 15 * 60_000;
const HOUR_MS = 60 * 60_000;

export class TimelineSelection {
  /**
   * Proposes a valid open UTC range for a plain click or forward/reverse drag.
   * Inputs: room/day, actual now, raw gesture endpoints, and occupied intervals. Output: snapped proposal or null when unavailable.
   */
  static propose(input: TimelineSelectionInput): TimelineSelectionProposal | null {
    const anchor = Date.parse(input.anchorUtc);
    const release = Date.parse(input.releaseUtc);
    const now = Date.parse(input.nowUtc);
    if (![anchor, release, now].every(Number.isFinite) || anchor <= now && anchor === release) {
      return null;
    }

    const isClick = anchor === release;
    if (!isClick && Math.abs(release - anchor) < QUARTER_HOUR_MS) {
      return null;
    }

    const dayStart = Date.parse(`${input.dateUtc}T00:00:00Z`);
    const dayEnd = dayStart + 24 * HOUR_MS;
    const occupied = input.occupied
      .map((range) => ({ start: Date.parse(range.startUtc), end: Date.parse(range.endUtc) }))
      .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start);

    if (TimelineSelection.containsInstant(occupied, anchor)) {
      return null;
    }

    let start: number;
    let end: number;
    if (isClick) {
      start = UtcTimeHelper.snapToQuarterHour(anchor, 'ceil').getTime();
      end = start + HOUR_MS;
    } else {
      const earliestGestureInstant = Math.min(anchor, release);
      const latestGestureInstant = Math.max(anchor, release);
      start = UtcTimeHelper.snapToQuarterHour(earliestGestureInstant, 'floor').getTime();
      end = UtcTimeHelper.snapToQuarterHour(latestGestureInstant, 'ceil').getTime();
    }

    start = Math.max(dayStart, start);
    end = Math.min(dayEnd, end);
    const earliestFuture = TimelineSelection.earliestFutureQuarter(now);
    start = Math.max(start, earliestFuture);

    if (release >= anchor) {
      const nextOccupiedStart = occupied
        .filter((range) => range.start >= anchor && range.start < end)
        .reduce((nearest, range) => Math.min(nearest, range.start), end);
      end = Math.min(end, nextOccupiedStart);
    } else {
      const previousOccupiedEnd = occupied
        .filter((range) => range.end <= anchor && range.end > start)
        .reduce((nearest, range) => Math.max(nearest, range.end), start);
      start = Math.max(start, previousOccupiedEnd);
    }

    if (
      end - start < QUARTER_HOUR_MS ||
      start <= now ||
      start < dayStart ||
      end > dayEnd ||
      occupied.some((range) => start < range.end && range.start < end)
    ) {
      return null;
    }

    return {
      roomId: input.roomId,
      startUtc: UtcTimeHelper.formatUtc(start),
      endUtc: UtcTimeHelper.formatUtc(end),
    };
  }

  /**
   * Formats a snapped range only while a pointer gesture is active.
   * Inputs: optional range endpoints and active-gesture flag. Output: concise UTC tooltip or null at hover/focus/rest.
   */
  static tooltip(startUtc: string | null, endUtc: string | null, active: boolean): string | null {
    if (!active || startUtc === null || endUtc === null) {
      return null;
    }
    return `${startUtc.slice(11, 16)}–${endUtc.slice(11, 16)} UTC`;
  }

  /**
   * Tests half-open containment so an occupied start is blocked while its exclusive end remains clickable.
   * Inputs: normalized occupied ranges and an epoch instant. Output: true only for genuine interior containment.
   */
  private static containsInstant(occupied: Array<{ start: number; end: number }>, instant: number): boolean {
    return occupied.some((range) => instant >= range.start && instant < range.end);
  }

  /**
   * Finds the first quarter-hour strictly after actual now.
   * Inputs: current epoch milliseconds. Output: next valid future grid boundary.
   */
  private static earliestFutureQuarter(now: number): number {
    const ceiling = UtcTimeHelper.snapToQuarterHour(now, 'ceil').getTime();
    return ceiling === now ? ceiling + QUARTER_HOUR_MS : ceiling;
  }
}
