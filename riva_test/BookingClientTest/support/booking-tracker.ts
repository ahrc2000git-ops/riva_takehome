// Per-test registry of only those booking IDs created by the run, with idempotent parent cancellation on teardown.
import { expect, type APIRequestContext } from '@playwright/test';

export class BookingTracker {
  private readonly bookingIds = new Set<string>();

  /**
   * Registers a newly created booking immediately so later assertion failures cannot bypass cleanup.
   * Inputs: non-empty API booking GUID. Output: the same GUID for convenient response assertions.
   */
  track(bookingId: string): string {
    expect(bookingId, 'A created booking must expose its API bookingId').toMatch(/^[0-9a-f-]{36}$/i);
    this.bookingIds.add(bookingId);
    return bookingId;
  }

  /**
   * Best-effort cancels only tracked parents, accepting success or an already-cancelled conflict.
   * Inputs: real Playwright API request context. Output: resolved cleanup or an aggregate unexpected-failure error.
   */
  async cancelAll(request: APIRequestContext): Promise<void> {
    const failures: string[] = [];
    for (const bookingId of [...this.bookingIds].reverse()) {
      try {
        const response = await request.delete(`/v1/bookings/${encodeURIComponent(bookingId)}`);
        if (![204, 409].includes(response.status())) {
          failures.push(`${bookingId}: HTTP ${response.status()} ${await response.text()}`);
        }
      } catch (error) {
        failures.push(`${bookingId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.bookingIds.clear();
    expect(failures, `Unexpected cleanup failures:\n${failures.join('\n')}`).toEqual([]);
  }
}
