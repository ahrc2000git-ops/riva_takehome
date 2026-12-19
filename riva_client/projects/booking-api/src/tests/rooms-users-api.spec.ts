// HTTP contract tests for room pagination unwrapping and unchanged active-user list responses.
import { HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RoomsApiService, UsersApiService } from 'booking-api';
import type { PagedResponse, RoomResponse } from 'booking-api';
import { createTestRooms, createTestUsers } from '../testing/booking-fixtures';
import { configureHttpTesting } from '../testing/http-testing';

describe('RoomsApiService and UsersApiService', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    configureHttpTesting();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('GETs exactly page 1/pageSize 50 and unwraps only the room items', async () => {
    const rooms = createTestRooms();
    const response: PagedResponse<RoomResponse> = {
      items: rooms,
      page: 1,
      pageSize: 50,
      totalCount: 99,
      totalPages: 2,
    };
    const result = firstValueFrom(TestBed.inject(RoomsApiService).getAllRooms());

    const request = http.expectOne('/v1/rooms?page=1&pageSize=50');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.keys()).toEqual(['page', 'pageSize']);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('pageSize')).toBe('50');
    request.flush(response);

    await expect(result).resolves.toEqual(rooms);
  });

  it('GETs users with no query string and preserves the response array order unchanged', async () => {
    const users = createTestUsers();
    const result = firstValueFrom(TestBed.inject(UsersApiService).getActiveUsers());

    const request = http.expectOne('/v1/users');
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

  it('does not swallow or replace unexpected HTTP errors', async () => {
    const result = firstValueFrom(TestBed.inject(RoomsApiService).getAllRooms());
    const request = http.expectOne((candidate) => candidate.url === '/v1/rooms');
    request.flush({ title: 'Failure' }, { status: 500, statusText: 'Server Error' });

    await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(result).rejects.toMatchObject({ status: 500 });
  });
});
