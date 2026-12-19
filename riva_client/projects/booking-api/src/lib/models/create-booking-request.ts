// Exact JSON body accepted by the booking creation endpoint.

export interface CreateBookingRequest {
  roomId: string;
  userId: string;
  startUtc: string;
  endUtc: string;
}
