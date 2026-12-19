// Reusable API-shaped DTO factories; fixed values exist only in tests, never in production services.
import type {
  BookingResponse,
  BookingSlotResponse,
  BookingStatus,
  RoomResponse,
  UserResponse,
} from 'booking-api';

/**
 * Creates deterministic active users in API order.
 * Inputs: none. Output: three independent user response objects.
 */
export function createTestUsers(): UserResponse[] {
  return [
    { userId: 'user-1', name: 'Ada' },
    { userId: 'user-2', name: 'Grace' },
    { userId: 'user-3', name: 'Linus' },
  ];
}

/**
 * Creates deterministic room DTOs for HTTP unwrapping assertions.
 * Inputs: none. Output: two independent room response objects.
 */
export function createTestRooms(): RoomResponse[] {
  return [
    { roomId: 'room-1', roomName: 'North' },
    { roomId: 'room-2', roomName: 'South' },
  ];
}

/**
 * Creates a booking slot with explicit timestamps and overridable DTO fields.
 * Inputs: optional partial slot overrides. Output: one API-shaped booking slot.
 */
export function createTestSlot(overrides: Partial<BookingSlotResponse> = {}): BookingSlotResponse {
  return {
    bookingSlotId: 'slot-1',
    dateUtc: '2026-12-17',
    startUtc: '2026-12-17T10:00:00Z',
    endUtc: '2026-12-17T11:00:00Z',
    status: 'Upcoming',
    ...overrides,
  };
}

/**
 * Creates a parent booking and child slot with optional DTO overrides.
 * Inputs: optional partial booking overrides and optional initial lifecycle status. Output: one booking response.
 */
export function createTestBooking(
  overrides: Partial<BookingResponse> = {},
  status: BookingStatus = 'Upcoming',
): BookingResponse {
  return {
    bookingId: 'booking-1',
    roomId: 'room-1',
    roomName: 'North',
    bookedByUserId: 'user-1',
    bookedByUserName: 'Ada',
    startUtc: '2026-12-17T10:00:00Z',
    endUtc: '2026-12-17T11:00:00Z',
    createdAtUtc: '2026-12-01T09:00:00Z',
    status,
    slots: [createTestSlot({ status })],
    ...overrides,
  };
}
