// General browser-origin HTTP facade for reproducing backend verification requests from the loaded Riva Stays application.
import type { Page } from '@playwright/test';
import type { BrowserVerificationRequest } from './contracts/browser-verification-request';
import type { BrowserVerificationResponse } from './contracts/browser-verification-response';

export class BrowserVerificationClient {
  /** Creates a verification client. Inputs: page loaded from Riva Stays. Output: browser-origin request methods. */
  constructor(private readonly page: Page) {}

  /**
   * Executes one real browser fetch and captures its raw network headers through Playwright.
   * Inputs: HTTP method, API-relative path, and optional JSON body. Output: status, text, headers, and redirect evidence.
   */
  async request(
    method: BrowserVerificationRequest['method'],
    path: string,
    body?: unknown,
  ): Promise<BrowserVerificationResponse> {
    const pathname = path.split('?')[0]!;
    const rawResponse = this.page.waitForResponse((response) =>
      response.request().method() === method && new URL(response.url()).pathname === pathname);
    rawResponse.catch(() => undefined);
    const result = await this.wave([{ requestIndex: 0, method, path, body }]);
    const verification = result[0]!;
    if (verification.status === null) {
      return verification;
    }
    verification.headers = await (await rawResponse).allHeaders();
    verification.networkStatus = (await rawResponse).status();
    return verification;
  }

  /**
   * Releases indexed browser fetches together without allowing one rejection to discard the other results.
   * Inputs: request definitions. Output: serializable responses in original request-index order.
   */
  async wave(requests: readonly BrowserVerificationRequest[]): Promise<BrowserVerificationResponse[]> {
    const apiBaseUrl = (process.env['API_BASE_URL'] ?? 'http://localhost:5050').replace(/\/$/, '');
    return this.page.evaluate(async ({ definitions, baseUrl }): Promise<BrowserVerificationResponse[]> => {
      const results = await Promise.all(definitions.map(async (definition): Promise<BrowserVerificationResponse> => {
        try {
          const response = await fetch(`${baseUrl}${definition.path}`, {
            method: definition.method,
            headers: definition.body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: definition.body === undefined ? undefined : JSON.stringify(definition.body),
          });
          return {
            requestIndex: definition.requestIndex,
            status: response.status,
            networkStatus: null,
            body: await response.text(),
            headers: Object.fromEntries(response.headers),
            redirected: response.redirected,
            url: response.url,
            error: null,
          };
        } catch (error) {
          return {
            requestIndex: definition.requestIndex,
            status: null,
            networkStatus: null,
            body: '',
            headers: {},
            redirected: false,
            url: '',
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }));
      return results.sort((left, right) => left.requestIndex - right.requestIndex);
    }, { definitions: requests, baseUrl: apiBaseUrl });
  }
}
