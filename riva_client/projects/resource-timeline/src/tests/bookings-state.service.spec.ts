// Verifies strict active-user endpoint selection and switchMap cancellation for Active/Past booking state.
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveUserStoreService, BookingsApiService } from 'booking-api';
import type { BookingResponse, UserResponse } from 'booking-api';
import { createTestBooking, createTestUsers } from '../../../booking-api/src/testing/booking-fixtures';
import { BookingsStateService } from '../app/bookings/bookings-state.service';

describe('BookingsStateService', () => {
  const users = createTestUsers();
  let activeUserSubject: BehaviorSubject<UserResponse | null>;
  let activeRequests: Array<Subject<BookingResponse[]>>;
  let pastRequests: Array<Subject<BookingResponse[]>>;
  let getUserBookings: ReturnType<typeof vi.fn>;
  let getPastBookings: ReturnType<typeof vi.fn>;
  let service: BookingsStateService;

  beforeEach(() => {
    activeUserSubject = new BehaviorSubject<UserResponse | null>(null);
    activeRequests = [];
    pastRequests = [];
    getUserBookings = vi.fn(() => {
      const request = new Subject<BookingResponse[]>();
      activeRequests.push(request);
      return request.asObservable();
    });
    getPastBookings = vi.fn(() => {
      const request = new Subject<BookingResponse[]>();
      pastRequests.push(request);
      return request.asObservable();
    });
    TestBed.configureTestingModule({
      providers: [
        BookingsStateService,
        { provide: BookingsApiService, useValue: { getUserBookings, getPastBookings } },
        { provide: ActiveUserStoreService, useValue: { activeUser$: activeUserSubject.asObservable() } },
      ],
    });
    service = TestBed.inject(BookingsStateService);
  });

  it('defaults to Active and calls only getUserBookings for the current active user', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    expect(getUserBookings).toHaveBeenCalledExactlyOnceWith('user-1');
    expect(getPastBookings).not.toHaveBeenCalled();

    const booking = createTestBooking({ bookedByUserId: 'user-1' });
    activeRequests[0].next([booking]);
    activeRequests[0].complete();
    expect(emitted.at(-1)).toEqual([booking]);
    subscription.unsubscribe();
  });

  it('uses getPastBookings({ userId }) for Past and refreshes the current scope on demand', () => {
    const subscription = service.bookings$.subscribe();
    activeUserSubject.next(users[1]);
    service.setMode('Past');
    expect(getPastBookings).toHaveBeenCalledExactlyOnceWith({ userId: 'user-2' });
    expect(getUserBookings).toHaveBeenCalledExactlyOnceWith('user-2');

    service.refresh();
    expect(getPastBookings).toHaveBeenCalledTimes(2);
    expect(getPastBookings).toHaveBeenLastCalledWith({ userId: 'user-2' });
    subscription.unsubscribe();
  });

  it('cancels a slow previous-user Active response so it cannot replace the current user content', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    const staleRequest = activeRequests[0];
    expect(staleRequest.observed).toBe(true);

    activeUserSubject.next(users[1]);
    expect(staleRequest.observed).toBe(false);
    const currentBooking = createTestBooking({
      bookingId: 'current-user-booking', bookedByUserId: 'user-2', bookedByUserName: 'Grace',
    });
    activeRequests[1].next([currentBooking]);
    activeRequests[1].complete();
    staleRequest.next([createTestBooking({ bookingId: 'stale-user-booking', bookedByUserId: 'user-1' })]);

    expect(emitted.at(-1)).toEqual([currentBooking]);
    expect(emitted.flat().map((booking) => booking.bookingId)).not.toContain('stale-user-booking');
    subscription.unsubscribe();
  });

  it('cancels stale Active work when Past is selected rapidly and ignores a late previous response', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    const staleActive = activeRequests[0];
    service.setMode('Past');
    expect(staleActive.observed).toBe(false);

    const pastBooking = createTestBooking({ bookingId: 'past-only' }, 'Past');
    pastRequests[0].next([pastBooking]);
    pastRequests[0].complete();
    staleActive.next([createTestBooking({ bookingId: 'late-active' })]);
    expect(emitted.at(-1)).toEqual([pastBooking]);
    expect(emitted.flat().map((booking) => booking.bookingId)).not.toContain('late-active');
    subscription.unsubscribe();
  });

  it('clears scoped content while no active user exists and issues no user request', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    activeUserSubject.next(null);
    expect(emitted.at(-1)).toEqual([]);
    expect(getUserBookings).toHaveBeenCalledTimes(1);
    expect(getPastBookings).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });
});
