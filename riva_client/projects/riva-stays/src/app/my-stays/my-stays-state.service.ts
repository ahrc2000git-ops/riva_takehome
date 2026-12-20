// Observable user-scoped Active/Past stay state with refresh and switchMap stale-request cancellation.
import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { ActiveUserStoreService, BookingsApiService, ProblemDetailsErrorParser } from 'booking-api';
import type { ApiProblemError, BookingResponse } from 'booking-api';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  defer,
  distinctUntilChanged,
  EMPTY,
  map,
  Observable,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import type { MyStaysMode } from './my-stays-mode';

@Injectable({ providedIn: 'root' })
export class MyStaysStateService {
  private readonly modeSubject = new BehaviorSubject<MyStaysMode>('Active');
  private readonly refreshSubject = new BehaviorSubject(0);
  private readonly errorSubject = new BehaviorSubject<ApiProblemError | null>(null);

  readonly mode$: Observable<MyStaysMode> = this.modeSubject.asObservable();
  readonly errors$: Observable<ApiProblemError | null> = this.errorSubject.asObservable();

  /** Current scoped stays, with one cancellable request for each user/mode/refresh combination. */
  readonly bookings$: Observable<BookingResponse[]>;

  /**
   * Creates lazy Observable-backed stay state without issuing requests before subscription.
   * Inputs: shared active-user store and booking endpoints. Output: reactive scoped Active/Past data.
   */
  constructor(
    private readonly bookingsApi: BookingsApiService,
    private readonly activeUserStore: ActiveUserStoreService,
  ) {
    this.bookings$ = defer(() => {
      let previousScope: string | null = null;
      return combineLatest([
        this.activeUserStore.activeUser$.pipe(
          map((user) => user?.userId ?? null),
          distinctUntilChanged(),
        ),
        this.modeSubject.pipe(distinctUntilChanged()),
        this.refreshSubject,
      ]).pipe(
        tap(() => this.errorSubject.next(null)),
        switchMap(([userId, mode]) => {
          const scope = `${userId ?? 'none'}:${mode}`;
          const scopeChanged = scope !== previousScope;
          previousScope = scope;
          if (userId === null) {
            return of([]);
          }
          const request = mode === 'Active'
            ? this.bookingsApi.getUserBookings(userId)
            : this.bookingsApi.getPastBookings({ userId });
          const response = request.pipe(
            catchError((error: unknown) => {
              this.errorSubject.next(ProblemDetailsErrorParser.parse(error as HttpErrorResponse));
              return EMPTY;
            }),
          );
          return scopeChanged ? response.pipe(startWith([])) : response;
        }),
      );
    });
  }

  /**
   * Changes Active/Past mode, cancelling any in-flight request from the previous mode.
   * Inputs: desired My Stays mode. Output: updated reactive scope and corresponding endpoint request.
   */
  setMode(mode: MyStaysMode): void {
    this.modeSubject.next(mode);
  }

  /**
   * Refreshes only the current active user and Active/Past mode.
   * Inputs: none. Output: a new refresh version that replaces the current scoped request.
   */
  refresh(): void {
    this.refreshSubject.next(this.refreshSubject.value + 1);
  }
}
