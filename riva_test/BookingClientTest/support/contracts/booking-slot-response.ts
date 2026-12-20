// API UTC-day booking-slot DTO used for persistence, night cancellation, and privacy-safe occupancy checks.
export interface BookingSlotResponse {
  bookingSlotId: string;
  dateUtc: string;
  startUtc: string;
  endUtc: string;
  status: 'Upcoming' | 'InProgress' | 'Past' | 'Cancelled';
}
