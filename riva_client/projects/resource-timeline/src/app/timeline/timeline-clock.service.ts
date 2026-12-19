// Injectable UTC clock exposing actual time and stable quarter-hour Now-marker emissions.
import { Injectable } from '@angular/core';
import { distinctUntilChanged, map, Observable, timer } from 'rxjs';
import { UtcTimeHelper } from 'booking-api';

@Injectable({ providedIn: 'root' })
export class TimelineClockService {
  /** Actual UTC time updated every second for the header, validation, lifecycle, and elapsed shading. */
  readonly clockUtc$: Observable<Date> = timer(0, 1000).pipe(map(() => this.nowUtc()));

  /** Floored marker instants emitted only when the visible quarter-hour value changes. */
  readonly markerUtc$: Observable<Date> = this.clockUtc$.pipe(
    map((now) => UtcTimeHelper.floorNowToQuarterHour(now)),
    distinctUntilChanged((previous, current) => previous.getTime() === current.getTime()),
  );

  /**
   * Reads actual UTC now from the single app-owned clock boundary.
   * Inputs: none. Output: a new Date including real seconds and milliseconds.
   */
  nowUtc(): Date {
    return new Date();
  }
}
