// Captures exact Chromium response bodies at the CDP response stage and continues every live UI request unchanged.
import type { CDPSession, Page, Response } from '@playwright/test';

/**
 * Prepares a response waiter and passive Chromium body observer before a UI submission begins.
 * Inputs: real page, HTTP method, and exact API pathname. Output: a completion function returning the original response with stable body reads.
 */
export async function prepareResponseCapture(
  page: Page,
  method: 'POST' | 'DELETE',
  pathname: string,
): Promise<() => Promise<Response>> {
  const session = await page.context().newCDPSession(page);
  let resolveBody!: (body: string) => void;
  let rejectBody!: (error: Error) => void;
  const bodyCaptured = new Promise<string>((resolve, reject) => {
    resolveBody = resolve;
    rejectBody = reject;
  });

  const onRequestPaused = (event: {
    requestId: string;
    request: { method: string; url: string };
    responseStatusCode?: number;
  }): void => {
    const isTarget = event.responseStatusCode !== undefined && event.request.method === method &&
      requestPath(event.request.url) === pathname;
    if (!isTarget) {
      void session.send('Fetch.continueRequest', { requestId: event.requestId });
      return;
    }
    void capturePausedBody(session, event.requestId, event.responseStatusCode!)
      .then(async (rawBody) => {
        await session.send('Fetch.continueRequest', { requestId: event.requestId });
        resolveBody(rawBody);
      }, async (error: Error) => {
        await session.send('Fetch.continueRequest', { requestId: event.requestId }).catch(() => undefined);
        rejectBody(error);
      });
  };

  session.on('Fetch.requestPaused', onRequestPaused);
  await session.send('Fetch.enable', {
    patterns: [{ urlPattern: `*${pathname}`, requestStage: 'Response' }],
  });
  const responseReceived = page.waitForResponse((response) =>
    response.request().method() === method && requestPath(response.url()) === pathname);

  return async (): Promise<Response> => {
    try {
      const [response, rawBody] = await Promise.all([responseReceived, bodyCaptured]);
      installCachedBody(response, rawBody);
      return response;
    } finally {
      session.off('Fetch.requestPaused', onRequestPaused);
      await session.detach().catch(() => undefined);
    }
  };
}

/**
 * Obtains a paused response through the CDP operation designed for response-stage interception, without substituting content.
 * Inputs: passive CDP session, paused request ID, and real HTTP status. Output: exact decoded response text, empty for 204.
 */
async function capturePausedBody(
  session: CDPSession,
  requestId: string,
  status: number,
): Promise<string> {
  if (status === 204) {
    return '';
  }
  const result = await session.send('Fetch.getResponseBody', { requestId });
  return result.base64Encoded ? Buffer.from(result.body, 'base64').toString('utf8') : result.body;
}

/**
 * Memoizes an observed raw body on the original response so text and JSON assertions never need a second transport read.
 * Inputs: live Playwright response and its exact raw body. Output: no return value; all other response behavior is unchanged.
 */
function installCachedBody(response: Response, rawBody: string): void {
  Object.defineProperty(response, 'body', {
    configurable: true,
    value: async (): Promise<Buffer> => Buffer.from(rawBody, 'utf8'),
  });
}

/**
 * Extracts a URL pathname without treating query text as part of the route.
 * Inputs: absolute HTTP request URL. Output: normalized pathname or an unmatched empty string.
 */
function requestPath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}
