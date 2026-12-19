// Public JSON contract for one UTC calendar-day occupancy slice of a booking.
import type { BookingStatus } from './booking-status';

export interface BookingSlotResponse {
  bookingSlotId: string;
  dateUtc: string;
  startUtc: string;
  endUtc: string;
  status: BookingStatus;
}
