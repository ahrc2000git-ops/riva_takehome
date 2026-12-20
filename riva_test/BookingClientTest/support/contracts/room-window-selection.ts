// Collision-checked dynamic window and its API-selected room or rooms for one isolated E2E scenario.
import type { RoomResponse } from './room-response';
import type { UtcInterval } from './utc-interval';

export interface RoomWindowSelection {
  rooms: RoomResponse[];
  range: UtcInterval;
}
