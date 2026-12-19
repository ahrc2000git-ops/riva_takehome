// RFC 7807 classification, retryability, safe fallbacks, conflict ordering, and mandatory privacy normalization tests.
import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { ProblemDetailsErrorParser } from 'booking-api';

/**
 * Builds an Angular HTTP error with a controlled status and response body.
 * Inputs: HTTP status, raw body, and optional status text. Output: an HttpErrorResponse for parser tests.
 */
function createHttpError(status: number, body: unknown, statusText = 'Error'): HttpErrorResponse {
  return new HttpErrorResponse({
    error: body,
    status,
    statusText,
    url: '/v1/bookings',
  });
}

describe('ProblemDetailsErrorParser', () => {
  it('classifies 400 as non-retryable validation and preserves nonempty RFC 7807 fields only', () => {
    const raw = createHttpError(400, {
      title: 'Bad Request',
      detail: 'startUtc must be strictly later than the current UTC time.',
      type: 'https://example.test/validation',
      instance: '/v1/bookings',
      bookedByUserId: 'private-user',
      extensions: { private: true },
    });
    const result = ProblemDetailsErrorParser.parse(raw);

    expect(result).toEqual({
      status: 400,
      kind: 'validation',
      title: 'Bad Request',
      detail: 'startUtc must be strictly later than the current UTC time.',
      type: 'https://example.test/validation',
      instance: '/v1/bookings',
      conflicts: [],
      retryable: false,
    });
    expect(result).not.toHaveProperty('error');
    expect(result).not.toHaveProperty('extensions');
    expect(result).not.toHaveProperty('bookedByUserId');
    expect(Object.values(result)).not.toContain(raw);
  });

  it('classifies 404 as non-retryable notFound and preserves safe problem text', () => {
    const result = ProblemDetailsErrorParser.parse(createHttpError(404, {
      title: 'Not Found',
      detail: 'The booking was not found.',
      type: 'https://example.test/not-found',
      instance: '/v1/bookings/b1',
    }));
    expect(result).toMatchObject({
      status: 404,
      kind: 'notFound',
      title: 'Not Found',
      detail: 'The booking was not found.',
      type: 'https://example.test/not-found',
      instance: '/v1/bookings/b1',
      retryable: false,
      conflicts: [],
    });
  });

  it('classifies 409 as conflict and preserves all well-formed windows in order without identity fields', () => {
    const first = {
      startUtc: '2026-12-17T10:00:00Z',
      endUtc: '2026-12-17T11:00:00Z',
      bookedByUserId: 'private-user-1',
      bookedByUserName: 'Private One',
      userId: 'private-user-1',
      name: 'Private One',
    };
    const second = {
      startUtc: '2026-12-17T12:00:00Z',
      endUtc: '2026-12-17T13:00:00Z',
      bookedByUserName: 'Private Two',
      extension: 'do-not-copy',
    };
    const result = ProblemDetailsErrorParser.parse(createHttpError(409, {
      title: 'Conflict',
      detail: 'The room is occupied.',
      conflicts: [first, null, { startUtc: 'missing-end' }, second, 42, 'bad'],
    }));

    expect(result).toMatchObject({
      status: 409,
      kind: 'conflict',
      title: 'Conflict',
      detail: 'The room is occupied.',
      retryable: false,
    });
    expect(result.conflicts).toEqual([
      { startUtc: first.startUtc, endUtc: first.endUtc },
      { startUtc: second.startUtc, endUtc: second.endUtc },
    ]);
    expect(result.conflicts[0]).not.toBe(first);
    expect(result.conflicts[1]).not.toBe(second);
    for (const conflict of result.conflicts) {
      expect(Object.keys(conflict).sort()).toEqual(['endUtc', 'startUtc']);
    }
    expect(JSON.stringify(result)).not.toContain('private-user');
    expect(JSON.stringify(result)).not.toContain('Private One');
    expect(JSON.stringify(result)).not.toContain('Private Two');
    expect(JSON.stringify(result)).not.toContain('do-not-copy');
  });

  it('keeps a single conflict as a one-element array', () => {
    const window = { startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-17T10:15:00Z' };
    const result = ProblemDetailsErrorParser.parse(createHttpError(409, { conflicts: [window] }));
    expect(result.conflicts).toEqual([window]);
    expect(result.conflicts).toHaveLength(1);
  });

  it.each([undefined, null, {}, 'not-an-array', 42])('normalizes absent or non-array conflicts %j to an empty array', (conflicts) => {
    const result = ProblemDetailsErrorParser.parse(createHttpError(409, { conflicts }));
    expect(result.conflicts).toEqual([]);
  });

  it.each([
    ['status-0 ErrorEvent', new ErrorEvent('error', { message: 'Failed to fetch' })],
    ['status-0 plain client error', { message: 'Connection refused' }],
  ])('classifies %s as retryable network with friendly connectivity text', (_name, body) => {
    const result = ProblemDetailsErrorParser.parse(createHttpError(0, body, 'Unknown Error'));
    expect(result).toMatchObject({ status: 0, kind: 'network', retryable: true, conflicts: [] });
    expect(result.title).toMatch(/network|connect|unavailable|offline|retry/i);
    expect(result.detail).toMatch(/network|connect|internet|retry|try again/i);
  });

  it.each([500, 502, 503, 504, 599])('classifies %i as retryable server and preserves safe ProblemDetails text', (status) => {
    const result = ProblemDetailsErrorParser.parse(createHttpError(status, {
      title: 'Service Unavailable',
      detail: 'Please retry shortly.',
      type: 'https://example.test/server',
      instance: '/v1/users',
    }));
    expect(result).toMatchObject({
      status,
      kind: 'server',
      title: 'Service Unavailable',
      detail: 'Please retry shortly.',
      type: 'https://example.test/server',
      instance: '/v1/users',
      retryable: true,
      conflicts: [],
    });
  });

  it.each([500, 503, 599])('supplies friendly retry fallback text for an empty %i body', (status) => {
    const result = ProblemDetailsErrorParser.parse(createHttpError(status, null));
    expect(result.kind).toBe('server');
    expect(result.retryable).toBe(true);
    expect(result.title).toMatch(/server|unavailable|retry/i);
    expect(result.detail).toMatch(/retry|try again|later/i);
  });

  it.each([401, 418, 422])('classifies other status %i as non-retryable unknown with useful fallback text', (status) => {
    const result = ProblemDetailsErrorParser.parse(createHttpError(status, null));
    expect(result).toMatchObject({ status, kind: 'unknown', retryable: false, conflicts: [] });
    expect(result.title.length).toBeGreaterThan(0);
    expect(result.detail.length).toBeGreaterThan(0);
  });

  it.each([
    ['non-object string', '<html>private stack trace</html>'],
    ['empty string', ''],
    ['array', ['unexpected']],
    ['number', 42],
    ['empty object', {}],
  ])('falls back safely for a %s error body without throwing', (_name, body) => {
    let result: ReturnType<typeof ProblemDetailsErrorParser.parse>;
    expect(() => {
      result = ProblemDetailsErrorParser.parse(createHttpError(500, body));
    }).not.toThrow();
    expect(result!.kind).toBe('server');
    expect(result!.title.length).toBeGreaterThan(0);
    expect(result!.detail.length).toBeGreaterThan(0);
    expect(JSON.stringify(result!)).not.toContain('private stack trace');
    expect(result!.conflicts).toEqual([]);
  });

  it('uses generic fallback fields for empty or whitespace ProblemDetails text', () => {
    const result = ProblemDetailsErrorParser.parse(createHttpError(400, {
      title: '  ',
      detail: '',
      type: 42,
      instance: null,
    }));
    expect(result.title.trim().length).toBeGreaterThan(0);
    expect(result.detail.trim().length).toBeGreaterThan(0);
    expect(result.type).toBeUndefined();
    expect(result.instance).toBeUndefined();
  });
});
