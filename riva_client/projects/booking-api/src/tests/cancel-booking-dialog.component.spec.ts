// Component tests for lifecycle actions, native-dialog accessibility, absolute DELETE requests, exact API errors, and retryable pending state.
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CancelBookingDialogComponent } from 'booking-api';
import type { BookingCancellationResult, BookingResponse, BookingSlotResponse } from 'booking-api';
import { createTestBooking, createTestSlot } from '../testing/booking-fixtures';
import { configureHttpTesting } from '../testing/http-testing';

const NOW = '2026-12-17T12:00:00Z';

/** Locates the rendered native dialog or fails the current assertion. Inputs: component fixture. Output: its dialog element. */
function getDialog(fixture: ComponentFixture<CancelBookingDialogComponent>): HTMLDialogElement {
  const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement | null;
  expect(dialog).not.toBeNull();
  return dialog!;
}

/** Finds a button by accessible text. Inputs: fixture and exact-name pattern. Output: the matching button or null. */
function findButton(
  fixture: ComponentFixture<CancelBookingDialogComponent>,
  name: RegExp,
): HTMLButtonElement | null {
  const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
  return buttons.find((button) => name.test(button.textContent?.replace(/\s+/g, ' ').trim() ?? '')) ?? null;
}

/** Returns every currently rendered destructive action, excluding Keep Booking. Inputs: fixture. Output: destructive buttons. */
function destructiveButtons(
  fixture: ComponentFixture<CancelBookingDialogComponent>,
): HTMLButtonElement[] {
  const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
  return buttons.filter((button) => /Cancel Booking|Cancel Entire Booking|Cancel Only Selected Day/i.test(button.textContent ?? ''));
}

/** Opens the dialog with deterministic bounds for outside-pointer tests. Inputs: fixture. Output: showModal invocation and change detection. */
function openDialog(fixture: ComponentFixture<CancelBookingDialogComponent>): void {
  const dialog = getDialog(fixture);
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 300, 300));
  fixture.componentInstance.open();
  fixture.detectChanges();
}

/** Dispatches one pointer gesture endpoint. Inputs: target, event type, and coordinates. Output: a bubbling pointer event. */
function dispatchPointer(target: EventTarget, type: 'pointerdown' | 'pointerup', x: number, y: number): void {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
}

/** Creates a multi-day booking with a deliberately date-filtered child list. Inputs: start, end, and children. Output: parent DTO. */
function multiDayBooking(
  startUtc: string,
  endUtc: string,
  slots: BookingSlotResponse[],
  status: BookingResponse['status'] = 'Upcoming',
): BookingResponse {
  return createTestBooking({ startUtc, endUtc, slots, status }, status);
}

describe('CancelBookingDialogComponent', () => {
  let fixture: ComponentFixture<CancelBookingDialogComponent>;
  let component: CancelBookingDialogComponent;
  let http: HttpTestingController;

  /** Renders the standalone component with required deterministic inputs. Inputs: parent, now, and selected slot. Output: initialized fixture state. */
  function renderDialog(
    booking: BookingResponse,
    nowUtc: Date | string | number = NOW,
    selectedSlot: BookingSlotResponse | null = null,
  ): void {
    fixture = TestBed.createComponent(CancelBookingDialogComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('booking', booking);
    fixture.componentRef.setInput('selectedSlot', selectedSlot);
    fixture.componentRef.setInput('nowUtc', nowUtc);
    fixture.detectChanges();
  }

  beforeEach(() => {
    configureHttpTesting();
    TestBed.configureTestingModule({ imports: [CancelBookingDialogComponent] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('derives single-day Upcoming from timestamps and offers only parent cancellation even from its sole slot', () => {
    const slot = createTestSlot({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z', status: 'Past',
    });
    const booking = createTestBooking({
      startUtc: slot.startUtc, endUtc: slot.endUtc, status: 'Past', slots: [slot],
    }, 'Past');
    renderDialog(booking, NOW, slot);
    openDialog(fixture);

    expect(findButton(fixture, /^Cancel Booking$/i)?.disabled).toBe(false);
    expect(findButton(fixture, /Cancel Only Selected Day/i)).toBeNull();
    expect(findButton(fixture, /Cancel Entire Booking/i)).toBeNull();
  });

  it('offers both enabled actions for multi-day Upcoming with an Upcoming selected day and only one filtered child DTO', () => {
    const slot = createTestSlot({
      bookingSlotId: 'future-day', dateUtc: '2026-12-19',
      startUtc: '2026-12-19T00:00:00Z', endUtc: '2026-12-20T00:00:00Z', status: 'Upcoming',
    });
    renderDialog(multiDayBooking(
      '2026-12-18T10:00:00Z', '2026-12-20T11:00:00Z', [slot],
    ), NOW, slot);
    openDialog(fixture);

    expect(findButton(fixture, /^Cancel Only Selected Day$/i)?.disabled).toBe(false);
    expect(findButton(fixture, /^Cancel Entire Booking$/i)?.disabled).toBe(false);
  });

  it('keeps full cancellation available for multi-day Upcoming without fabricating a day action when no slot is selected', () => {
    renderDialog(multiDayBooking('2026-12-18T10:00:00Z', '2026-12-20T11:00:00Z', []));
    openDialog(fixture);

    expect(findButton(fixture, /^Cancel Entire Booking$/i)?.disabled).toBe(false);
    expect(findButton(fixture, /Cancel Only Selected Day/i)).toBeNull();
  });

  it('disables full cancellation for multi-day InProgress with an explanation but allows an Upcoming selected day', () => {
    const slot = createTestSlot({
      bookingSlotId: 'future-day', dateUtc: '2026-12-18',
      startUtc: '2026-12-18T00:00:00Z', endUtc: '2026-12-19T00:00:00Z', status: 'Upcoming',
    });
    renderDialog(multiDayBooking(
      '2026-12-17T10:00:00Z', '2026-12-19T10:00:00Z', [slot], 'InProgress',
    ), NOW, slot);
    openDialog(fixture);

    expect(findButton(fixture, /^Cancel Entire Booking$/i)?.disabled).toBe(true);
    expect(findButton(fixture, /^Cancel Only Selected Day$/i)?.disabled).toBe(false);
    expect(fixture.nativeElement.textContent).toMatch(/started/i);
    expect(fixture.nativeElement.textContent).toMatch(/future days.*individually|future days.*cancel/i);
  });

  it.each(['Past', 'InProgress'] as const)('offers no enabled day cancellation for a selected %s slot', (status) => {
    const isPast = status === 'Past';
    const slot = createTestSlot({
      bookingSlotId: 'unavailable-day',
      dateUtc: isPast ? '2026-12-16' : '2026-12-17',
      startUtc: isPast ? '2026-12-16T00:00:00Z' : '2026-12-17T00:00:00Z',
      endUtc: isPast ? '2026-12-17T00:00:00Z' : '2026-12-18T00:00:00Z',
      status,
    });
    renderDialog(multiDayBooking(
      '2026-12-16T10:00:00Z', '2026-12-18T10:00:00Z', [slot], 'InProgress',
    ), NOW, slot);
    openDialog(fixture);

    const dayButton = findButton(fixture, /Cancel Only Selected Day/i);
    if (dayButton) {
      expect(dayButton.disabled).toBe(true);
    }
    expect(destructiveButtons(fixture).filter((button) => !button.disabled)).toEqual([]);
  });

  it.each(['Past', 'Cancelled'] as const)('makes a %s parent read-only with no destructive action', (status) => {
    const isCancelled = status === 'Cancelled';
    const booking = createTestBooking({
      startUtc: isCancelled ? '2026-12-18T10:00:00Z' : '2026-12-17T09:00:00Z',
      endUtc: isCancelled ? '2026-12-18T11:00:00Z' : '2026-12-17T10:00:00Z',
      status,
      slots: [createTestSlot({ status })],
    }, status);
    renderDialog(booking);
    openDialog(fixture);

    expect(destructiveButtons(fixture)).toEqual([]);
    expect(fixture.nativeElement.textContent).toMatch(/read.only|cannot|past|cancelled/i);
  });

  it('makes single-day InProgress read-only even if the filtered DTO status is stale Upcoming', () => {
    const slot = createTestSlot({
      startUtc: '2026-12-17T11:00:00Z', endUtc: '2026-12-17T13:00:00Z', status: 'Upcoming',
    });
    renderDialog(createTestBooking({
      startUtc: slot.startUtc, endUtc: slot.endUtc, status: 'Upcoming', slots: [slot],
    }));
    openDialog(fixture);

    expect(destructiveButtons(fixture)).toEqual([]);
    expect(fixture.nativeElement.textContent).toMatch(/started|in.progress|cannot/i);
  });

  it('shows the room and relevant parent and selected-slot UTC ranges', () => {
    const slot = createTestSlot({
      dateUtc: '2026-12-19', startUtc: '2026-12-19T00:00:00Z', endUtc: '2026-12-20T00:00:00Z',
    });
    const booking = multiDayBooking('2026-12-18T10:00:00Z', '2026-12-20T11:00:00Z', [slot]);
    renderDialog(booking, NOW, slot);

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain(booking.roomName);
    expect(text).toContain(booking.startUtc);
    expect(text).toContain(booking.endUtc);
    expect(text).toContain(slot.startUtc);
    expect(text).toContain(slot.endUtc);
  });

  it('uses the parent DELETE route for single-day cancellation, closes on 204, and emits one parent result', async () => {
    const slot = createTestSlot({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
    });
    const booking = createTestBooking({ startUtc: slot.startUtc, endUtc: slot.endUtc, slots: [slot] });
    const emitted: BookingCancellationResult[] = [];
    renderDialog(booking, NOW, slot);
    component.cancelCompleted.subscribe((result) => emitted.push(result));
    openDialog(fixture);

    findButton(fixture, /^Cancel Booking$/i)!.click();
    const request = http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.keys()).toEqual([]);
    request.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(getDialog(fixture).open).toBe(false);
    expect(emitted).toEqual([{ scope: 'booking', bookingId: booking.bookingId, slotId: null }]);
  });

  it('uses the slot DELETE route and emits one slot result with exact IDs', () => {
    const slot = createTestSlot({
      bookingSlotId: 'future-day', dateUtc: '2026-12-19',
      startUtc: '2026-12-19T00:00:00Z', endUtc: '2026-12-20T00:00:00Z',
    });
    const booking = multiDayBooking('2026-12-18T10:00:00Z', '2026-12-20T11:00:00Z', [slot]);
    const emitted: BookingCancellationResult[] = [];
    renderDialog(booking, NOW, slot);
    component.cancelCompleted.subscribe((result) => emitted.push(result));
    openDialog(fixture);

    findButton(fixture, /^Cancel Only Selected Day$/i)!.click();
    const request = http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}/slots/${slot.bookingSlotId}`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.keys()).toEqual([]);
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(getDialog(fixture).open).toBe(false);
    expect(emitted).toEqual([{ scope: 'slot', bookingId: booking.bookingId, slotId: slot.bookingSlotId }]);
  });

  it('uses the full multi-day DELETE route for Cancel Entire Booking', () => {
    const booking = multiDayBooking('2026-12-18T10:00:00Z', '2026-12-20T11:00:00Z', []);
    const emitted: BookingCancellationResult[] = [];
    renderDialog(booking);
    component.cancelCompleted.subscribe((result) => emitted.push(result));
    openDialog(fixture);

    findButton(fixture, /^Cancel Entire Booking$/i)!.click();
    const request = http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    expect(emitted).toEqual([{ scope: 'booking', bookingId: booking.bookingId, slotId: null }]);
  });

  it('shows pending, disables every action, blocks duplicate DELETE and dismissal, then recovers on success', () => {
    const booking = createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
      slots: [createTestSlot({ startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z' })],
    });
    const emitted: BookingCancellationResult[] = [];
    renderDialog(booking);
    component.cancelCompleted.subscribe((result) => emitted.push(result));
    openDialog(fixture);
    const dialog = getDialog(fixture);
    const action = findButton(fixture, /^Cancel Booking$/i)!;

    action.click();
    fixture.detectChanges();
    const request = http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`);
    action.click();
    http.expectNone(`http://localhost:5050/v1/bookings/${booking.bookingId}`);

    expect(fixture.nativeElement.textContent).toMatch(/cancelling|canceling|pending/i);
    const allButtons = Array.from(dialog.querySelectorAll('button')) as HTMLButtonElement[];
    expect(allButtons.length).toBeGreaterThan(0);
    expect(allButtons.every((button) => button.disabled)).toBe(true);

    const escape = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    dispatchPointer(document, 'pointerdown', 0, 0);
    dispatchPointer(document, 'pointerup', 0, 0);
    expect(dialog.open).toBe(true);
    expect(emitted).toEqual([]);

    request.flush(null, { status: 204, statusText: 'No Content' });
    expect(dialog.open).toBe(false);
    expect(emitted).toHaveLength(1);
  });

  it('keeps failure open with normalized alert detail, emits nothing, restores actions, and permits retry', () => {
    const booking = createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
      slots: [createTestSlot({ startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z' })],
    });
    const emitted: BookingCancellationResult[] = [];
    renderDialog(booking);
    component.cancelCompleted.subscribe((result) => emitted.push(result));
    openDialog(fixture);

    findButton(fixture, /^Cancel Booking$/i)!.click();
    http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`).flush({
      title: 'Cancellation blocked by API', detail: 'Exact API cancellation detail.',
      conflicts: [{ startUtc: booking.startUtc, endUtc: booking.endUtc, bookedByUserName: 'Private' }],
    }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    const dialog = getDialog(fixture);
    const alert = dialog.querySelector('[role="alert"]');
    expect(dialog.open).toBe(true);
    expect(alert?.querySelector('strong')?.textContent).toBe('Cancellation blocked by API');
    expect(alert?.querySelector('p')?.textContent).toBe('Exact API cancellation detail.');
    expect(alert?.textContent).not.toContain('Private');
    expect(fixture.nativeElement.textContent).not.toMatch(/cancelling|canceling|pending/i);
    expect(findButton(fixture, /^Cancel Booking$/i)?.disabled).toBe(false);
    expect(findButton(fixture, /^Keep Booking$/i)?.disabled).toBe(false);
    expect(emitted).toEqual([]);

    findButton(fixture, /^Cancel Booking$/i)!.click();
    http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`).flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
    expect(dialog.open).toBe(false);
    expect(emitted).toEqual([{ scope: 'booking', bookingId: booking.bookingId, slotId: null }]);
  });

  it('keeps a failed selected-day cancellation open with the exact API title and detail', () => {
    const slot = createTestSlot({
      bookingSlotId: 'future-day', dateUtc: '2026-12-19',
      startUtc: '2026-12-19T00:00:00Z', endUtc: '2026-12-20T00:00:00Z',
    });
    const booking = multiDayBooking('2026-12-18T10:00:00Z', '2026-12-20T11:00:00Z', [slot]);
    renderDialog(booking, NOW, slot);
    openDialog(fixture);

    findButton(fixture, /^Cancel Only Selected Day$/i)!.click();
    http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}/slots/${slot.bookingSlotId}`).flush({
      title: 'Day cancellation rejected by API',
      detail: 'Exact selected-day API failure detail.',
    }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();

    const dialog = getDialog(fixture);
    const alert = dialog.querySelector('[role="alert"]');
    expect(dialog.open).toBe(true);
    expect(alert?.querySelector('strong')?.textContent).toBe('Day cancellation rejected by API');
    expect(alert?.querySelector('p')?.textContent).toBe('Exact selected-day API failure detail.');
    expect(findButton(fixture, /^Cancel Only Selected Day$/i)?.disabled).toBe(false);
  });

  it('keeps a later retry pending state free of the stale failure alert', () => {
    const booking = createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
    });
    renderDialog(booking);
    openDialog(fixture);
    findButton(fixture, /^Cancel Booking$/i)!.click();
    http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`).flush({ detail: 'First failure' }, {
      status: 500, statusText: 'Server Error',
    });
    fixture.detectChanges();
    expect(getDialog(fixture).querySelector('[role="alert"]')).not.toBeNull();

    findButton(fixture, /^Cancel Booking$/i)!.click();
    fixture.detectChanges();
    expect(getDialog(fixture).querySelector('[role="alert"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('First failure');
    http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`).flush(null, { status: 204, statusText: 'No Content' });
  });

  it('Keep Booking dismisses without HTTP or completion emission', () => {
    const booking = createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
    });
    const emitted: BookingCancellationResult[] = [];
    renderDialog(booking);
    component.cancelCompleted.subscribe((result) => emitted.push(result));
    openDialog(fixture);

    findButton(fixture, /^Keep Booking$/i)!.click();
    expect(getDialog(fixture).open).toBe(false);
    expect(emitted).toEqual([]);
    http.expectNone((request) => request.method === 'DELETE');
  });

  it('uses native showModal and accessible native semantics without redundant roles, with contained overscroll', () => {
    const booking = createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
    });
    renderDialog(booking);
    const dialog = getDialog(fixture);
    const showModal = vi.spyOn(dialog, 'showModal');
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 300, 300));

    component.open();
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog.getAttribute('closedby')).toBe('any');
    expect(dialog.hasAttribute('role')).toBe(false);
    expect(dialog.hasAttribute('aria-modal')).toBe(false);
    expect(getComputedStyle(dialog).overscrollBehavior).toBe('contain');
    const headingId = dialog.getAttribute('aria-labelledby');
    expect(headingId).toBeTruthy();
    expect(dialog.querySelector(`#${headingId}`)?.tagName).toMatch(/^H[1-6]$/);
    expect(dialog.querySelector('[onclick]')).toBeNull();
  });

  it('closes only for an outside-to-outside pointer fallback gesture', () => {
    renderDialog(createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
    }));
    openDialog(fixture);
    const dialog = getDialog(fixture);

    dispatchPointer(document, 'pointerdown', 0, 0);
    dispatchPointer(document, 'pointerup', 0, 0);
    expect(dialog.open).toBe(false);
  });

  it.each([
    ['inside-to-outside', 'dialog-down'],
    ['outside-to-inside', 'dialog-up'],
  ])('does not close for an %s pointer gesture', (_name, startLocation) => {
    renderDialog(createTestBooking({
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
    }));
    openDialog(fixture);
    const dialog = getDialog(fixture);

    if (startLocation === 'dialog-down') {
      dispatchPointer(dialog, 'pointerdown', 150, 150);
      dispatchPointer(document, 'pointerup', 0, 0);
    } else {
      dispatchPointer(document, 'pointerdown', 0, 0);
      dispatchPointer(dialog, 'pointerup', 150, 150);
    }
    expect(dialog.open).toBe(true);
  });
});
