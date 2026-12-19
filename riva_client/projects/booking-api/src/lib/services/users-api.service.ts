// RxJS HTTP access to the API-defined list and ordering of active users.
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { API_BASE_URL } from '../api-base-url.token';
import type { UserResponse } from '../models/user-response';

@Injectable({ providedIn: 'root' })
export class UsersApiService {
  private readonly apiBaseUrl = inject(API_BASE_URL).replace(/\/+$/, '');

  /**
   * Creates the user API service with Angular's configured HTTP client.
   * Inputs: the injected HttpClient. Output: a stateless active-user endpoint service.
   */
  constructor(private readonly http: HttpClient) {}

  /**
   * Loads active users without filters, sorting, caching, or response transformation.
   * Inputs: none. Output: an Observable of the unchanged API array; HTTP errors propagate unchanged.
   */
  getActiveUsers(): Observable<UserResponse[]> {
    return this.http.get<UserResponse[]>(`${this.apiBaseUrl}/v1/users`);
  }
}
