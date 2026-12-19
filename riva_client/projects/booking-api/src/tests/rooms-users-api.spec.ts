// HTTP contract tests for direct absolute room/user URLs, pagination, response order, and base-url overrides.
import { HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_URL, RoomsApiService, UsersApiService } from 'booking-api';
import type { PagedResponse, RoomResponse } from 'booking-api';
import { createTestRooms, createTestUsers } from '../testing/booking-fixtures';
import { configureHttpTesting } from '../testing/http-testing';

const DEFAULT_API_URL = 'http://localhost:5050';

describe('RoomsApiService and UsersApiService', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    configureHttpTesting();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('GETs the direct absolute page 1/pageSize 50 URL and unwraps only the room items', async () => {
    const rooms = createTestRooms();
    const response: PagedResponse<RoomResponse> = {
      items: rooms,
      page: 1,
      pageSize: 50,
      totalCount: 99,
      totalPages: 2,
    };
    const result = firstValueFrom(TestBed.inject(RoomsApiService).getAllRooms());

    const request = http.expectOne(`${DEFAULT_API_URL}/v1/rooms?page=1&pageSize=50`);
    expect(request.request.method).toBe('GET');
    expect(request.request.url).toBe(`${DEFAULT_API_URL}/v1/rooms`);
    expect(request.request.params.keys()).toEqual(['page', 'pageSize']);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('pageSize')).toBe('50');
    request.flush(response);

    await expect(result).resolves.toEqual(rooms);
  });

  it('GETs users from the direct absolute URL with no query string and preserves API array order', async () => {
    const users = createTestUsers();
    const result = firstValueFrom(TestBed.inject(UsersApiService).getActiveUsers());

    const request = http.expectOne(`${DEFAULT_API_URL}/v1/users`);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.keys()).toEqual([]);
    request.flush(users);

    await expect(result).resolves.toEqual(users);
    await expect(result).resolves.toMatchObject([
      { userId: 'user-1' },
      { userId: 'user-2' },
      { userId: 'user-3' },
    ]);
  });

  it('does not swallow or replace unexpected direct-URL HTTP errors', async () => {
    const result = firstValueFrom(TestBed.inject(RoomsApiService).getAllRooms());
    const request = http.expectOne((candidate) => candidate.url === `${DEFAULT_API_URL}/v1/rooms`);
    request.flush({ title: 'Failure' }, { status: 500, statusText: 'Server Error' });

    await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(result).rejects.toMatchObject({ status: 500 });
  });

  it.each([
    ['https://api.example.test', 'without a trailing slash'],
    ['https://api.example.test/', 'with one trailing slash'],
    ['https://api.example.test///', 'with several trailing slashes'],
  ])('normalizes a custom room and user API origin %s', async (baseUrl) => {
    TestBed.resetTestingModule();
    configureHttpTesting();
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: baseUrl }],
    });
    http = TestBed.inject(HttpTestingController);

    const roomsResult = firstValueFrom(TestBed.inject(RoomsApiService).getAllRooms());
    const roomsRequest = http.expectOne('https://api.example.test/v1/rooms?page=1&pageSize=50');
    expect(roomsRequest.request.url).toBe('https://api.example.test/v1/rooms');
    roomsRequest.flush({ items: [], page: 1, pageSize: 50, totalCount: 0, totalPages: 0 });
    await expect(roomsResult).resolves.toEqual([]);

    const usersResult = firstValueFrom(TestBed.inject(UsersApiService).getActiveUsers());
    http.expectOne('https://api.example.test/v1/users').flush([]);
    await expect(usersResult).resolves.toEqual([]);
  });
});
