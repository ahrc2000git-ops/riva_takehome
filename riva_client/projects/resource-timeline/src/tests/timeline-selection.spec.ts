// Exercises direct click/drag UTC snapping, one-hour defaults, minimum duration, clamping, and gesture-only tooltips.
import { describe, expect, it } from 'vitest';
import { TimelineSelection } from '../app/timeline/timeline-selection';

const base = {
  roomId: 'room-1',
  dateUtc: '2026-12-17',
  nowUtc: '2026-12-17T08:00:00Z',
  occupied: [] as Array<{ startUtc: string; endUtc: string }>,
};

describe('TimelineSelection', () => {
  it('proposes one snapped hour for a plain click and leaks no seconds or milliseconds', () => {
    expect(TimelineSelection.propose({
      ...base,
      anchorUtc: '2026-12-17T10:07:38.912Z',
      releaseUtc: '2026-12-17T10:07:38.912Z',
    })).toEqual({
      roomId: 'room-1',
      startUtc: '2026-12-17T10:15:00Z',
      endUtc: '2026-12-17T11:15:00Z',
    });
  });

  it('snaps forward and reverse drags to the same ascending covered UTC range', () => {
    const expected = {
      roomId: 'room-1',
      startUtc: '2026-12-17T10:00:00Z',
      endUtc: '2026-12-17T12:00:00Z',
    };
    expect(TimelineSelection.propose({
      ...base,
      anchorUtc: '2026-12-17T10:06:00Z',
      releaseUtc: '2026-12-17T11:52:00Z',
    })).toEqual(expected);
    expect(TimelineSelection.propose({
      ...base,
      anchorUtc: '2026-12-17T11:52:00Z',
      releaseUtc: '2026-12-17T10:06:00Z',
    })).toEqual(expected);
  });

  it('accepts exactly 15 minutes but rejects a drag that snaps below the minimum', () => {
    expect(TimelineSelection.propose({
      ...base,
      anchorUtc: '2026-12-17T10:00:00Z',
      releaseUtc: '2026-12-17T10:15:00Z',
    })?.endUtc).toBe('2026-12-17T10:15:00Z');
    expect(TimelineSelection.propose({
      ...base,
      anchorUtc: '2026-12-17T10:01:00Z',
      releaseUtc: '2026-12-17T10:07:00Z',
    })).toBeNull();
  });

  it('shortens a plain click at the following occupied boundary but keeps at least 15 minutes', () => {
    const occupied = [{ startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-17T12:00:00Z' }];
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T09:30:00Z', releaseUtc: '2026-12-17T09:30:00Z',
    })).toEqual({
      roomId: 'room-1', startUtc: '2026-12-17T09:30:00Z', endUtc: '2026-12-17T10:15:00Z',
    });
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T09:45:00Z', releaseUtc: '2026-12-17T09:45:00Z',
    })?.endUtc).toBe('2026-12-17T10:15:00Z');
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T10:00:00Z', releaseUtc: '2026-12-17T10:00:00Z',
    })).toEqual({
      roomId: 'room-1', startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-17T10:15:00Z',
    });
  });

  it('clamps a forward drag before occupancy and a reverse drag after occupancy', () => {
    const occupied = [{ startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-17T11:00:00Z' }];
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T09:00:00Z', releaseUtc: '2026-12-17T12:00:00Z',
    })).toEqual({
      roomId: 'room-1', startUtc: '2026-12-17T09:00:00Z', endUtc: '2026-12-17T10:00:00Z',
    });
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T12:00:00Z', releaseUtc: '2026-12-17T09:00:00Z',
    })).toEqual({
      roomId: 'room-1', startUtc: '2026-12-17T11:00:00Z', endUtc: '2026-12-17T12:00:00Z',
    });
  });

  it('allows endpoint-touching ranges and rejects an anchor genuinely inside occupancy', () => {
    const occupied = [{ startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-17T11:00:00Z' }];
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T09:00:00Z', releaseUtc: '2026-12-17T10:00:00Z',
    })).not.toBeNull();
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T11:00:00Z', releaseUtc: '2026-12-17T12:00:00Z',
    })).not.toBeNull();
    expect(TimelineSelection.propose({
      ...base, occupied,
      anchorUtc: '2026-12-17T10:30:00Z', releaseUtc: '2026-12-17T12:00:00Z',
    })).toBeNull();
  });

  it('rejects starts equal to actual now and clamps reverse drags to the first future quarter hour', () => {
    const nowUtc = '2026-12-17T12:07:44Z';
    expect(TimelineSelection.propose({
      ...base, nowUtc,
      anchorUtc: '2026-12-17T12:07:44Z', releaseUtc: '2026-12-17T12:07:44Z',
    })).toBeNull();
    expect(TimelineSelection.propose({
      ...base, nowUtc,
      anchorUtc: '2026-12-17T13:00:00Z', releaseUtc: '2026-12-17T11:00:00Z',
    })).toEqual({
      roomId: 'room-1', startUtc: '2026-12-17T12:15:00Z', endUtc: '2026-12-17T13:00:00Z',
    });
  });

  it('shortens at the exclusive 24:00 endpoint and never proposes beyond the UTC day', () => {
    expect(TimelineSelection.propose({
      ...base,
      anchorUtc: '2026-12-17T23:30:00Z', releaseUtc: '2026-12-17T23:30:00Z',
    })).toEqual({
      roomId: 'room-1', startUtc: '2026-12-17T23:30:00Z', endUtc: '2026-12-18T00:00:00Z',
    });
    expect(TimelineSelection.propose({
      ...base,
      anchorUtc: '2026-12-17T23:50:00Z', releaseUtc: '2026-12-17T23:50:00Z',
    })).toBeNull();
  });

  it('shows the snapped UTC tooltip only during the active gesture, never on hover, focus, or rest', () => {
    const start = '2026-12-17T10:00:00Z';
    const end = '2026-12-17T11:00:00Z';
    expect(TimelineSelection.tooltip(start, end, true)).toBe('10:00–11:00 UTC');
    expect(TimelineSelection.tooltip(start, end, false)).toBeNull();
    expect(TimelineSelection.tooltip(null, null, false)).toBeNull();
  });
});
