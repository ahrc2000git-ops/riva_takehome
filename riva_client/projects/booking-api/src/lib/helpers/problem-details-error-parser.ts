// Pure privacy-safe normalization of RFC 7807 responses and HTTP transport failures.
import { HttpErrorResponse } from '@angular/common/http';
import type { ApiProblemError } from '../models/api-problem-error';
import type { BookingConflictWindow } from '../models/booking-conflict-window';

export class ProblemDetailsErrorParser {
  /**
   * Converts an Angular HTTP failure into a stable UI model without raw bodies or identity data.
   * Inputs: an HttpErrorResponse from an API or transport operation.
   * Output: a normalized ApiProblemError with classification, safe text, retryability, and UTC conflicts.
   */
  static parse(error: HttpErrorResponse): ApiProblemError {
    const status = Number.isFinite(error?.status) ? error.status : 0;
    const body = ProblemDetailsErrorParser.readProblemText(error?.error);
    const isErrorEvent = typeof ErrorEvent !== 'undefined' && error?.error instanceof ErrorEvent;
    const kind = ProblemDetailsErrorParser.classify(status, isErrorEvent);
    const normalizedStatus = kind === 'network' ? 0 : status;
    const fallback = ProblemDetailsErrorParser.fallbackFor(kind, normalizedStatus);
    const result: ApiProblemError = {
      status: normalizedStatus,
      kind,
      title: body.title ?? fallback.title,
      detail: body.detail ?? fallback.detail,
      conflicts: kind === 'conflict'
        ? ProblemDetailsErrorParser.readConflicts(body.conflicts)
        : [],
      retryable: kind === 'network' || kind === 'server',
    };

    if (body.type !== undefined) {
      result.type = body.type;
    }
    if (body.instance !== undefined) {
      result.instance = body.instance;
    }
    return result;
  }

  /**
   * Maps an HTTP status and transport marker to the normalized error category.
   * Inputs: numeric HTTP status and whether Angular supplied an ErrorEvent.
   * Output: validation, notFound, conflict, network, server, or unknown.
   */
  private static classify(status: number, isErrorEvent: boolean): ApiProblemError['kind'] {
    if (status === 0 || isErrorEvent) {
      return 'network';
    }
    if (status === 400) {
      return 'validation';
    }
    if (status === 404) {
      return 'notFound';
    }
    if (status === 409) {
      return 'conflict';
    }
    if (status >= 500 && status <= 599) {
      return 'server';
    }
    return 'unknown';
  }

  /**
   * Selects friendly category-specific text for absent or unsafe response bodies.
   * Inputs: normalized category and HTTP status for generic diagnostics.
   * Output: nonempty title and detail strings suitable for accessible UI rendering.
   */
  private static fallbackFor(
    kind: ApiProblemError['kind'],
    status: number,
  ): { title: string; detail: string } {
    switch (kind) {
      case 'validation':
        return { title: 'Bad Request', detail: 'Check the supplied values and try again.' };
      case 'notFound':
        return { title: 'Not Found', detail: 'The requested resource could not be found.' };
      case 'conflict':
        return { title: 'Conflict', detail: 'The requested UTC window is no longer available.' };
      case 'network':
        return {
          title: 'Network connection unavailable',
          detail: 'Could not connect to the server. Check your internet connection and retry.',
        };
      case 'server':
        return {
          title: 'Server unavailable',
          detail: 'The server could not complete the request. Please retry later.',
        };
      case 'unknown':
        return {
          title: 'Request failed',
          detail: `The request could not be completed (status ${status}).`,
        };
    }
  }

  /**
   * Reads only nonempty RFC 7807 string fields from an object response.
   * Inputs: the untrusted raw error body.
   * Output: a fresh allowlisted text object; non-object and array bodies produce an empty object.
   */
  private static readProblemText(body: unknown): {
    title?: string;
    detail?: string;
    type?: string;
    instance?: string;
    conflicts?: unknown;
  } {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return {};
    }

    const candidate = body as Record<string, unknown>;
    return {
      title: ProblemDetailsErrorParser.nonemptyString(candidate['title']),
      detail: ProblemDetailsErrorParser.nonemptyString(candidate['detail']),
      type: ProblemDetailsErrorParser.nonemptyString(candidate['type']),
      instance: ProblemDetailsErrorParser.nonemptyString(candidate['instance']),
      conflicts: candidate['conflicts'],
    };
  }

  /**
   * Copies only well-formed UTC bounds from every valid conflict entry, retaining response order.
   * Inputs: an untrusted conflicts value from a 409 body.
   * Output: fresh privacy-safe conflict windows; malformed entries and non-arrays are ignored.
   */
  private static readConflicts(value: unknown): BookingConflictWindow[] {
    if (!Array.isArray(value)) {
      return [];
    }

    const conflicts: BookingConflictWindow[] = [];
    for (const entry of value) {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
        continue;
      }
      const candidate = entry as Record<string, unknown>;
      const startUtc = ProblemDetailsErrorParser.nonemptyString(candidate['startUtc']);
      const endUtc = ProblemDetailsErrorParser.nonemptyString(candidate['endUtc']);
      if (startUtc !== undefined && endUtc !== undefined) {
        conflicts.push({ startUtc, endUtc });
      }
    }
    return conflicts;
  }

  /**
   * Preserves a nonempty string while rejecting empty, whitespace, and non-string values.
   * Inputs: one untrusted response field.
   * Output: the original nonempty string, or undefined when it cannot be shown safely.
   */
  private static nonemptyString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
  }
}
