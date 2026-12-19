// Memory-only active-user state with explicit cached loads, retry, sharing, and normalized failures.
import { Injectable } from '@angular/core';
import { BehaviorSubject, catchError, defer, finalize, Observable, of, shareReplay, tap, throwError } from 'rxjs';
import { ProblemDetailsErrorParser } from '../helpers/problem-details-error-parser';
import type { ApiProblemError } from '../models/api-problem-error';
import type { UserResponse } from '../models/user-response';
import { UsersApiService } from './users-api.service';

@Injectable({ providedIn: 'root' })
export class ActiveUserStoreService {
  private readonly usersSubject = new BehaviorSubject<UserResponse[]>([]);
  private readonly activeUserSubject = new BehaviorSubject<UserResponse | null>(null);
  private readonly loadingSubject = new BehaviorSubject<boolean>(false);
  private readonly loadErrorSubject = new BehaviorSubject<ApiProblemError | null>(null);

  readonly users$: Observable<UserResponse[]> = this.usersSubject.asObservable();
  readonly activeUser$: Observable<UserResponse | null> = this.activeUserSubject.asObservable();
  readonly isLoading$: Observable<boolean> = this.loadingSubject.asObservable();
  readonly loadError$: Observable<ApiProblemError | null> = this.loadErrorSubject.asObservable();

  private hasSuccessfulLoad = false;
  private inFlightLoad: Observable<UserResponse[]> | null = null;

  /**
   * Creates the store without performing an implicit HTTP request.
   * Inputs: the active-user API service. Output: empty, idle, unselected Observable-backed state.
   */
  constructor(private readonly usersApi: UsersApiService) {}

  /**
   * Loads users explicitly, reusing only a successful cache and sharing any current request.
   * Inputs: forceReload bypasses the successful cache when true; in-flight requests are always shared.
   * Output: an Observable of users, or an ApiProblemError failure while prior state is preserved.
   */
  loadUsers(forceReload = false): Observable<UserResponse[]> {
    return defer(() => {
      if (this.inFlightLoad !== null) {
        return this.inFlightLoad;
      }
      if (this.hasSuccessfulLoad && !forceReload) {
        return of(this.usersSubject.value);
      }

      this.loadingSubject.next(true);
      this.loadErrorSubject.next(null);

      const request = this.usersApi.getActiveUsers().pipe(
        tap((users) => this.acceptUsers(users)),
        catchError((error: unknown) => {
          const problem = ProblemDetailsErrorParser.parse(error as import('@angular/common/http').HttpErrorResponse);
          this.hasSuccessfulLoad = false;
          this.loadErrorSubject.next(problem);
          return throwError(() => problem);
        }),
        finalize(() => {
          this.loadingSubject.next(false);
          this.inFlightLoad = null;
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );

      this.inFlightLoad = request;
      return request;
    });
  }

  /**
   * Forces a fresh request suitable for retry UI, while still joining an existing in-flight request.
   * Inputs: none. Output: the forced or shared user-load Observable.
   */
  retryLoadUsers(): Observable<UserResponse[]> {
    return this.loadUsers(true);
  }

  /**
   * Selects only an exact ID in the current cached user array.
   * Inputs: a candidate userId. Output: updates memory-only selection for a match; otherwise no-op.
   */
  selectUser(userId: string): void {
    const selected = this.usersSubject.value.find((user) => user.userId === userId);
    if (selected !== undefined) {
      this.activeUserSubject.next(selected);
    }
  }

  /**
   * Publishes a successful response and preserves selection when that exact user remains.
   * Inputs: users in API-defined order. Output: updated cache and first-user/null selection fallback.
   */
  private acceptUsers(users: UserResponse[]): void {
    const currentUserId = this.activeUserSubject.value?.userId;
    const preserved = users.find((user) => user.userId === currentUserId) ?? null;
    this.usersSubject.next(users);
    this.activeUserSubject.next(preserved ?? users[0] ?? null);
    this.hasSuccessfulLoad = true;
    this.loadErrorSubject.next(null);
  }
}
