// API parent-booking DTO used for real creation responses, persistence reads, and isolated teardown.
import type { BookingSlotResponse } from './booking-slot-response';

export interface BookingResponse {
  bookingId: string;
  roomId: string;
  roomName: string;
  bookedByUserId: string;
  bookedByUserName: string;
  startUtc: string;
  endUtc: string;
  createdAtUtc: string;
  status: 'Upcoming' | 'InProgress' | 'Past' | 'Cancelled';
  slots: BookingSlotResponse[];
}
