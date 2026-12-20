// Native Reserve dialog tests for template documentation, prefill, ungated creation, pending safety, ProblemDetails, privacy, and retry.
/// <reference types="vite/client" />
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingsApiService } from 'booking-api';
import type { BookingResponse, CreateBookingRequest, UserResponse } from 'booking-api';
import {
  createTestBooking,
  createTestRooms,
  createTestUsers,
} from '../../../booking-api/src/testing/booking-fixtures';
import { ReserveDialogComponent } from '../app/reserve/reserve-dialog.component';
import type { UtcInterval } from '../app/finder/utc-interval';

const NOW = '2026-12-17T10:07:44Z';
const SELECTED: UtcInterval = {
  startUtc: '2026-12-18T13:00:00Z', endUtc: '2026-12-18T15:00:00Z',
};
const reserveDialogTemplates = import.meta.glob('../app/reserve/reserve-dialog.component.html', {
  eager: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>;

/** Sets one Reserve control, adding a programmatic off-grid option where necessary. Inputs: fixture, name, value. Output: detected edited dialog. */
function setControl(fixture: ComponentFixture<ReserveDialogComponent>, name: string, value: string): void {
  const control = fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement | null;
  expect(control, `Missing Reserve control ${name}`).not.toBeNull();
  if (control instanceof HTMLSelectElement && value !== '' && !Array.from(control.options).some((option) => option.value === value)) {
    control.add(new Option(value, value));
  }
  control!.value = value;
  control!.dispatchEvent(new Event('input', { bubbles: true }));
  control!.dispatchEvent(new Event('change', { bubbles: true }));
  fixture.detectChanges();
}

/** Reads the four editable UTC values. Inputs: fixture. Output: their current native-control values. */
function controlValues(fixture: ComponentFixture<ReserveDialogComponent>): string[] {
  return ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'].map((name) =>
    (fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement).value);
}

describe('ReserveDialogComponent', () => {
  let fixture: ComponentFixture<ReserveDialogComponent>;
  let component: ReserveDialogComponent;
  let createBooking: ReturnType<typeof vi.fn>;
  let createResponse: Subject<BookingResponse>;
  let activeUser: UserResponse;

  /** Renders and opens the native dialog with deterministic room/user/range/mode inputs. Inputs: selected range, displayed windows, and explicit/implicit discriminator. Output: detected modal. */
  function render(
    selectedRange: UtcInterval = SELECTED,
    openWindows: UtcInterval[] = [selectedRange],
    prefillMode: 'explicit' | 'implicit-today' = 'implicit-today',
  ): void {
    fixture = TestBed.createComponent(ReserveDialogComponent);
    component = fixture.componentInstance;
    // Initialize the discriminator before opening; subsequent synchronization tests update it at the component boundary.
    Object.assign(component, { prefillMode });
    fixture.componentRef.setInput('room', createTestRooms()[0]);
    fixture.componentRef.setInput('activeUser', activeUser);
    fixture.componentRef.setInput('selectedRange', selectedRange);
    fixture.componentRef.setInput('openWindows', openWindows);
    fixture.componentRef.setInput('nowUtc', NOW);
    fixture.detectChanges();
    component.open();
    fixture.detectChanges();
  }

  beforeEach(() => {
    activeUser = createTestUsers()[1];
    createResponse = new Subject<BookingResponse>();
    createBooking = vi.fn(() => createResponse.asObservable());
    TestBed.configureTestingModule({
      imports: [ReserveDialogComponent],
      providers: [{ provide: BookingsApiService, useValue: { createBooking } }],
    });
  });

  it('begins the HTML template with a summary comment documenting the native Reserve dialog', () => {
    const template = reserveDialogTemplates['../app/reserve/reserve-dialog.component.html'];
    expect(template).toBeDefined();
    expect(template).toMatch(/^<!--\s*Native Reserve dialog\b[\s\S]*?-->/);
  });

  it('opens a native accessible dialog with the fixed API suite and no redundant dialog ARIA', () => {
    render();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const heading = dialog.querySelector('h2') as HTMLHeadingElement;
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('closedby')).toBe('any');
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(dialog.hasAttribute('role')).toBe(false);
    expect(dialog.hasAttribute('aria-modal')).toBe(false);
    expect(heading.textContent).toBe('Reserve The North Suite');
    expect(dialog.textContent).toContain('The North Suite');
    expect(dialog.textContent).toContain('Grace');
  });

  it('prefills the complete selected range when it is entirely open', () => {
    render();
    expect(controlValues(fixture)).toEqual(['2026-12-18', '13:00', '2026-12-18', '15:00']);
  });

  it('prefills the earliest open interval for an implicit remaining-Today range with multiple windows', () => {
    const implicitToday: UtcInterval = {
      startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-18T00:00:00Z',
    };
    const earliest = { startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-17T11:00:00Z' };
    const later = { startUtc: '2026-12-17T12:00:00Z', endUtc: '2026-12-18T00:00:00Z' };
    render(implicitToday, [later, earliest]);
    expect(controlValues(fixture)).toEqual(['2026-12-17', '10:15', '2026-12-17', '11:00']);
  });

  it.each([
    {
      occupancy: 'partial occupancy with earlier and later open windows',
      windows: [
        { startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T11:00:00Z' },
        { startUtc: '2026-12-18T14:00:00Z', endUtc: '2026-12-18T18:00:00Z' },
      ],
    },
    { occupancy: 'no complete-range open window', windows: [] },
  ])('prefills every explicit field exactly despite $occupancy', ({ windows }) => {
    render(SELECTED, windows, 'explicit');
    expect(controlValues(fixture)).toEqual(['2026-12-18', '13:00', '2026-12-18', '15:00']);
    expect(component.selectedRange).toEqual(SELECTED);
  });

  it('synchronizes a newly authoritative explicit range without redirecting to partial open windows', () => {
    render(SELECTED, [SELECTED], 'explicit');
    const replacement = { startUtc: '2026-12-19T16:00:00Z', endUtc: '2026-12-19T19:00:00Z' };
    fixture.componentRef.setInput('selectedRange', replacement);
    fixture.componentRef.setInput('openWindows', [
      { startUtc: '2026-12-19T16:00:00Z', endUtc: '2026-12-19T17:00:00Z' },
      { startUtc: '2026-12-19T18:00:00Z', endUtc: '2026-12-19T20:00:00Z' },
    ]);
    fixture.detectChanges();

    expect(controlValues(fixture)).toEqual(['2026-12-19', '16:00', '2026-12-19', '19:00']);
    expect((fixture.nativeElement.querySelector('[name="checkInTime"]') as HTMLSelectElement).selectedOptions[0]?.value)
      .toBe('16:00');
    expect((fixture.nativeElement.querySelector('[name="checkOutTime"]') as HTMLSelectElement).selectedOptions[0]?.value)
      .toBe('19:00');
    expect(component.room.roomId).toBe('room-1');
    expect(fixture.nativeElement.querySelector('dialog').open).toBe(true);
  });

  it('synchronizes back to chronological implicit earliest-open prefill when the outer mode becomes all blank', () => {
    render(SELECTED, [SELECTED], 'explicit');
    const implicitToday = { startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-18T00:00:00Z' };
    Object.assign(component, { prefillMode: 'implicit-today' });
    fixture.componentRef.setInput('selectedRange', implicitToday);
    fixture.componentRef.setInput('openWindows', [
      { startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z' },
      { startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-17T11:00:00Z' },
    ]);
    fixture.detectChanges();

    expect(controlValues(fixture)).toEqual(['2026-12-17', '10:15', '2026-12-17', '11:00']);
    expect(component.room.roomId).toBe('room-1');
  });

  it('does not overwrite modal-local edits for unrelated clock, active-user, or occupancy identity changes', () => {
    render(SELECTED, [SELECTED], 'explicit');
    setControl(fixture, 'checkInTime', '13:30');
    fixture.componentRef.setInput('nowUtc', '2026-12-17T10:08:44Z');
    fixture.componentRef.setInput('activeUser', createTestUsers()[2]);
    fixture.componentRef.setInput('openWindows', [{ ...SELECTED }]);
    fixture.detectChanges();

    expect(controlValues(fixture)).toEqual(['2026-12-18', '13:30', '2026-12-18', '15:00']);
  });

  it('keeps native time values, selected options, and blank placeholders synchronized after open and local edits', () => {
    render(SELECTED, [SELECTED], 'explicit');
    for (const [name, expected] of [['checkInTime', '13:00'], ['checkOutTime', '15:00']] as const) {
      const select = fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLSelectElement;
      expect(select.value).toBe(expected);
      expect(select.selectedOptions[0]?.value).toBe(expected);
      expect(select.options[0].selected).toBe(false);
    }

    setControl(fixture, 'checkInTime', '13:30');
    let checkIn = fixture.nativeElement.querySelector('[name="checkInTime"]') as HTMLSelectElement;
    expect(checkIn.value).toBe('13:30');
    expect(checkIn.selectedOptions[0]?.value).toBe('13:30');
    expect(Array.from(checkIn.options).filter((option) => option.selected)).toHaveLength(1);

    setControl(fixture, 'checkInTime', '');
    checkIn = fixture.nativeElement.querySelector('[name="checkInTime"]') as HTMLSelectElement;
    expect(checkIn.value).toBe('');
    expect(checkIn.options[0].textContent).toBe('Select time');
    expect(checkIn.options[0].selected).toBe(true);
    expect(checkIn.selectedOptions[0]).toBe(checkIn.options[0]);
  });

  it('submits exactly the active-user DTO in minute-only uppercase-Z UTC and deduplicates pending requests', () => {
    render();
    component.submit();
    component.submit();
    component.submit();
    const expected: CreateBookingRequest = {
      roomId: 'room-1', userId: 'user-2',
      startUtc: '2026-12-18T13:00:00Z', endUtc: '2026-12-18T15:00:00Z',
    };
    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(createBooking).toHaveBeenCalledWith(expected);
    expect(component.pending).toBe(true);
    const submit = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Reserve/i.test(button.textContent ?? ''));
    expect(submit?.disabled).toBe(true);
  });

  it.each([
    {
      name: 'past range', values: ['2026-12-17', '10:00', '2026-12-17', '11:00'],
      startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-17T11:00:00Z',
    },
    {
      name: 'reversed range', values: ['2026-12-18', '15:00', '2026-12-18', '13:00'],
      startUtc: '2026-12-18T15:00:00Z', endUtc: '2026-12-18T13:00:00Z',
    },
    {
      name: 'equal range', values: ['2026-12-18', '13:00', '2026-12-18', '13:00'],
      startUtc: '2026-12-18T13:00:00Z', endUtc: '2026-12-18T13:00:00Z',
    },
    {
      name: 'off-grid range', values: ['2026-12-18', '13:07', '2026-12-18', '15:00'],
      startUtc: '2026-12-18T13:07:00Z', endUtc: '2026-12-18T15:00:00Z',
    },
    {
      name: 'sub-15-minute range', values: ['2026-12-18', '13:00', '2026-12-18', '13:05'],
      startUtc: '2026-12-18T13:00:00Z', endUtc: '2026-12-18T13:05:00Z',
    },
    {
      name: 'over-14-day range', values: ['2026-12-18', '13:00', '2027-01-02', '13:00'],
      startUtc: '2026-12-18T13:00:00Z', endUtc: '2027-01-02T13:00:00Z',
    },
    {
      name: 'beyond-90-day range', values: ['2027-06-01', '13:00', '2027-06-01', '15:00'],
      startUtc: '2027-06-01T13:00:00Z', endUtc: '2027-06-01T15:00:00Z',
    },
  ])('sends a complete semantically invalid $name to POST instead of locally validating it', ({ values, startUtc, endUtc }) => {
    render();
    ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'].forEach((name, index) =>
      setControl(fixture, name, values[index]));
    component.submit();
    expect(createBooking).toHaveBeenCalledExactlyOnceWith({
      roomId: 'room-1', userId: 'user-2', startUtc, endUtc,
    });
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });

  it('does not use known local occupancy as an early-return creation gate', () => {
    render(SELECTED, [], 'explicit');
    component.submit();
    expect(createBooking).toHaveBeenCalledExactlyOnceWith({
      roomId: 'room-1', userId: 'user-2', startUtc: SELECTED.startUtc, endUtc: SELECTED.endUtc,
    });
  });

  it.each(['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'])(
    'keeps missing %s input as a quiet guarded no-op',
    (control) => {
      render();
      setControl(fixture, control, '');
      component.submit();
      expect(createBooking).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    },
  );

  it('guards a missing active user without inventing a validation banner', () => {
    render();
    fixture.componentRef.setInput('activeUser', null);
    fixture.detectChanges();
    component.submit();
    expect(createBooking).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });

  it('prevents idle and Escape dismissal while pending, then closes and emits once on 201', () => {
    render();
    const created: BookingResponse[] = [];
    component.bookingCreated.subscribe((booking) => created.push(booking));
    component.submit();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    component.dismiss();
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(dialog.open).toBe(true);
    expect(cancel.defaultPrevented).toBe(true);

    const booking = createTestBooking({ bookedByUserId: 'user-2', startUtc: SELECTED.startUtc, endUtc: SELECTED.endUtc });
    createResponse.next(booking);
    createResponse.complete();
    fixture.detectChanges();
    expect(created).toEqual([booking]);
    expect(component.pending).toBe(false);
    expect(dialog.open).toBe(false);
  });

  it('settles pending creation DOM after an asynchronous success without an unrelated click or manual final detection', async () => {
    render();
    const created: BookingResponse[] = [];
    component.bookingCreated.subscribe((booking) => created.push(booking));
    component.submit();
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Reserving');

    const booking = createTestBooking({ bookedByUserId: 'user-2', startUtc: SELECTED.startUtc, endUtc: SELECTED.endUtc });
    createResponse.next(booking);
    createResponse.complete();
    await fixture.whenStable();

    expect(created).toEqual([booking]);
    expect(component.pending).toBe(false);
    expect(fixture.nativeElement.querySelector('[role="status"]')).toBeNull();
    expect((fixture.nativeElement.querySelector('dialog') as HTMLDialogElement).open).toBe(false);
  });

  it('dismisses while idle without creating a booking', () => {
    render();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    component.dismiss();
    expect(dialog.open).toBe(false);
    expect(createBooking).not.toHaveBeenCalled();
  });

  it.each([
    { status: 400, title: 'Exact 400 API title', detail: 'Exact 400 API detail.' },
    { status: 404, title: 'Exact 404 API title', detail: 'Exact 404 API detail.' },
    { status: 500, title: 'Exact 500 API title', detail: 'Exact 500 API detail.' },
  ])('keeps values and renders exact body-provided $status title/detail without paraphrasing', ({ status, title, detail }) => {
    render();
    setControl(fixture, 'checkInTime', '13:15');
    component.submit();
    createResponse.error(new HttpErrorResponse({ status, error: { title, detail } }));
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const alert = dialog.querySelector('[role="alert"]') as HTMLElement;
    expect(dialog.open).toBe(true);
    expect(alert.querySelector('strong')?.textContent).toBe(title);
    expect(alert.querySelector('p')?.textContent).toBe(detail);
    expect(controlValues(fixture)).toEqual(['2026-12-18', '13:15', '2026-12-18', '15:00']);
    expect(component.pending).toBe(false);
  });

  it('renders every 409 conflict in response order without untrusted booker identity and retains all input', () => {
    render(SELECTED, [], 'explicit');
    component.submit();
    createResponse.error(new HttpErrorResponse({
      status: 409,
      error: {
        title: 'Suite occupied', detail: 'Exact API conflict detail.',
        conflicts: [
          { startUtc: '2026-12-18T13:00:00Z', endUtc: '2026-12-18T13:30:00Z', bookedByUserName: 'Private One' },
          { startUtc: '2026-12-18T14:00:00Z', endUtc: '2026-12-18T14:45:00Z', bookedByUserId: 'private-id' },
        ],
      },
    }));
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const alert = dialog.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.querySelector('strong')?.textContent).toBe('Suite occupied');
    expect(alert.querySelector('p')?.textContent).toBe('Exact API conflict detail.');
    expect(Array.from(alert.querySelectorAll('li')).map((item) => item.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '2026-12-18T13:00:00Z → 2026-12-18T13:30:00Z',
      '2026-12-18T14:00:00Z → 2026-12-18T14:45:00Z',
    ]);
    expect(dialog.outerHTML).not.toMatch(/Private One|private-id|bookedByUser/i);
    expect(controlValues(fixture)).toEqual(['2026-12-18', '13:00', '2026-12-18', '15:00']);
  });

  it('uses only the shared bodyless-offline fallback and retries the retained values', () => {
    render();
    component.submit();
    createResponse.error(new HttpErrorResponse({ status: 0, statusText: 'Unknown Error', error: null }));
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.querySelector('strong')?.textContent).toBe('Network connection unavailable');
    expect(alert.querySelector('p')?.textContent).toBe(
      'Could not connect to the server. Check your internet connection and retry.',
    );
    expect(alert.textContent).not.toMatch(/overlap|15-minute|90 days|future UTC/i);

    createResponse = new Subject<BookingResponse>();
    const retry = Array.from(alert.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Retry/i.test(button.textContent ?? ''));
    retry!.click();
    fixture.detectChanges();
    expect(createBooking).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect(controlValues(fixture)).toEqual(['2026-12-18', '13:00', '2026-12-18', '15:00']);
  });

  it('provides a working retry after 5xx and clears stale errors when values are edited', () => {
    render();
    component.submit();
    createResponse.error(new HttpErrorResponse({
      status: 503, error: { title: 'Unavailable', detail: 'Exact retry detail.' },
    }));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Exact retry detail.');
    setControl(fixture, 'checkInTime', '13:15');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();

    component.submit();
    createResponse.error(new HttpErrorResponse({
      status: 500, error: { title: 'Unavailable again', detail: 'Retry again.' },
    }));
    fixture.detectChanges();
    createResponse = new Subject<BookingResponse>();
    component.retry();
    expect(createBooking).toHaveBeenCalledTimes(3);
    expect(createBooking).toHaveBeenLastCalledWith({
      roomId: 'room-1', userId: 'user-2',
      startUtc: '2026-12-18T13:15:00Z', endUtc: '2026-12-18T15:00:00Z',
    });
  });
});
