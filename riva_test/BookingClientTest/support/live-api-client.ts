// Centralized real HTTP access to live rooms, users, occupancy, persistence, UI-created IDs, and tracked cleanup.
import { expect, type APIRequestContext, type APIResponse, type Response } from '@playwright/test';
import type { BookingResponse } from './contracts/booking-response';
import type { PagedResponse } from './contracts/paged-response';
import type { RoomResponse } from './contracts/room-response';
import type { UserResponse } from './contracts/user-response';
import type { UtcInterval } from './contracts/utc-interval';
import { BookingTracker } from './booking-tracker';

export class LiveApiClient {
  /**
   * Creates a live API facade sharing this test's created-resource registry.
   * Inputs: real API request context and per-test tracker. Output: typed endpoint helper with no mocks or routes.
   */
  constructor(
    private readonly request: APIRequestContext,
    readonly tracker: BookingTracker,
  ) {}

  /** Fetches exactly the required full room page. Inputs: none. Output: unmodified API pagination envelope. */
  async rooms(): Promise<PagedResponse<RoomResponse>> {
    return this.readJson(await this.request.get('/v1/rooms?page=1&pageSize=50'));
  }

  /** Fetches every active user. Inputs: none. Output: unmodified API user array. */
  async users(): Promise<UserResponse[]> {
    return this.readJson(await this.request.get('/v1/users'));
  }

  /** Reads all active bookings for collision-aware dynamic fixture selection. Inputs: none. Output: active booking array. */
  async activeBookings(): Promise<BookingResponse[]> {
    return this.readJson(await this.request.get('/v1/bookings'));
  }

  /** Reads all elapsed booking slots for collision-aware historical fixture selection. Inputs: none. Output: past booking array. */
  async pastBookings(): Promise<BookingResponse[]> {
    return this.readJson(await this.request.get('/v1/bookings/past'));
  }

  /** Reads one parent regardless of lifecycle for persistence and cancellation proof. Inputs: booking GUID. Output: complete booking DTO. */
  async booking(bookingId: string): Promise<BookingResponse> {
    return this.readJson(await this.request.get(`/v1/bookings/${encodeURIComponent(bookingId)}`));
  }

  /**
   * Creates only an explicitly identified occupancy fixture through the real API and tracks it immediately.
   * Inputs: API room/user IDs and exact future UTC range. Output: persisted 201 booking DTO.
   */
  async createOccupancyFixture(roomId: string, userId: string, range: UtcInterval): Promise<BookingResponse> {
    const response = await this.request.post('/v1/bookings', {
      data: { roomId, userId, startUtc: range.startUtc, endUtc: range.endUtc },
    });
    const booking = await this.readJson<BookingResponse>(response, 201);
    this.tracker.track(booking.bookingId);
    return booking;
  }

  /**
   * Captures a UI-driven 201 response and registers its ID before returning control to scenario assertions.
   * Inputs: browser POST /v1/bookings response. Output: created booking DTO tracked for failure-safe teardown.
   */
  async captureUiCreation(response: Response): Promise<BookingResponse> {
    expect(response.status(), `Expected real UI creation at ${response.url()}`).toBe(201);
    const booking = await response.json() as BookingResponse;
    this.tracker.track(booking.bookingId);
    return booking;
  }

  /** Cancels only resources tracked by this test. Inputs: none. Output: idempotent best-effort parent cleanup. */
  async cleanup(): Promise<void> {
    await this.tracker.cancelAll(this.request);
  }

  /**
   * Validates a real HTTP status and deserializes its JSON body with useful failure text.
   * Inputs: API response and optional expected status. Output: typed JSON body, never a fabricated response.
   */
  private async readJson<T>(response: APIResponse, expectedStatus = 200): Promise<T> {
    const body = await response.text();
    expect(response.status(), `API ${response.url()} returned ${body}`).toBe(expectedStatus);
    return JSON.parse(body) as T;
  }
}
