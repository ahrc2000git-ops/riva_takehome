// Describes the successfully deleted parent booking or individual UTC day slot.

export interface BookingCancellationResult {
  scope: 'booking' | 'slot';
  bookingId: string;
  slotId: string | null;
}
