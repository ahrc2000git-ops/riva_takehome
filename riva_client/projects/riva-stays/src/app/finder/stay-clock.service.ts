// Deterministic UTC clock used by finder eligibility, controls, header, and stay lifecycles.
import { Injectable } from '@angular/core';
import { map, Observable, shareReplay, timer } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class StayClockService {
  /** A one-second UTC ticker; every system-clock read is delegated to nowUtc. */
  readonly clockUtc$: Observable<Date> = timer(0, 1000).pipe(
    map(() => this.nowUtc()),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * Reads the current instant once through the sole app-owned system-clock boundary.
   * Inputs: none. Output: a new Date representing now; tests replace this injectable clock.
   */
  nowUtc(): Date {
    return new Date();
  }
}
