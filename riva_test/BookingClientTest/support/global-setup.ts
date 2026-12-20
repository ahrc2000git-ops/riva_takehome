// One lightweight live-service preflight that fails clearly before scenarios without replacing any journey assertion.
import { request } from '@playwright/test';

/**
 * Verifies that both manually started Angular applications and the API are reachable.
 * Inputs: optional endpoint environment overrides with locked localhost defaults. Output: resolved setup or actionable error.
 */
export default async function globalSetup(): Promise<void> {
  const context = await request.newContext();
  const endpoints = [
    ['Resource Timeline', process.env['TIMELINE_BASE_URL'] ?? 'http://localhost:4200'],
    ['Riva Stays', process.env['STAYS_BASE_URL'] ?? 'http://localhost:4201'],
    ['Booking API', `${process.env['API_BASE_URL'] ?? 'http://localhost:5050'}/v1/rooms?page=1&pageSize=50`],
  ] as const;
  try {
    for (const [name, url] of endpoints) {
      try {
        const response = await context.get(url, { timeout: 10_000 });
        if (!response.ok()) {
          throw new Error(`HTTP ${response.status()} ${await response.text()}`);
        }
      } catch (error) {
        throw new Error(
          `${name} is unavailable at ${url}. Start PostgreSQL, the .NET API, and both Angular apps before npm test. ` +
          `${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  } finally {
    await context.dispose();
  }
}
