// Shared Playwright fixture owning one real API context and guaranteeing per-test tracked-booking teardown.
import { test as base, request } from '@playwright/test';
import { BookingTracker } from './booking-tracker';
import { LiveApiClient } from './live-api-client';

interface LiveFixtures {
  api: LiveApiClient;
}

export const test = base.extend<LiveFixtures>({
  api: async ({}, use) => {
    const context = await request.newContext({
      baseURL: process.env['API_BASE_URL'] ?? 'http://localhost:5050',
    });
    const api = new LiveApiClient(context, new BookingTracker());
    try {
      await use(api);
    } finally {
      await api.cleanup();
      await context.dispose();
    }
  },
});

export { expect } from '@playwright/test';
