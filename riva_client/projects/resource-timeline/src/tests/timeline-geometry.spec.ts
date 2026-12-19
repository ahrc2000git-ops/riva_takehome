// Tests one shared UTC-to-pixel geometry for the ruler, tracks, markers, occupancy, selection, and ghost.
import { describe, expect, it } from 'vitest';
import { TimelineGeometry } from '../app/timeline/timeline-geometry';

describe('TimelineGeometry', () => {
  it('uses an eight-hour Slider viewport over a 24-hour canvas and fits the whole day in Fit 24h', () => {
    expect(TimelineGeometry.canvasWidth(800, 'Slider')).toBe(2400);
    expect(TimelineGeometry.canvasWidth(800, 'Fit 24h')).toBe(800);
  });

  it.each([
    [0, 0],
    [15, 25],
    [720, 1200],
    [1439, 2398.3333333333335],
    [1440, 2400],
  ])('maps minute %i of the UTC day to shared x position %i', (minute, expected) => {
    expect(TimelineGeometry.minuteToOffset(minute, 2400)).toBeCloseTo(expected, 8);
  });

  it('supports the exclusive 24:00 endpoint and clamps pointer math to the selected UTC day', () => {
    expect(TimelineGeometry.offsetToUtc('2026-12-17', 2400, 2400)).toBe('2026-12-18T00:00:00Z');
    expect(TimelineGeometry.offsetToUtc('2026-12-17', 2500, 2400)).toBe('2026-12-18T00:00:00Z');
    expect(TimelineGeometry.offsetToUtc('2026-12-17', -1, 2400)).toBe('2026-12-17T00:00:00Z');
  });

  it('snaps pointer positions to exact 15-minute UTC strings without seconds or milliseconds', () => {
    expect(TimelineGeometry.offsetToUtc('2026-12-17', 407, 2400)).toBe('2026-12-17T04:00:00Z');
    expect(TimelineGeometry.offsetToUtc('2026-12-17', 100, 2400)).toBe('2026-12-17T01:00:00Z');
  });

  it('keeps scrubber and pan offsets inside one bounded shared scroll range', () => {
    expect(TimelineGeometry.clampScroll(-20, 800, 2400)).toBe(0);
    expect(TimelineGeometry.clampScroll(400, 800, 2400)).toBe(400);
    expect(TimelineGeometry.clampScroll(9999, 800, 2400)).toBe(1600);
    expect(TimelineGeometry.clampScroll(200, 800, 800)).toBe(0);
  });
});
