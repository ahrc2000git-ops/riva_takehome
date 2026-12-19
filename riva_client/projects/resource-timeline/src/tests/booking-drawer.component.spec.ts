// Component coverage for non-modal editing, advisory ghosts, exact creation DTOs, pending, conflicts, and retry.
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingsApiService } from 'booking-api';
import type { BookingResponse, CreateBookingRequest } from 'booking-api';
import {
  createTestBooking,
  createTestRooms,
  createTestSlot,
  createTestUsers,
} from '../../../booking-api/src/testing/booking-fixtures';
import { BookingDrawerComponent } from '../app/booking-drawer/booking-drawer.component';
import type { BookingDrawerSelection } from '../app/booking-drawer/booking-drawer-selection';

const NOW = '2026-12-17T12:00:00Z';
const OPEN_SELECTION: BookingDrawerSelection = {
  roomId: 'room-1',
  startUtc: '2026-12-17T13:00:00Z',
  endUtc: '2026-12-17T14:00:00Z',
};

/** Sets a native drawer control and emits its normal input/change events. Inputs: fixture, control name, value. Output: updated detected view. */
function setControl(fixture: ComponentFixture<BookingDrawerComponent>, name: string, value: string): void {
  const control = fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement | null;
  expect(control, `Missing drawer control ${name}`).not.toBeNull();
  control!.value = value;
  control!.dispatchEvent(new Event('input', { bubbles: true }));
  control!.dispatchEvent(new Event('change', { bubbles: true }));
  fixture.detectChanges();
}

/** Finds the drawer submit button. Inputs: fixture. Output: Create booking button. */
function createButton(fixture: ComponentFixture<BookingDrawerComponent>): HTMLButtonElement {
  const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
  const button = buttons.find((candidate) => /Create booking/i.test(candidate.textContent ?? ''));
  expect(button).toBeDefined();
  return button!;
}

describe('BookingDrawerComponent', () => {
  let fixture: ComponentFixture<BookingDrawerComponent>;
  let component: BookingDrawerComponent;
  let createBooking: ReturnType<typeof vi.fn>;
  let createResponse: Subject<BookingResponse>;

  /** Renders the drawer with deterministic API-shaped inputs. Inputs: optional selection and active bookings. Output: detected fixture. */
  function render(
    selection: BookingDrawerSelection | null = OPEN_SELECTION,
    activeBookings: BookingResponse[] = [],
  ): void {
    fixture = TestBed.createComponent(BookingDrawerComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('rooms', createTestRooms());
    fixture.componentRef.setInput('activeUser', createTestUsers()[1]);
    fixture.componentRef.setInput('selection', selection);
    fixture.componentRef.setInput('activeBookings', activeBookings);
    fixture.componentRef.setInput('visibleDateUtc', '2026-12-17');
    fixture.componentRef.setInput('nowUtc', NOW);
    fixture.detectChanges();
  }

  beforeEach(() => {
    createResponse = new Subject<BookingResponse>();
    createBooking = vi.fn(() => createResponse.asObservable());
    TestBed.configureTestingModule({
      imports: [BookingDrawerComponent],
      providers: [{ provide: BookingsApiService, useValue: { createBooking } }],
    });
  });

  it('is a non-modal labelled aside with UTC controls and 15-minute steps, leaving no native dialog', () => {
    render();
    const aside = fixture.nativeElement.querySelector('aside') as HTMLElement;
    expect(aside).not.toBeNull();
    expect(aside.getAttribute('aria-label')).toMatch(/booking/i);
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();
    expect((fixture.nativeElement.querySelector('[name="startTime"]') as HTMLInputElement).step).toBe('900');
    expect((fixture.nativeElement.querySelector('[name="endTime"]') as HTMLInputElement).step).toBe('900');
    expect(fixture.nativeElement.textContent).toContain('UTC');
    expect(fixture.nativeElement.textContent).toContain('13:00');
    expect(fixture.nativeElement.textContent).toContain('14:00');
  });

  it('shows a text-labelled available green ghost for valid open input', () => {
    render();
    const ghost = fixture.nativeElement.querySelector('[data-testid="drawer-ghost"]') as HTMLElement;
    expect(component.ghostState).toBe('available');
    expect(ghost.dataset['state']).toBe('available');
    expect(ghost.textContent).toMatch(/available|open/i);
  });

  it('shows a red occupied ghost for overlap outside the visible day using all loaded active slots', () => {
    const conflicting = createTestBooking({
      startUtc: '2026-12-19T09:00:00Z', endUtc: '2026-12-19T12:00:00Z',
      slots: [createTestSlot({
        dateUtc: '2026-12-19', startUtc: '2026-12-19T09:00:00Z', endUtc: '2026-12-19T12:00:00Z',
      })],
    });
    render({
      roomId: 'room-1', startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z',
    }, [conflicting]);

    const ghost = fixture.nativeElement.querySelector('[data-testid="drawer-ghost"]') as HTMLElement;
    expect(component.ghostState).toBe('occupied');
    expect(ghost.dataset['state']).toBe('occupied');
    expect(ghost.textContent).toMatch(/occupied|overlap/i);
  });

  it('uses half-open ghost overlap, excludes cancelled slots, and never marks incomplete input green', () => {
    const touching = createTestBooking({
      startUtc: OPEN_SELECTION.endUtc, endUtc: '2026-12-17T16:00:00Z',
      slots: [createTestSlot({
        startUtc: OPEN_SELECTION.endUtc, endUtc: '2026-12-17T16:00:00Z', status: 'Cancelled',
      })],
    });
    render(OPEN_SELECTION, [touching]);
    expect(component.ghostState).toBe('available');

    setControl(fixture, 'endTime', '');
    expect(component.ghostState).toBe('invalid');
    expect(fixture.nativeElement.querySelector('[data-testid="drawer-ghost"][data-state="available"]')).toBeNull();
    expect(fixture.nativeElement.textContent).toMatch(/complete|required|valid|end/i);
  });

  it('never presents an available green ghost without a current active user', () => {
    render();
    fixture.componentRef.setInput('activeUser', null);
    fixture.detectChanges();

    const ghost = fixture.nativeElement.querySelector('[data-testid="drawer-ghost"]') as HTMLElement;
    expect(component.ghostState).toBe('invalid');
    expect(ghost.dataset['state']).toBe('invalid');
    expect(ghost.dataset['state']).not.toBe('available');
    expect(ghost.textContent).not.toMatch(/available\s*\/\s*open/i);
    expect(fixture.nativeElement.textContent).toMatch(/active user/i);
    component.submit();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it('keeps a locally occupied range red and non-green while its create request is pending', () => {
    const conflicting = createTestBooking({
      startUtc: OPEN_SELECTION.startUtc,
      endUtc: OPEN_SELECTION.endUtc,
      slots: [createTestSlot({ startUtc: OPEN_SELECTION.startUtc, endUtc: OPEN_SELECTION.endUtc })],
    });
    render(OPEN_SELECTION, [conflicting]);
    expect(component.ghostState).toBe('occupied');

    component.submit();
    fixture.detectChanges();

    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(component.pending).toBe(true);
    expect(component.ghostState).toBe('occupied');
    const ghost = fixture.nativeElement.querySelector('[data-testid="drawer-ghost"]') as HTMLElement;
    expect(ghost.dataset['state']).toBe('occupied');
    expect(ghost.dataset['state']).not.toBe('available');
    expect(ghost.textContent).toMatch(/occupied|overlap/i);
  });

  it('submits exactly one active-user DTO in exact minute-only uppercase-Z UTC format and blocks duplicate submits', () => {
    render();
    const created: BookingResponse[] = [];
    component.bookingCreated.subscribe((booking) => created.push(booking));
    createButton(fixture).click();
    fixture.detectChanges();
    createButton(fixture).click();
    component.submit();

    const expected: CreateBookingRequest = {
      roomId: 'room-1', userId: 'user-2',
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
    };
    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(createBooking).toHaveBeenCalledWith(expected);
    expect(createButton(fixture).disabled).toBe(true);
    expect(created).toEqual([]);
  });

  it('closes and clears ghost/pending state after 201 and emits the created booking for shared refresh', () => {
    render();
    const created: BookingResponse[] = [];
    component.bookingCreated.subscribe((booking) => created.push(booking));
    component.submit();
    const booking = createTestBooking({
      roomId: 'room-1', bookedByUserId: 'user-2',
      startUtc: OPEN_SELECTION.startUtc, endUtc: OPEN_SELECTION.endUtc,
    });
    createResponse.next(booking);
    createResponse.complete();
    fixture.detectChanges();

    expect(created).toEqual([booking]);
    expect(component.isOpen).toBe(false);
    expect(component.pending).toBe(false);
    expect(component.ghostState).toBe('idle');
    expect(fixture.nativeElement.querySelector('aside')).toBeNull();
  });

  it('retains entered values on privacy-safe structured 409 and lists every returned UTC conflict window', () => {
    render();
    component.submit();
    createResponse.error(new HttpErrorResponse({
      status: 409,
      error: {
        title: 'Room occupied', detail: 'Choose another UTC window.',
        conflicts: [
          { startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T13:30:00Z', bookedByUserName: 'Private One' },
          { startUtc: '2026-12-17T13:45:00Z', endUtc: '2026-12-17T14:15:00Z', bookedByUserId: 'private-id' },
        ],
      },
    }));
    fixture.detectChanges();

    const aside = fixture.nativeElement.querySelector('aside') as HTMLElement;
    const alert = aside.querySelector('[role="alert"]') as HTMLElement;
    expect(aside).not.toBeNull();
    expect(alert.textContent).toContain('Room occupied');
    expect(alert.textContent).toContain('Choose another UTC window.');
    expect(alert.textContent).toContain('2026-12-17T13:00:00Z');
    expect(alert.textContent).toContain('2026-12-17T13:30:00Z');
    expect(alert.textContent).toContain('2026-12-17T13:45:00Z');
    expect(alert.textContent).toContain('2026-12-17T14:15:00Z');
    expect(aside.textContent).not.toMatch(/Private One|private-id|bookedByUser/i);
    expect((aside.querySelector('[name="startTime"]') as HTMLInputElement).value).toBe('13:00');
    expect((aside.querySelector('[name="endTime"]') as HTMLInputElement).value).toBe('14:00');
    expect(component.pending).toBe(false);
  });

  it.each([0, 500, 503])('keeps input open with a usable retry after status %i failure and clears stale errors on retry', (status) => {
    render();
    component.submit();
    createResponse.error(new HttpErrorResponse({ status, error: { title: 'Unavailable', detail: 'Please retry.' } }));
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain('Please retry.');
    const retry = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Retry/i.test(button.textContent ?? ''));
    expect(retry).toBeDefined();

    createResponse = new Subject<BookingResponse>();
    retry!.click();
    fixture.detectChanges();
    expect(createBooking).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect((fixture.nativeElement.querySelector('[name="startTime"]') as HTMLInputElement).value).toBe('13:00');
  });

  it('does not POST invalid input and preserves the drawer with readable validation feedback', () => {
    render();
    setControl(fixture, 'startTime', '12:00');
    component.submit();
    fixture.detectChanges();
    expect(createBooking).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('aside')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toMatch(/later than|current UTC/i);
  });

  it('dismisses temporary selection and ghost without a create request', () => {
    render();
    const dismissed: void[] = [];
    component.dismissed.subscribe(() => dismissed.push(undefined));
    const close = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Close|Cancel/i.test(button.textContent ?? ''));
    expect(close).toBeDefined();
    close!.click();
    fixture.detectChanges();

    expect(createBooking).not.toHaveBeenCalled();
    expect(dismissed).toHaveLength(1);
    expect(component.ghostState).toBe('idle');
    expect(fixture.nativeElement.querySelector('aside')).toBeNull();
  });
});
