// Root-provided, overridable configuration for the absolute Riva Booking API origin.
import { InjectionToken } from '@angular/core';

/**
 * Supplies the direct API origin without requiring an application-level provider.
 * Inputs: none; tests or applications may override the token through Angular DI.
 * Output: the default http://localhost:5050 origin or the configured string value.
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => 'http://localhost:5050',
});
