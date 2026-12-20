// Real Stays-origin browser fetch waves for concurrent booking creation and cancellation without Playwright request contexts.
import type { Page } from '@playwright/test';
import type { BrowserCreateRequest } from './contracts/browser-create-request';
import type { BrowserHttpResult } from './contracts/browser-http-result';

export class BrowserBookingClient {
  /** Creates a browser HTTP facade. Inputs: page already loaded from Riva Stays. Output: real CORS fetch operations. */
  constructor(private readonly page: Page) {}

  /**
   * Fires all booking creations together inside the loaded Stays page.
   * Inputs: index-preserving room/user/UTC requests. Output: one serializable result per request in participant order.
   */
  async createWave(requests: readonly BrowserCreateRequest[]): Promise<BrowserHttpResult[]> {
    return this.executeWave(requests);
  }

  /**
   * Fires one parent DELETE and all overlapping booking creations in one browser-side Promise.all wave.
   * Inputs: fixture booking ID and indexed POST requests. Output: POST results followed by the indexed DELETE result.
   */
  async cancelAndCreateWave(
    bookingId: string,
    requests: readonly BrowserCreateRequest[],
  ): Promise<BrowserHttpResult[]> {
    return this.executeWave(requests, bookingId);
  }

  /**
   * Executes a non-rejecting real fetch wave from the current Stays origin.
   * Inputs: indexed creations, optional parent booking to delete, and configured API origin. Output: ordered HTTP or transport evidence.
   */
  private async executeWave(
    requests: readonly BrowserCreateRequest[],
    cancellationBookingId?: string,
  ): Promise<BrowserHttpResult[]> {
    const apiBaseUrl = (process.env['API_BASE_URL'] ?? 'http://localhost:5050').replace(/\/$/, '');
    return this.page.evaluate(async ({ creations, deleteBookingId, baseUrl }): Promise<BrowserHttpResult[]> => {
      const operations: Array<{
        requestIndex: number;
        operation: 'POST' | 'DELETE';
        request?: BrowserCreateRequest;
      }> = creations.map((request) => ({
        requestIndex: request.requestIndex,
        operation: 'POST',
        request,
      }));
      if (deleteBookingId !== undefined) {
        operations.unshift({
          requestIndex: creations.length,
          operation: 'DELETE',
        });
      }

      const results = await Promise.all(operations.map(async (operation): Promise<BrowserHttpResult> => {
        const isCreation = operation.operation === 'POST';
        const path = isCreation
          ? '/v1/bookings'
          : `/v1/bookings/${encodeURIComponent(deleteBookingId!)}`;
        try {
          const response = await fetch(`${baseUrl}${path}`, {
            method: operation.operation,
            headers: isCreation ? { 'Content-Type': 'application/json' } : undefined,
            body: isCreation ? JSON.stringify({
              roomId: operation.request!.roomId,
              userId: operation.request!.userId,
              startUtc: operation.request!.startUtc,
              endUtc: operation.request!.endUtc,
            }) : undefined,
          });
          return {
            requestIndex: operation.requestIndex,
            operation: operation.operation,
            status: response.status,
            body: await response.text(),
            error: null,
          };
        } catch (error) {
          return {
            requestIndex: operation.requestIndex,
            operation: operation.operation,
            status: null,
            body: '',
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }));
      return results.sort((left, right) => left.requestIndex - right.requestIndex);
    }, { creations: requests, deleteBookingId: cancellationBookingId, baseUrl: apiBaseUrl });
  }
}
