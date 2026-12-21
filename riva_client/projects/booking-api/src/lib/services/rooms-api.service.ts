// RxJS HTTP access to the fixed first page of available room records.
import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL } from '../api-base-url.token';
import type { PagedResponse } from '../models/paged-response';
import type { RoomResponse } from '../models/room-response';

@Injectable({ providedIn: 'root' })
export class RoomsApiService {
  private readonly apiBaseUrl = inject(API_BASE_URL).replace(/\/+$/, '');

  /**
   * Creates the room API service with Angular's configured HTTP client.
   * Inputs: the injected HttpClient. Output: a stateless room endpoint service.
   */
  constructor(private readonly http: HttpClient) {}

  /**
   * Loads exactly page 1 with page size 50 and removes the pagination envelope.
   * Assumption: the venue has at most 50 rooms (the API's maximum page size), so one page holds
   * every room. Both apps need all rooms at once (timeline rows, per-room availability), so the
   * paging metadata is not used; a 51st room would not be shown. Pagination itself is demonstrated
   * at the API level (default pageSize=2 on GET /v1/rooms).
   * Inputs: none. Output: an Observable of room items in API order; HTTP errors propagate unchanged.
   */
  getAllRooms(): Observable<RoomResponse[]> {
    const params = new HttpParams().set('page', '1').set('pageSize', '50');
    return this.http.get<PagedResponse<RoomResponse>>(`${this.apiBaseUrl}/v1/rooms`, { params }).pipe(
      map((response) => response.items),
    );
  }
}
