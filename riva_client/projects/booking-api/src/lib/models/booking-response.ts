// Public JSON contract for a booking and its UTC day slots.
import type { BookingSlotResponse } from './booking-slot-response';
import type { BookingStatus } from './booking-status';

export interface BookingResponse {
  bookingId: string;
  roomId: string;
  roomName: string;
  bookedByUserId: string;
  bookedByUserName: string;
  startUtc: string;
  endUtc: string;
  createdAtUtc: string;
  status: BookingStatus;
  slots: BookingSlotResponse[];
}
