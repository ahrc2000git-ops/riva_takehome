// API room and every bookable free UTC window displayed on its suite card.
import type { RoomResponse } from 'booking-api';
import type { UtcInterval } from './utc-interval';

export interface SuiteAvailability {
  room: RoomResponse;
  openWindows: UtcInterval[];
}
