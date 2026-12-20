// Shared exact HTTP, deadlock, RFC 7807 conflict-privacy, and app-specific visible-alert assertions for concurrency races.
import { expect, type Locator } from '@playwright/test';
import type { ProblemDetails } from './contracts/problem-details';
import type { UserResponse } from './contracts/user-response';
import type { UtcInterval } from './contracts/utc-interval';

/**
 * Compares the complete HTTP status distribution, rejecting missing, additional, or unclassified responses.
 * Inputs: all participant statuses and exact expected counts keyed by status. Output: assertions only.
 */
export function expectExactStatusTally(
  statuses: readonly number[],
  expected: Readonly<Record<number, number>>,
): void {
  const actual: Record<number, number> = {};
  for (const status of statuses) {
    actual[status] = (actual[status] ?? 0) + 1;
  }
  expect(actual).toEqual(expected);
}

/**
 * Rejects PostgreSQL deadlock SQLSTATE and textual deadlock evidence in every available response body.
 * Inputs: raw response/error bodies. Output: assertions only.
 */
export function expectNoDeadlockEvidence(rawBodies: readonly string[]): void {
  for (const body of rawBodies) {
    expect(body).not.toMatch(/40P01|deadlock/i);
  }
}

/**
 * Validates one creation-conflict ProblemDetails body, its covering UTC windows, exact keys, and participant privacy.
 * Inputs: raw 409 body, requested interval, and every participant user. Output: parsed conflict for matching UI assertions.
 */
export function expectCreationConflict(
  rawBody: string,
  range: UtcInterval,
  participantUsers: readonly UserResponse[],
): ProblemDetails {
  const problem = JSON.parse(rawBody) as ProblemDetails;
  expect(problem.title?.trim(), 'Conflict title must be non-empty').toBeTruthy();
  expect(problem.detail?.trim(), 'Conflict detail must be non-empty').toBeTruthy();
  expect(Array.isArray(problem.conflicts), 'Conflict must expose occupied UTC windows').toBe(true);
  const conflicts = problem.conflicts ?? [];
  expect(conflicts.length, 'Conflict windows must not be empty').toBeGreaterThan(0);
  for (const conflict of conflicts) {
    expect(Object.keys(conflict).sort()).toEqual(['endUtc', 'startUtc']);
  }
  expect(coveringConflict(problem, range), 'At least one occupied window must cover the requested range').toBeDefined();
  expectPrivacySafeText(rawBody, participantUsers);
  return problem;
}

/**
 * Matches an app's visible creation alert verbatim to its own API response and checks only alert/list privacy.
 * Inputs: alert locator, accessible conflict-list label, parsed response, requested range, and participants. Output: completed UI assertions.
 */
export async function expectCreationConflictAlert(
  alert: Locator,
  conflictListLabel: 'Occupied UTC windows' | 'Conflicting UTC windows',
  problem: ProblemDetails,
  range: UtcInterval,
  participantUsers: readonly UserResponse[],
): Promise<void> {
  await expect(alert).toBeVisible();
  await expect(alert.locator('strong')).toHaveText(problem.title);
  await expect(alert.locator('p')).toHaveText(problem.detail);
  const conflictList = alert.getByRole('list', { name: conflictListLabel, exact: true });
  await expect(conflictList).toBeVisible();
  const occupiedWindow = coveringConflict(problem, range);
  expect(occupiedWindow, 'The alert response must contain a window covering the requested range').toBeDefined();
  await expect(conflictList).toContainText(occupiedWindow!.startUtc);
  await expect(conflictList).toContainText(occupiedWindow!.endUtc);
  const visibleConflict = `${await alert.textContent() ?? ''} ${await conflictList.textContent() ?? ''}`;
  expectPrivacySafeText(visibleConflict, participantUsers);
}

/**
 * Finds an occupied window that fully covers the requested half-open range.
 * Inputs: parsed ProblemDetails and exact request range. Output: matching conflict or undefined.
 */
function coveringConflict(problem: ProblemDetails, range: UtcInterval): { startUtc: string; endUtc: string } | undefined {
  return problem.conflicts?.find((conflict) =>
    Date.parse(conflict.startUtc) <= Date.parse(range.startUtc) &&
    Date.parse(conflict.endUtc) >= Date.parse(range.endUtc));
}

/**
 * Ensures raw or visible conflict evidence contains no identity fields or any participant API identity.
 * Inputs: text to inspect and all participant users. Output: assertions only.
 */
function expectPrivacySafeText(text: string, participantUsers: readonly UserResponse[]): void {
  const forbiddenValues = [
    'bookedByUserId',
    'bookedByUserName',
    ...participantUsers.flatMap((user) => [user.userId, user.name]),
  ];
  for (const forbidden of forbiddenValues) {
    expect(text, `Conflict evidence must not expose ${forbidden}`).not.toContain(forbidden);
  }
}
