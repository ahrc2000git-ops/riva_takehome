// Compile-time and runtime checks that every locked contract, including the root-provided API origin token, is public.
import { InjectionToken } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import {
  ActiveUserStoreService,
  API_BASE_URL,
  BookingsApiService,
  BookingValidationHelper,
  CancelBookingDialogComponent,
  ProblemDetailsErrorParser,
  RoomsApiService,
  UsersApiService,
  UtcTimeHelper,
} from 'booking-api';
import type {
  ApiProblemError,
  BookingCancellationResult,
  BookingConflictWindow,
  BookingResponse,
  BookingSlotResponse,
  BookingStatus,
  CreateBookingRequest,
  PagedResponse,
  RoomResponse,
  UserResponse,
} from 'booking-api';

describe('booking-api public contracts', () => {
  it('exports every runtime service, helper, and component from the public entry point', () => {
    expect(RoomsApiService).toBeTypeOf('function');
    expect(UsersApiService).toBeTypeOf('function');
    expect(BookingsApiService).toBeTypeOf('function');
    expect(ActiveUserStoreService).toBeTypeOf('function');
    expect(UtcTimeHelper).toBeTypeOf('function');
    expect(BookingValidationHelper).toBeTypeOf('function');
    expect(ProblemDetailsErrorParser).toBeTypeOf('function');
    expect(CancelBookingDialogComponent).toBeTypeOf('function');
  });

  it('publicly exports API_BASE_URL as a runtime root-provided token with an overridable direct default', () => {
    expect(API_BASE_URL).toBeInstanceOf(InjectionToken);
    expect(TestBed.inject(API_BASE_URL)).toBe('http://localhost:5050');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: 'https://api.example.test/' }],
    });
    expect(TestBed.inject(API_BASE_URL)).toBe('https://api.example.test/');
  });

  it('accepts the exact DTO field types, string timestamps, and generic pagination envelope', () => {
    const room: RoomResponse = { roomId: 'r1', roomName: 'Room One' };
    const page: PagedResponse<RoomResponse> = {
      items: [room],
      page: 1,
      pageSize: 50,
      totalCount: 1,
      totalPages: 1,
    };
    const user: UserResponse = { userId: 'u1', name: 'Ada' };
    const slot: BookingSlotResponse = {
      bookingSlotId: 's1',
      dateUtc: '2026-12-17',
      startUtc: '2026-12-17T10:00:00Z',
      endUtc: '2026-12-17T10:15:00Z',
      status: 'Upcoming',
    };
    const booking: BookingResponse = {
      bookingId: 'b1',
      roomId: room.roomId,
      roomName: room.roomName,
      bookedByUserId: user.userId,
      bookedByUserName: user.name,
      startUtc: slot.startUtc,
      endUtc: slot.endUtc,
      createdAtUtc: '2026-12-01T08:30:45.123Z',
      status: 'Upcoming',
      slots: [slot],
    };
    const request: CreateBookingRequest = {
      roomId: room.roomId,
      userId: user.userId,
      startUtc: '2026-12-17T10:00:00Z',
      endUtc: '2026-12-17T10:15:00Z',
    };

    expect(page.items).toEqual([room]);
    expect(booking.slots).toEqual([slot]);
    expect(request.startUtc).toBe('2026-12-17T10:00:00Z');
  });

  it('locks the lifecycle status union and privacy-safe normalized error/result shapes', () => {
    const statuses: BookingStatus[] = ['Upcoming', 'InProgress', 'Past', 'Cancelled'];
    // @ts-expect-error The backend has no Pending lifecycle state.
    const invalidStatus: BookingStatus = 'Pending';
    const conflict: BookingConflictWindow = {
      startUtc: '2026-12-17T10:00:00Z',
      endUtc: '2026-12-17T11:00:00Z',
    };
    // @ts-expect-error Conflict windows deliberately cannot expose booker identity.
    const leakingConflict: BookingConflictWindow = { ...conflict, bookedByUserId: 'private' };
    const problem: ApiProblemError = {
      status: 409,
      kind: 'conflict',
      title: 'Conflict',
      detail: 'The room is occupied.',
      type: 'https://example.test/conflict',
      instance: '/v1/bookings',
      conflicts: [conflict],
      retryable: false,
    };
    const result: BookingCancellationResult = {
      scope: 'slot',
      bookingId: 'b1',
      slotId: 's1',
    };

    expect(statuses).toHaveLength(4);
    expect(invalidStatus).toBe('Pending');
    expect(leakingConflict).toBeDefined();
    expect(problem.conflicts).toEqual([conflict]);
    expect(result.scope).toBe('slot');
  });
});
