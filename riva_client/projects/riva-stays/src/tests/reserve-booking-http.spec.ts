// Real shared BookingsApiService HTTP coverage proving Riva Stays creation uses the direct absolute API URL.
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BookingsApiService } from 'booking-api';
import type { CreateBookingRequest } from 'booking-api';
import { createTestBooking } from '../../../booking-api/src/testing/booking-fixtures';
import { configureHttpTesting } from '../../../booking-api/src/testing/http-testing';

describe('Riva Stays booking creation HTTP contract', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    configureHttpTesting();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('POSTs the exact DTO directly to http://localhost:5050/v1/bookings without a proxy or filters', () => {
    const requestDto: CreateBookingRequest = {
      roomId: 'room-1', userId: 'user-2',
      startUtc: '2026-12-18T13:00:00Z', endUtc: '2026-12-18T15:00:00Z',
    };
    let completed = false;
    TestBed.inject(BookingsApiService).createBooking(requestDto).subscribe({
      next: (booking) => expect(booking.bookingId).toBe('created-booking'),
      complete: () => { completed = true; },
    });

    const request = http.expectOne('http://localhost:5050/v1/bookings');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(requestDto);
    expect(request.request.params.keys()).toEqual([]);
    request.flush(createTestBooking({ bookingId: 'created-booking' }), { status: 201, statusText: 'Created' });
    expect(completed).toBe(true);
  });
});
