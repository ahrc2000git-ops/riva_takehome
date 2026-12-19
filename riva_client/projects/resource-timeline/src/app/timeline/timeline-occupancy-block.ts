// Privacy-safe occupancy block projected from an API parent booking and one non-cancelled UTC-day slot.
import type { BookingResponse, BookingSlotResponse } from 'booking-api';

export interface TimelineOccupancyBlock {
  booking: BookingResponse;
  selectedSlot: BookingSlotResponse;
  owned: boolean;
  text: string;
  title: string;
  ariaLabel: string;
  canCancel: boolean;
  startUtc: string;
  endUtc: string;
  dayNumber: number;
  dayCount: number;
}
