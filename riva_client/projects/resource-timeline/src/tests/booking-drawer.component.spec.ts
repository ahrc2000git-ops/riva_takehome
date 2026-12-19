// Component coverage for API-authoritative submission, advisory ghosts, exact DTOs, privacy-safe ProblemDetails, pending, and retry.
import { HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingsApiService } from 'booking-api';
import type { BookingResponse, CreateBookingRequest } from 'booking-api';
import {
  createTestBooking,
  createTestRooms,
  createTestSlot,
  createTestUsers,
} from '../../../booking-api/src/testing/booking-fixtures';
import { configureHttpTesting } from '../../../booking-api/src/testing/http-testing';
import { BookingDrawerComponent } from '../app/booking-drawer/booking-drawer.component';
import type { BookingDrawerSelection } from '../app/booking-drawer/booking-drawer-selection';
import type { BookingGhost } from '../app/booking-drawer/booking-ghost';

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

/** Asserts that no deleted frontend-generated status or validation banner is present. Inputs: fixture. Output: DOM assertions. */
function expectNoFrontendDrawerFeedback(fixture: ComponentFixture<BookingDrawerComponent>): void {
  expect(fixture.nativeElement.querySelector('[data-testid="drawer-ghost"]')).toBeNull();
  expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  expect(fixture.nativeElement.textContent).not.toContain('Valid selection required');
  expect(fixture.nativeElement.textContent).not.toContain('Check the booking window');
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

  it('emits an available advisory timeline ghost without rendering drawer status or validation feedback', () => {
    render();
    const ghosts: Array<BookingGhost | null> = [];
    component.ghostChanged.subscribe((ghost) => ghosts.push(ghost));

    setControl(fixture, 'startTime', '13:00');

    expect(component.ghostState).toBe('available');
    expect(ghosts.at(-1)).toEqual({
      roomId: 'room-1',
      startUtc: OPEN_SELECTION.startUtc,
      endUtc: OPEN_SELECTION.endUtc,
      state: 'available',
    });
    expectNoFrontendDrawerFeedback(fixture);
  });

  it('emits an occupied advisory ghost using off-day slots but shows no overlap alert before submission', () => {
    const conflicting = createTestBooking({
      startUtc: '2026-12-19T09:00:00Z', endUtc: '2026-12-19T12:00:00Z',
      slots: [createTestSlot({
        dateUtc: '2026-12-19', startUtc: '2026-12-19T09:00:00Z', endUtc: '2026-12-19T12:00:00Z',
      })],
    });
    render({
      roomId: 'room-1', startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z',
    }, [conflicting]);
    const ghosts: Array<BookingGhost | null> = [];
    component.ghostChanged.subscribe((ghost) => ghosts.push(ghost));
    setControl(fixture, 'startTime', '10:00');

    expect(component.ghostState).toBe('occupied');
    expect(ghosts.at(-1)?.state).toBe('occupied');
    expectNoFrontendDrawerFeedback(fixture);
  });

  it('uses half-open ghost overlap, excludes cancelled slots, and keeps incomplete input non-green without a banner', () => {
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
    expectNoFrontendDrawerFeedback(fixture);
  });

  it('keeps missing-active-user submission guarded without replacement frontend feedback', () => {
    render();
    fixture.componentRef.setInput('activeUser', null);
    fixture.detectChanges();

    expect(component.ghostState).toBe('invalid');
    expectNoFrontendDrawerFeedback(fixture);
    component.submit();
    expect(createBooking).not.toHaveBeenCalled();
    expectNoFrontendDrawerFeedback(fixture);
  });

  it.each(['roomId', 'startDate', 'startTime', 'endDate', 'endTime'])(
    'keeps a missing or unreadable %s prerequisite as a guarded no-op without a validation alert',
    (control) => {
      render();
      setControl(fixture, control, control === 'startDate' ? 'not-a-date' : '');

      component.submit();

      expect(createBooking).not.toHaveBeenCalled();
      expect(component.pending).toBe(false);
      expectNoFrontendDrawerFeedback(fixture);
    },
  );

  it('guards submission when the drawer is closed', () => {
    render();
    component.isOpen = false;
    component.submit();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it('keeps a locally occupied range advisory and occupied while its create request is pending, but still POSTs', () => {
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
    expectNoFrontendDrawerFeedback(fixture);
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

  it.each([
    {
      name: 'past start',
      startDate: '2026-12-17', startTime: '11:00', endDate: '2026-12-17', endTime: '11:15',
      startUtc: '2026-12-17T11:00:00Z', endUtc: '2026-12-17T11:15:00Z',
    },
    {
      name: 'off-grid minutes',
      startDate: '2026-12-17', startTime: '13:07', endDate: '2026-12-17', endTime: '14:00',
      startUtc: '2026-12-17T13:07:00Z', endUtc: '2026-12-17T14:00:00Z',
    },
    {
      name: 'reversed range',
      startDate: '2026-12-17', startTime: '14:00', endDate: '2026-12-17', endTime: '13:00',
      startUtc: '2026-12-17T14:00:00Z', endUtc: '2026-12-17T13:00:00Z',
    },
    {
      name: 'equal range',
      startDate: '2026-12-17', startTime: '13:00', endDate: '2026-12-17', endTime: '13:00',
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T13:00:00Z',
    },
    {
      name: 'disallowed short duration',
      startDate: '2026-12-17', startTime: '13:00', endDate: '2026-12-17', endTime: '13:05',
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T13:05:00Z',
    },
    {
      name: 'disallowed long duration',
      startDate: '2027-01-01', startTime: '13:00', endDate: '2027-01-20', endTime: '13:00',
      startUtc: '2027-01-01T13:00:00Z', endUtc: '2027-01-20T13:00:00Z',
    },
    {
      name: 'horizon violation',
      startDate: '2027-06-01', startTime: '13:00', endDate: '2027-06-01', endTime: '14:00',
      startUtc: '2027-06-01T13:00:00Z', endUtc: '2027-06-01T14:00:00Z',
    },
  ])('sends a structurally complete API-invalid $name to creation instead of blocking it locally', (example) => {
    render();
    setControl(fixture, 'startDate', example.startDate);
    setControl(fixture, 'startTime', example.startTime);
    setControl(fixture, 'endDate', example.endDate);
    setControl(fixture, 'endTime', example.endTime);

    component.submit();

    expect(createBooking).toHaveBeenCalledExactlyOnceWith({
      roomId: 'room-1',
      userId: 'user-2',
      startUtc: example.startUtc,
      endUtc: example.endUtc,
    });
    expect(component.pending).toBe(true);
  });

  it('shows no frontend overlap or domain-validation alert for semantically invalid known-overlap input before an API response', () => {
    const conflicting = createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
      slots: [createTestSlot({ startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z' })],
    });
    render(OPEN_SELECTION, [conflicting]);
    setControl(fixture, 'startTime', '11:07');
    setControl(fixture, 'endTime', '11:08');

    expectNoFrontendDrawerFeedback(fixture);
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

  it.each([
    { status: 400, title: 'API rejected the past start', detail: 'Exact API validation detail for 400.' },
    { status: 404, title: 'API could not find the room', detail: 'Exact API not-found detail for 404.' },
    { status: 500, title: 'API creation exploded', detail: 'Exact API server detail for 500.' },
  ])('renders exact distinct body-provided $status ProblemDetails title/detail without paraphrasing', ({ status, title, detail }) => {
    render();
    component.submit();
    createResponse.error(new HttpErrorResponse({
      status,
      error: { title, detail, instance: '/v1/bookings' },
    }));
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.querySelector('strong')?.textContent).toBe(title);
    expect(alert.querySelector('p')?.textContent).toBe(detail);
    expect(alert.textContent).not.toContain('Check the booking window');
    expect(component.isOpen).toBe(true);
    expect(component.pending).toBe(false);
  });

  it('retains every entered value on privacy-safe structured 409 and lists all UTC conflict windows in response order', () => {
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
    expect(alert.querySelector('strong')?.textContent).toBe('Room occupied');
    expect(alert.querySelector('p')?.textContent).toBe('Choose another UTC window.');
    const windows = Array.from(alert.querySelectorAll('li')).map((item) => item.textContent?.replace(/\s+/g, ' ').trim());
    expect(windows).toEqual([
      '2026-12-17T13:00:00Z → 2026-12-17T13:30:00Z',
      '2026-12-17T13:45:00Z → 2026-12-17T14:15:00Z',
    ]);
    expect(aside.textContent).not.toMatch(/Private One|private-id|bookedByUser/i);
    expect((aside.querySelector('[name="roomId"]') as HTMLSelectElement).value).toBe('room-1');
    expect((aside.querySelector('[name="startDate"]') as HTMLInputElement).value).toBe('2026-12-17');
    expect((aside.querySelector('[name="startTime"]') as HTMLInputElement).value).toBe('13:00');
    expect((aside.querySelector('[name="endDate"]') as HTMLInputElement).value).toBe('2026-12-17');
    expect((aside.querySelector('[name="endTime"]') as HTMLInputElement).value).toBe('14:00');
    expect(component.pending).toBe(false);
  });

  it('uses only the generic transport ProblemDetails fallback for a body-less offline status-0 failure', () => {
    render();
    component.submit();
    createResponse.error(new HttpErrorResponse({ status: 0, statusText: 'Unknown Error', error: null }));
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.querySelector('strong')?.textContent).toBe('Network connection unavailable');
    expect(alert.querySelector('p')?.textContent).toBe(
      'Could not connect to the server. Check your internet connection and retry.',
    );
    expect(alert.textContent).not.toMatch(/booking window|occupied|overlap|15-minute|future UTC/i);
    const retry = alert.querySelector('button') as HTMLButtonElement;
    expect(retry.textContent).toMatch(/Retry/i);

    createResponse = new Subject<BookingResponse>();
    retry.click();
    fixture.detectChanges();
    expect(createBooking).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect((fixture.nativeElement.querySelector('[name="startTime"]') as HTMLInputElement).value).toBe('13:00');
  });

  it.each([500, 503])('keeps input open with a usable retry after status %i failure and clears stale errors on retry', (status) => {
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

  it('dismisses temporary selection and advisory ghost without a create request', () => {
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

  describe('with the real BookingsApiService and Angular HTTP testing', () => {
    let http: HttpTestingController;

    beforeEach(() => {
      TestBed.resetTestingModule();
      configureHttpTesting();
      TestBed.configureTestingModule({ imports: [BookingDrawerComponent] });
      http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
      http.verify();
    });

    it('submits the drawer DTO through a real POST to the direct default absolute bookings URL', () => {
      render();

      component.submit();

      const request = http.expectOne('http://localhost:5050/v1/bookings');
      expect(request.request.method).toBe('POST');
      expect(request.request.urlWithParams).toBe('http://localhost:5050/v1/bookings');
      expect(request.request.body).toEqual({
        roomId: 'room-1',
        userId: 'user-2',
        startUtc: '2026-12-17T13:00:00Z',
        endUtc: '2026-12-17T14:00:00Z',
      });
      request.flush(createTestBooking(), { status: 201, statusText: 'Created' });
      expect(component.isOpen).toBe(false);
    });
  });
});
