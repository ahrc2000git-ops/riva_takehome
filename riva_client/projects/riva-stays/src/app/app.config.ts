// Application-wide providers for standalone Riva Stays and its direct shared-library HTTP calls.
import { provideHttpClient } from '@angular/common/http';
import type { ApplicationConfig } from '@angular/core';

/** Standalone application configuration with HttpClient and no development proxy. */
export const appConfig: ApplicationConfig = {
  providers: [provideHttpClient()],
};
