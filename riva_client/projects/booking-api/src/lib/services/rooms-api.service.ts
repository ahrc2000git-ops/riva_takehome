// RxJS HTTP access to the fixed first page of available room records.
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import type { PagedResponse } from '../models/paged-response';
import type { RoomResponse } from '../models/room-response';

@Injectable({ providedIn: 'root' })
export class RoomsApiService {
  /**
   * Creates the room API service with Angular's configured HTTP client.
   * Inputs: the injected HttpClient. Output: a stateless room endpoint service.
   */
  constructor(private readonly http: HttpClient) {}

  /**
   * Loads exactly page 1 with page size 50 and removes the pagination envelope.
   * Inputs: none. Output: an Observable of room items in API order; HTTP errors propagate unchanged.
   */
  getAllRooms(): Observable<RoomResponse[]> {
    const params = new HttpParams().set('page', '1').set('pageSize', '50');
    return this.http.get<PagedResponse<RoomResponse>>('/v1/rooms', { params }).pipe(
      map((response) => response.items),
    );
  }
}
