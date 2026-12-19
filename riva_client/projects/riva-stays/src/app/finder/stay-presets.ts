// Pure dynamic UTC quick presets calculated exclusively from the caller-supplied current instant.
import { UtcTimeHelper } from 'booking-api';
import type { UtcInterval } from './utc-interval';

const QUARTER_HOUR_MS = 15 * 60 * 1000;
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

export class StayPresets {
  /**
   * Finds the first quarter-hour strictly after now, including when now is already aligned.
   * Inputs: deterministic current UTC instant. Output: a new aligned future Date.
   */
  static nextStart(nowUtc: Date | string | number): Date {
    const floor = UtcTimeHelper.snapToQuarterHour(nowUtc, 'floor');
    return new Date(floor.getTime() + QUARTER_HOUR_MS);
  }

  /**
   * Computes Tonight using today's 15:00 UTC check-in and tomorrow's 11:00 UTC checkout.
   * Inputs: deterministic now. Output: a future half-open UTC range that may begin after midnight.
   */
  static tonight(nowUtc: Date | string | number): UtcInterval {
    const now = new Date(nowUtc);
    const nextStart = StayPresets.nextStart(now);
    const todayCheckIn = Date.UTC(
      now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 15, 0, 0, 0,
    );
    const tomorrowCheckOut = Date.UTC(
      now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 11, 0, 0, 0,
    );
    return {
      startUtc: UtcTimeHelper.formatUtc(Math.max(nextStart.getTime(), todayCheckIn)),
      endUtc: UtcTimeHelper.formatUtc(tomorrowCheckOut),
    };
  }

  /**
   * Computes the earliest eligible Friday 15:00 through the following Sunday 11:00 UTC.
   * Inputs: deterministic now. Output: a two-night weekend range at or after nextStart.
   */
  static weekend(nowUtc: Date | string | number): UtcInterval {
    const now = new Date(nowUtc);
    const nextStart = StayPresets.nextStart(now).getTime();
    const daysUntilFriday = (5 - now.getUTCDay() + 7) % 7;
    let fridayCheckIn = Date.UTC(
      now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilFriday, 15, 0, 0, 0,
    );
    if (fridayCheckIn < nextStart) {
      fridayCheckIn += 7 * 24 * 60 * 60 * 1000;
    }
    const friday = new Date(fridayCheckIn);
    const sundayCheckOut = Date.UTC(
      friday.getUTCFullYear(), friday.getUTCMonth(), friday.getUTCDate() + 2, 11, 0, 0, 0,
    );
    return {
      startUtc: UtcTimeHelper.formatUtc(fridayCheckIn),
      endUtc: UtcTimeHelper.formatUtc(sundayCheckOut),
    };
  }

  /**
   * Computes a four-hour day-use range from the first strictly future quarter-hour.
   * Inputs: deterministic now. Output: an aligned four-hour UTC interval.
   */
  static dayUse(nowUtc: Date | string | number): UtcInterval {
    const start = StayPresets.nextStart(nowUtc).getTime();
    return {
      startUtc: UtcTimeHelper.formatUtc(start),
      endUtc: UtcTimeHelper.formatUtc(start + FOUR_HOURS_MS),
    };
  }
}
