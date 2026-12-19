// Confirms the injectable UTC clock exposes actual now while emitting Now-marker positions only at quarter-hour changes.
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Subscription } from 'rxjs';
import { UtcTimeHelper } from 'booking-api';
import { TimelineClockService } from '../app/timeline/timeline-clock.service';

describe('TimelineClockService', () => {
  let service: TimelineClockService;
  let subscription: Subscription | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:07:10Z'));
    TestBed.configureTestingModule({ providers: [TimelineClockService] });
    service = TestBed.inject(TimelineClockService);
  });

  afterEach(() => {
    subscription?.unsubscribe();
    vi.useRealTimers();
  });

  it('keeps the marker still for seconds within a quarter hour and advances only at the next floor change', () => {
    const emissions: string[] = [];
    subscription = service.markerUtc$.subscribe((value) => emissions.push(UtcTimeHelper.formatUtc(value)));
    vi.advanceTimersByTime(0);
    expect(emissions).toEqual(['2026-12-17T12:00:00Z']);

    vi.advanceTimersByTime(20_000);
    expect(service.nowUtc().toISOString()).toBe('2026-12-17T12:07:30.000Z');
    expect(emissions).toEqual(['2026-12-17T12:00:00Z']);

    vi.advanceTimersByTime(7 * 60_000 + 50_000);
    expect(emissions).toEqual(['2026-12-17T12:00:00Z', '2026-12-17T12:15:00Z']);

    vi.advanceTimersByTime(14 * 60_000);
    expect(emissions).toEqual(['2026-12-17T12:00:00Z', '2026-12-17T12:15:00Z']);
  });

  it('uses actual now, not the floored marker, for validation and elapsed shading callers', () => {
    expect(service.nowUtc().toISOString()).toBe('2026-12-17T12:07:10.000Z');
    expect(UtcTimeHelper.floorNowToQuarterHour(service.nowUtc()).toISOString())
      .toBe('2026-12-17T12:00:00.000Z');
  });
});
