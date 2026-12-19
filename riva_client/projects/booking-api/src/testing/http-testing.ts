// Shared Angular HttpClient testing configuration for booking-api service and component suites.
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

/**
 * Configures a fresh test module with the real HttpClient pipeline and a mock backend.
 * Inputs: none. Output: the configured Angular TestBed for the current test.
 */
export function configureHttpTesting(): void {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
}
