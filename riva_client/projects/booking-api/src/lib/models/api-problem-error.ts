// Sanitized, UI-ready representation of an RFC 7807 or transport failure.
import type { BookingConflictWindow } from './booking-conflict-window';

export interface ApiProblemError {
  status: number;
  kind: 'validation' | 'notFound' | 'conflict' | 'network' | 'server' | 'unknown';
  title: string;
  detail: string;
  type?: string;
  instance?: string;
  conflicts: BookingConflictWindow[];
  retryable: boolean;
}
