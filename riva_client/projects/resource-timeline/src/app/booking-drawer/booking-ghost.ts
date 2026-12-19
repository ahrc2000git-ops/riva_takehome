// Sanitized live ghost range emitted by the drawer for rendering on the shared timeline geometry.
import type { BookingGhostState } from './booking-ghost-state';

export interface BookingGhost {
  roomId: string;
  startUtc: string;
  endUtc: string;
  state: Exclude<BookingGhostState, 'idle'>;
}
