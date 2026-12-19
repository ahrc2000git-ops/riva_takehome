// Observable Active/Past booking state with strict active-user scoping and switchMap stale-request cancellation.
import { Injectable } from '@angular/core';
import { ActiveUserStoreService, BookingsApiService, ProblemDetailsErrorParser } from 'booking-api';
import type { ApiProblemError, BookingResponse } from 'booking-api';
import { HttpErrorResponse } from '@angular/common/http';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  distinctUntilChanged,
  map,
  Observable,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import type { BookingsViewMode } from './bookings-view-mode';

@Injectable({ providedIn: 'root' })
export class BookingsStateService {
  private readonly modeSubject = new BehaviorSubject<BookingsViewMode>('Active');
  private readonly refreshSubject = new BehaviorSubject(0);
  private readonly errorSubject = new BehaviorSubject<ApiProblemError | null>(null);

  readonly mode$: Observable<BookingsViewMode> = this.modeSubject.asObservable();
  readonly errors$: Observable<ApiProblemError | null> = this.errorSubject.asObservable();

  /** Current scoped content; each user/mode/refresh combination owns one cancellable HTTP subscription. */
  readonly bookings$: Observable<BookingResponse[]>;

  /**
   * Creates scoped state without issuing a request until bookings$ is observed.
   * Inputs: shared active-user store and booking endpoints. Output: reactive Active/Past booking state.
   */
  constructor(
    private readonly bookingsApi: BookingsApiService,
    private readonly activeUserStore: ActiveUserStoreService,
  ) {
    this.bookings$ = combineLatest([
      this.activeUserStore.activeUser$.pipe(
        map((user) => user?.userId ?? null),
        distinctUntilChanged(),
      ),
      this.modeSubject.pipe(distinctUntilChanged()),
      this.refreshSubject,
    ]).pipe(
      tap(() => this.errorSubject.next(null)),
      switchMap(([userId, mode]) => {
        if (userId === null) {
          return of([]);
        }
        const request = mode === 'Active'
          ? this.bookingsApi.getUserBookings(userId)
          : this.bookingsApi.getPastBookings({ userId });
        return request.pipe(
          catchError((error: unknown) => {
            this.errorSubject.next(ProblemDetailsErrorParser.parse(error as HttpErrorResponse));
            return of([]);
          }),
          startWith([]),
        );
      }),
    );
  }

  /**
   * Selects Active or Past and automatically cancels any previous scope's in-flight request.
   * Inputs: desired view mode. Output: updated mode subject and corresponding endpoint selection.
   */
  setMode(mode: BookingsViewMode): void {
    this.modeSubject.next(mode);
  }

  /**
   * Retriggers the currently selected user and mode without changing scope.
   * Inputs: none. Output: a new refresh version and one replacement HTTP subscription.
   */
  refresh(): void {
    this.refreshSubject.next(this.refreshSubject.value + 1);
  }
}
