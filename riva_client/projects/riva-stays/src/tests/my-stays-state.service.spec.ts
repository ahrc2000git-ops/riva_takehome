// Observable My Stays state tests for non-destructive refresh, strict scope clearing, errors, and stale-request cancellation.
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveUserStoreService, BookingsApiService } from 'booking-api';
import type { BookingResponse, UserResponse } from 'booking-api';
import { createTestBooking, createTestUsers } from '../../../booking-api/src/testing/booking-fixtures';
import { MyStaysStateService } from '../app/my-stays/my-stays-state.service';

describe('MyStaysStateService', () => {
  const users = createTestUsers();
  let activeUserSubject: BehaviorSubject<UserResponse | null>;
  let activeRequests: Array<Subject<BookingResponse[]>>;
  let pastRequests: Array<Subject<BookingResponse[]>>;
  let getUserBookings: ReturnType<typeof vi.fn>;
  let getPastBookings: ReturnType<typeof vi.fn>;
  let service: MyStaysStateService;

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
        MyStaysStateService,
        { provide: BookingsApiService, useValue: { getUserBookings, getPastBookings } },
        { provide: ActiveUserStoreService, useValue: { activeUser$: activeUserSubject.asObservable() } },
      ],
    });
    service = TestBed.inject(MyStaysStateService);
  });

  it('defaults to Active and calls only getUserBookings for the selected user', () => {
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

  it('uses getPastBookings({ userId }) for Past and restores Active when switched back', () => {
    const subscription = service.bookings$.subscribe();
    activeUserSubject.next(users[1]);
    service.setMode('Past');
    expect(getPastBookings).toHaveBeenCalledExactlyOnceWith({ userId: 'user-2' });
    service.setMode('Active');
    expect(getUserBookings).toHaveBeenCalledTimes(2);
    expect(getUserBookings).toHaveBeenLastCalledWith('user-2');
    subscription.unsubscribe();
  });

  it('refreshes only the current user and mode', () => {
    const subscription = service.bookings$.subscribe();
    activeUserSubject.next(users[1]);
    service.setMode('Past');
    service.refresh();
    expect(getPastBookings).toHaveBeenCalledTimes(2);
    expect(getPastBookings).toHaveBeenLastCalledWith({ userId: 'user-2' });
    expect(getUserBookings).toHaveBeenCalledTimes(1);
    subscription.unsubscribe();
  });

  it('cancels a slow previous-user request so it cannot overwrite the current active user', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    const stale = activeRequests[0];
    expect(stale.observed).toBe(true);
    activeUserSubject.next(users[1]);
    expect(stale.observed).toBe(false);

    const current = createTestBooking({ bookingId: 'current', bookedByUserId: 'user-2' });
    activeRequests[1].next([current]);
    activeRequests[1].complete();
    stale.next([createTestBooking({ bookingId: 'stale', bookedByUserId: 'user-1' })]);
    expect(emitted.at(-1)).toEqual([current]);
    expect(emitted.flat().map((booking) => booking.bookingId)).not.toContain('stale');
    subscription.unsubscribe();
  });

  it('cancels stale Active work when Past is selected and ignores a late Active response', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    const stale = activeRequests[0];
    service.setMode('Past');
    expect(stale.observed).toBe(false);
    const past = createTestBooking({ bookingId: 'past-current' }, 'Past');
    pastRequests[0].next([past]);
    pastRequests[0].complete();
    stale.next([createTestBooking({ bookingId: 'active-late' })]);
    expect(emitted.at(-1)).toEqual([past]);
    expect(emitted.flat().map((booking) => booking.bookingId)).not.toContain('active-late');
    subscription.unsubscribe();
  });

  it('clears content and issues no request while no active user exists', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    activeUserSubject.next(null);
    expect(emitted.at(-1)).toEqual([]);
    expect(getUserBookings).toHaveBeenCalledTimes(1);
    expect(getPastBookings).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('retains nonempty rows throughout a same-scope pending refresh and replaces them only on success', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    const original = [createTestBooking({ bookingId: 'original-stay', bookedByUserId: 'user-1' })];
    activeRequests[0].next(original);
    activeRequests[0].complete();
    expect(emitted).toEqual([[], [], original]);

    service.refresh();
    expect(activeRequests).toHaveLength(2);
    expect(emitted,
      'A same-scope pending refresh must not emit anything, including an empty scope').toEqual([[], [], original]);

    const replacement = [createTestBooking({ bookingId: 'replacement-stay', bookedByUserId: 'user-1' })];
    activeRequests[1].next(replacement);
    activeRequests[1].complete();
    expect(emitted).toEqual([[], [], original, replacement]);
    subscription.unsubscribe();
  });

  it('publishes a normalized same-scope failure without wiping the last successful rows', () => {
    const emitted: BookingResponse[][] = [];
    const errors: Array<{ title: string; detail: string } | null> = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    const errorSubscription = service.errors$.subscribe((error) => errors.push(error));
    activeUserSubject.next(users[0]);
    const original = [createTestBooking({ bookingId: 'retained-stay', bookedByUserId: 'user-1' })];
    activeRequests[0].next(original);
    activeRequests[0].complete();
    expect(emitted).toEqual([[], [], original]);

    service.refresh();
    expect(activeRequests).toHaveLength(2);
    expect(emitted,
      'A same-scope request that will fail must not emit anything while pending').toEqual([[], [], original]);
    activeRequests[1].error(new HttpErrorResponse({
      status: 503,
      error: { title: 'Stays temporarily unavailable', detail: 'Exact API stays failure.' },
    }));

    expect(emitted, 'Failure must retain the exact prior emission sequence without an empty-list emission')
      .toEqual([[], [], original]);
    expect(errors.at(-1)).toMatchObject({
      title: 'Stays temporarily unavailable', detail: 'Exact API stays failure.',
    });
    subscription.unsubscribe();
    errorSubscription.unsubscribe();
  });

  it('clears loaded rows immediately on real user and mode changes before replacement responses arrive', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    const adaActive = [createTestBooking({ bookingId: 'ada-active', bookedByUserId: 'user-1' })];
    activeRequests[0].next(adaActive);
    activeRequests[0].complete();

    activeUserSubject.next(users[1]);
    expect(emitted).toEqual([[], [], adaActive, []]);
    const graceActive = [createTestBooking({ bookingId: 'grace-active', bookedByUserId: 'user-2' })];
    activeRequests[1].next(graceActive);
    activeRequests[1].complete();
    expect(emitted).toEqual([[], [], adaActive, [], graceActive]);

    service.setMode('Past');
    expect(emitted).toEqual([[], [], adaActive, [], graceActive, []]);
    expect(getPastBookings).toHaveBeenLastCalledWith({ userId: 'user-2' });
    const past = [createTestBooking({ bookingId: 'grace-past', bookedByUserId: 'user-2' }, 'Past')];
    pastRequests[0].next(past);
    pastRequests[0].complete();
    expect(emitted).toEqual([[], [], adaActive, [], graceActive, [], past]);
    subscription.unsubscribe();
  });

  it('keeps a newly selected failed scope empty instead of resurrecting the prior user rows', () => {
    const emitted: BookingResponse[][] = [];
    const subscription = service.bookings$.subscribe((value) => emitted.push(value));
    activeUserSubject.next(users[0]);
    const privateAdaStay = [createTestBooking({ bookingId: 'private-ada-stay', bookedByUserId: 'user-1' })];
    activeRequests[0].next(privateAdaStay);
    activeRequests[0].complete();

    activeUserSubject.next(users[1]);
    expect(emitted).toEqual([[], [], privateAdaStay, []]);
    activeRequests[1].error(new HttpErrorResponse({ status: 500, error: { title: 'Failed', detail: 'Scope failed.' } }));
    expect(emitted).toEqual([[], [], privateAdaStay, []]);
    subscription.unsubscribe();
  });
});
