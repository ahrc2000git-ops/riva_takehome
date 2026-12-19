// RxJS HTTP contracts for active, user, past, creation, and two-tier booking cancellation routes.
import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { API_BASE_URL } from '../api-base-url.token';
import type { BookingResponse } from '../models/booking-response';
import type { CreateBookingRequest } from '../models/create-booking-request';

@Injectable({ providedIn: 'root' })
export class BookingsApiService {
  private readonly apiBaseUrl = inject(API_BASE_URL).replace(/\/+$/, '');

  /**
   * Creates the booking API service with Angular's configured HTTP client.
   * Inputs: the injected HttpClient. Output: a stateless booking endpoint service.
   */
  constructor(private readonly http: HttpClient) {}

  /**
   * Loads active bookings with independently optional date and room filters.
   * Inputs: optional exact date and roomId strings; blank values are omitted.
   * Output: an Observable of booking responses with safely encoded query values.
   */
  getActiveBookings(date?: string, roomId?: string): Observable<BookingResponse[]> {
    let params = new HttpParams();
    params = BookingsApiService.withOptionalParam(params, 'date', date);
    params = BookingsApiService.withOptionalParam(params, 'roomId', roomId);
    return this.http.get<BookingResponse[]>(`${this.apiBaseUrl}/v1/bookings`, { params });
  }

  /**
   * Loads all bookings for one user without adding any query parameters.
   * Inputs: the userId path value. Output: an Observable of that user's API booking responses.
   */
  getUserBookings(userId: string): Observable<BookingResponse[]> {
    return this.http.get<BookingResponse[]>(`${this.apiBaseUrl}/v1/users/${encodeURIComponent(userId)}/bookings`);
  }

  /**
   * Loads past bookings using any combination of room, user, and UTC date filters.
   * Inputs: an optional filter object; undefined, null, and empty values are omitted.
   * Output: an Observable of past booking responses with safely encoded query values.
   */
  getPastBookings(
    filters?: { roomId?: string; userId?: string; date?: string },
  ): Observable<BookingResponse[]> {
    let params = new HttpParams();
    params = BookingsApiService.withOptionalParam(params, 'roomId', filters?.roomId);
    params = BookingsApiService.withOptionalParam(params, 'userId', filters?.userId);
    params = BookingsApiService.withOptionalParam(params, 'date', filters?.date);
    return this.http.get<BookingResponse[]>(`${this.apiBaseUrl}/v1/bookings/past`, { params });
  }

  /**
   * Sends exactly the supplied creation DTO as the JSON request body.
   * Inputs: roomId, userId, startUtc, and endUtc. Output: the created booking response Observable.
   */
  createBooking(request: CreateBookingRequest): Observable<BookingResponse> {
    return this.http.post<BookingResponse>(`${this.apiBaseUrl}/v1/bookings`, request);
  }

  /**
   * Cancels one parent booking without identity query parameters or request content.
   * Inputs: the bookingId path value. Output: an Observable<void> supporting an empty 204 response.
   */
  cancelBooking(bookingId: string): Observable<void> {
    return this.http.delete<void>(`${this.apiBaseUrl}/v1/bookings/${encodeURIComponent(bookingId)}`);
  }

  /**
   * Cancels one UTC day slot without identity query parameters or request content.
   * Inputs: encoded bookingId and slotId path values. Output: an Observable<void> supporting 204.
   */
  cancelBookingSlot(bookingId: string, slotId: string): Observable<void> {
    const path = `${this.apiBaseUrl}/v1/bookings/${encodeURIComponent(bookingId)}/slots/${encodeURIComponent(slotId)}`;
    return this.http.delete<void>(path);
  }

  /**
   * Appends one nonblank query value using HttpParams' safe encoding.
   * Inputs: current immutable parameters, query key, and an optional exact value.
   * Output: unchanged parameters for blank values or a new parameter set containing the value.
   */
  private static withOptionalParam(
    params: HttpParams,
    key: string,
    value: string | null | undefined,
  ): HttpParams {
    return value === undefined || value === null || value === '' ? params : params.set(key, value);
  }
}
