// Exercises direct absolute bookings HTTP routes, safe encoding, exact DTOs, base-url overrides, and empty DELETE responses.
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_URL, BookingsApiService } from 'booking-api';
import type { CreateBookingRequest } from 'booking-api';
import { createTestBooking } from '../testing/booking-fixtures';
import { configureHttpTesting } from '../testing/http-testing';

/**
 * Asserts the request URL path and exact decoded query entries without depending on query serialization order.
 * Inputs: the matched request, expected path, and expected entries. Output: Vitest assertions on method-agnostic URL data.
 */
function expectPathAndQuery(
  request: TestRequest,
  path: string,
  query: Record<string, string>,
): void {
  expect(request.request.url).toBe(path);
  expect(request.request.params.keys().sort()).toEqual(Object.keys(query).sort());
  for (const [key, value] of Object.entries(query)) {
    expect(request.request.params.get(key)).toBe(value);
  }
}

describe('BookingsApiService', () => {
  let service: BookingsApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    configureHttpTesting();
    service = TestBed.inject(BookingsApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('gets active bookings with both optional filters omitted and no blank query keys', async () => {
    const result = firstValueFrom(service.getActiveBookings());
    const request = http.expectOne('http://localhost:5050/v1/bookings');
    expect(request.request.method).toBe('GET');
    expectPathAndQuery(request, 'http://localhost:5050/v1/bookings', {});
    request.flush([]);
    await expect(result).resolves.toEqual([]);
  });

  it('applies active date and roomId filters independently and preserves exact values', async () => {
    const byDate = firstValueFrom(service.getActiveBookings('2026-12-17'));
    const dateRequest = http.expectOne((candidate) => candidate.url === 'http://localhost:5050/v1/bookings');
    expectPathAndQuery(dateRequest, 'http://localhost:5050/v1/bookings', { date: '2026-12-17' });
    dateRequest.flush([]);
    await byDate;

    const byRoom = firstValueFrom(service.getActiveBookings(undefined, 'room / 1'));
    const roomRequest = http.expectOne((candidate) => candidate.url === 'http://localhost:5050/v1/bookings');
    expectPathAndQuery(roomRequest, 'http://localhost:5050/v1/bookings', { roomId: 'room / 1' });
    roomRequest.flush([]);
    await byRoom;

    const combined = firstValueFrom(service.getActiveBookings('2026-12-18', 'room-2'));
    const combinedRequest = http.expectOne((candidate) => candidate.url === 'http://localhost:5050/v1/bookings');
    expectPathAndQuery(combinedRequest, 'http://localhost:5050/v1/bookings', {
      date: '2026-12-18',
      roomId: 'room-2',
    });
    combinedRequest.flush([]);
    await combined;
  });

  it.each([undefined, null, ''])('omits blank active filter %s without creating query keys', async (blank) => {
    const value = blank as string | undefined;
    const result = firstValueFrom(service.getActiveBookings(value, value));
    const request = http.expectOne('http://localhost:5050/v1/bookings');
    expectPathAndQuery(request, 'http://localhost:5050/v1/bookings', {});
    request.flush([]);
    await result;
  });

  it('gets user bookings from an encoded path with no query parameters', async () => {
    const result = firstValueFrom(service.getUserBookings('user /?#%'));
    const request = http.expectOne('http://localhost:5050/v1/users/user%20%2F%3F%23%25/bookings');
    expect(request.request.method).toBe('GET');
    expectPathAndQuery(request, 'http://localhost:5050/v1/users/user%20%2F%3F%23%25/bookings', {});
    request.flush([]);
    await expect(result).resolves.toEqual([]);
  });

  it('gets past bookings with all filters omitted', async () => {
    const result = firstValueFrom(service.getPastBookings());
    const request = http.expectOne('http://localhost:5050/v1/bookings/past');
    expect(request.request.method).toBe('GET');
    expectPathAndQuery(request, 'http://localhost:5050/v1/bookings/past', {});
    request.flush([]);
    await result;
  });

  it.each([
    [{ roomId: 'room-1' }, { roomId: 'room-1' }],
    [{ userId: 'user-1' }, { userId: 'user-1' }],
    [{ date: '2026-12-17' }, { date: '2026-12-17' }],
    [
      { roomId: 'room / 1', userId: 'user-2', date: '2026-12-18' },
      { roomId: 'room / 1', userId: 'user-2', date: '2026-12-18' },
    ],
  ])('gets past bookings with optional filter set %j', async (filters, expected) => {
    const result = firstValueFrom(service.getPastBookings(filters));
    const request = http.expectOne((candidate) => candidate.url === 'http://localhost:5050/v1/bookings/past');
    expectPathAndQuery(request, 'http://localhost:5050/v1/bookings/past', expected);
    request.flush([]);
    await result;
  });

  it('omits every undefined, null, and empty past filter', async () => {
    const result = firstValueFrom(service.getPastBookings({
      roomId: '',
      userId: null as unknown as string,
      date: undefined,
    }));
    const request = http.expectOne('http://localhost:5050/v1/bookings/past');
    expectPathAndQuery(request, 'http://localhost:5050/v1/bookings/past', {});
    request.flush([]);
    await result;
  });

  it('posts exactly the creation DTO as JSON and returns the booking response', async () => {
    const createRequest: CreateBookingRequest = {
      roomId: 'room-1',
      userId: 'user-1',
      startUtc: '2026-12-17T10:00:00Z',
      endUtc: '2026-12-17T10:15:00Z',
    };
    const booking = createTestBooking({
      startUtc: createRequest.startUtc,
      endUtc: createRequest.endUtc,
    });
    const result = firstValueFrom(service.createBooking(createRequest));

    const request = http.expectOne('http://localhost:5050/v1/bookings');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(createRequest);
    expect(request.request.detectContentTypeHeader()).toBe('application/json');
    expect(request.request.serializeBody()).toBe(JSON.stringify(createRequest));
    request.flush(booking, { status: 201, statusText: 'Created' });

    await expect(result).resolves.toEqual(booking);
  });

  it('cancels a parent with an encoded path, no identity query, and a 204 empty body', async () => {
    const result = firstValueFrom(service.cancelBooking('booking /?#%'));
    const request = http.expectOne('http://localhost:5050/v1/bookings/booking%20%2F%3F%23%25');
    expect(request.request.method).toBe('DELETE');
    expectPathAndQuery(request, 'http://localhost:5050/v1/bookings/booking%20%2F%3F%23%25', {});
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await result;
  });

  it('cancels a slot with both encoded path segments, no identity query, and a 204 empty body', async () => {
    const result = firstValueFrom(service.cancelBookingSlot('booking / 1', 'slot /?#%'));
    const request = http.expectOne('http://localhost:5050/v1/bookings/booking%20%2F%201/slots/slot%20%2F%3F%23%25');
    expect(request.request.method).toBe('DELETE');
    expectPathAndQuery(
      request,
      'http://localhost:5050/v1/bookings/booking%20%2F%201/slots/slot%20%2F%3F%23%25',
      {},
    );
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await result;
  });

  it('honors an overridden API origin and removes every trailing slash before each bookings path', async () => {
    TestBed.resetTestingModule();
    configureHttpTesting();
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: 'https://api.example.test///' }],
    });
    service = TestBed.inject(BookingsApiService);
    http = TestBed.inject(HttpTestingController);

    const active = firstValueFrom(service.getActiveBookings('2026-12-18', 'room / 1'));
    const activeRequest = http.expectOne((candidate) => candidate.url === 'https://api.example.test/v1/bookings');
    expectPathAndQuery(activeRequest, 'https://api.example.test/v1/bookings', {
      date: '2026-12-18',
      roomId: 'room / 1',
    });
    activeRequest.flush([]);
    await active;

    const createRequest: CreateBookingRequest = {
      roomId: 'room-1',
      userId: 'user-1',
      startUtc: '2026-12-18T10:00:00Z',
      endUtc: '2026-12-18T10:15:00Z',
    };
    const created = firstValueFrom(service.createBooking(createRequest));
    const post = http.expectOne('https://api.example.test/v1/bookings');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual(createRequest);
    post.flush(createTestBooking(), { status: 201, statusText: 'Created' });
    await created;

    const cancelled = firstValueFrom(service.cancelBooking('booking / 1'));
    const deletion = http.expectOne('https://api.example.test/v1/bookings/booking%20%2F%201');
    expect(deletion.request.method).toBe('DELETE');
    deletion.flush(null, { status: 204, statusText: 'No Content' });
    await cancelled;
  });
});
