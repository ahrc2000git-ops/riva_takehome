// Application-wide providers for the standalone Resource Timeline bootstrap.
import { ApplicationConfig } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';

/** Standalone application configuration with Angular HttpClient and no router/forms dependency. */
export const appConfig: ApplicationConfig = {
  providers: [provideHttpClient()],
};
