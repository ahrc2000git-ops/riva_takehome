// My Stays presentation and shared-dialog integration tests for lifecycle filtering and two-tier cancellation routes.
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CancelBookingDialogComponent } from 'booking-api';
import type { BookingResponse, BookingSlotResponse, BookingStatus } from 'booking-api';
import { createTestBooking, createTestSlot } from '../../../booking-api/src/testing/booking-fixtures';
import { configureHttpTesting } from '../../../booking-api/src/testing/http-testing';
import { MyStaysComponent } from '../app/my-stays/my-stays.component';

const NOW = '2026-12-17T12:00:00Z';

/** Creates a child night with explicit UTC boundaries and API status. Inputs: slot ID, bounds, and status. Output: slot DTO. */
function night(
  bookingSlotId: string,
  startUtc: string,
  endUtc: string,
  status: BookingStatus = 'Upcoming',
): BookingSlotResponse {
  return createTestSlot({ bookingSlotId, startUtc, endUtc, dateUtc: startUtc.slice(0, 10), status });
}

/** Clicks the first matching button in the rendered stay entries. Inputs: fixture and exact-text pattern. Output: clicked button. */
function clickButton(fixture: ComponentFixture<MyStaysComponent>, name: RegExp): HTMLButtonElement {
  const buttons = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"] button') as NodeListOf<HTMLButtonElement>);
  const button = buttons.find((candidate) => name.test(candidate.textContent?.replace(/\s+/g, ' ').trim() ?? ''));
  expect(button, `Missing My Stays button ${String(name)}`).toBeDefined();
  button!.click();
  fixture.detectChanges();
  return button!;
}

describe('MyStaysComponent', () => {
  let fixture: ComponentFixture<MyStaysComponent>;
  let component: MyStaysComponent;
  let http: HttpTestingController;

  /** Renders stays with explicit mode and now. Inputs: booking DTOs and Active/Past mode. Output: detected fixture. */
  function render(bookings: BookingResponse[], mode: 'Active' | 'Past' = 'Active'): void {
    fixture = TestBed.createComponent(MyStaysComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('bookings', bookings);
    fixture.componentRef.setInput('nowUtc', NOW);
    fixture.componentRef.setInput('mode', mode);
    fixture.detectChanges();
  }

  /** Returns the composed shared cancellation dialog. Inputs: none. Output: real shared component instance. */
  function cancelDialog(): CancelBookingDialogComponent {
    return fixture.debugElement.query(By.directive(CancelBookingDialogComponent)).componentInstance;
  }

  beforeEach(() => {
    configureHttpTesting();
    TestBed.configureTestingModule({ imports: [MyStaysComponent] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    fixture?.destroy();
    http.verify();
  });

  it('filters Active to non-cancelled InProgress/Upcoming parents whose end is after explicit now', () => {
    const upcoming = createTestBooking({
      bookingId: 'upcoming', startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T11:00:00Z',
      slots: [night('upcoming-slot', '2026-12-18T10:00:00Z', '2026-12-18T11:00:00Z')],
    });
    const inProgress = createTestBooking({
      bookingId: 'current', startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-17T13:00:00Z',
      slots: [night('current-slot', '2026-12-17T10:00:00Z', '2026-12-17T13:00:00Z', 'InProgress')],
    }, 'InProgress');
    const ended = createTestBooking({
      bookingId: 'ended', startUtc: '2026-12-17T09:00:00Z', endUtc: '2026-12-17T11:00:00Z',
      slots: [night('ended-slot', '2026-12-17T09:00:00Z', '2026-12-17T11:00:00Z')],
    });
    const cancelled = createTestBooking({ bookingId: 'cancelled' }, 'Cancelled');
    const past = createTestBooking({ bookingId: 'past' }, 'Past');
    render([upcoming, inProgress, ended, cancelled, past]);

    const cards = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"]') as NodeListOf<HTMLElement>);
    expect(cards.map((card) => card.dataset['bookingId'])).toEqual(['upcoming', 'current']);
    expect(fixture.nativeElement.textContent).not.toMatch(/ended|cancelled|past/);
  });

  it('renders parent range, derived lifecycle, and returned active nights while hiding cancelled children', () => {
    const current = night('current-night', '2026-12-17T00:00:00Z', '2026-12-18T00:00:00Z', 'InProgress');
    const future = night('future-night', '2026-12-18T00:00:00Z', '2026-12-19T00:00:00Z');
    const cancelled = night('cancelled-night', '2026-12-19T00:00:00Z', '2026-12-20T00:00:00Z', 'Cancelled');
    const booking = createTestBooking({
      bookingId: 'multi', startUtc: current.startUtc, endUtc: cancelled.endUtc,
      status: 'InProgress', slots: [current, future, cancelled],
    }, 'InProgress');
    render([booking]);

    const card = fixture.nativeElement.querySelector('[data-testid="stay-card"]') as HTMLElement;
    expect(card.textContent).toContain('North');
    expect(card.textContent).toContain(booking.startUtc);
    expect(card.textContent).toContain(booking.endUtc);
    expect(card.textContent).toContain('InProgress');
    const nights = Array.from(card.querySelectorAll('[data-testid="stay-night"]') as NodeListOf<HTMLElement>);
    expect(nights.map((item) => item.dataset['slotId'])).toEqual(['current-night', 'future-night']);
    expect(card.textContent).toContain('Upcoming');
    expect(card.textContent).not.toContain('cancelled-night');
  });

  it('uses structural parent day projection, not filtered slots.length, to expose both multi-day actions', () => {
    const future = night('only-returned-night', '2026-12-19T00:00:00Z', '2026-12-20T00:00:00Z');
    const booking = createTestBooking({
      startUtc: '2026-12-18T15:00:00Z', endUtc: '2026-12-20T11:00:00Z', slots: [future],
    });
    render([booking]);
    expect(fixture.nativeElement.querySelectorAll('[data-testid="stay-night"]')).toHaveLength(1);

    clickButton(fixture, /^Drop This Night/);
    expect(cancelDialog().booking).toBe(booking);
    expect(cancelDialog().selectedSlot).toBe(future);
    expect(cancelDialog().nowUtc).toBe(NOW);
    cancelDialog().dismiss();
    fixture.detectChanges();

    clickButton(fixture, /^Cancel Entire Stay$/);
    expect(cancelDialog().booking).toBe(booking);
    expect(cancelDialog().selectedSlot).toBeNull();
    expect(cancelDialog().nowUtc).toBe(NOW);
  });

  it('offers parent-only full cancellation for an Upcoming single-day stay', () => {
    const slot = night('single', '2026-12-18T10:00:00Z', '2026-12-18T12:00:00Z');
    const booking = createTestBooking({ startUtc: slot.startUtc, endUtc: slot.endUtc, slots: [slot] });
    render([booking]);
    expect(fixture.nativeElement.textContent).not.toContain('Drop This Night');
    clickButton(fixture, /^Cancel Entire Stay$/);
    expect(cancelDialog().selectedSlot).toBeNull();
    expect(cancelDialog().isMultiDay).toBe(false);
  });

  it('locks full cancellation for an InProgress multi-day stay but leaves only its future night cancellable', () => {
    const current = night('current', '2026-12-17T00:00:00Z', '2026-12-18T00:00:00Z', 'InProgress');
    const future = night('future', '2026-12-18T00:00:00Z', '2026-12-19T00:00:00Z');
    const ended = night('ended', '2026-12-16T00:00:00Z', '2026-12-17T00:00:00Z', 'Past');
    const booking = createTestBooking({
      startUtc: ended.startUtc, endUtc: future.endUtc, status: 'InProgress', slots: [ended, current, future],
    }, 'InProgress');
    render([booking]);

    const full = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"] button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.trim() === 'Cancel Entire Stay');
    expect(full?.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toMatch(/started.*entire stay|entire stay.*started/i);
    const drops = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"] button') as NodeListOf<HTMLButtonElement>)
      .filter((button) => /Drop This Night/.test(button.textContent ?? ''));
    expect(drops).toHaveLength(1);
    expect(drops[0].disabled).toBe(false);
    full!.click();
    expect((fixture.nativeElement.querySelector('dialog') as HTMLDialogElement).open).toBe(false);
    http.expectNone(`http://localhost:5050/v1/bookings/${booking.bookingId}`);
  });

  it('has no cancellation path for an InProgress single-day stay or any Past stay', () => {
    const single = night('single-current', '2026-12-17T10:00:00Z', '2026-12-17T13:00:00Z', 'InProgress');
    const current = createTestBooking({
      startUtc: single.startUtc, endUtc: single.endUtc, status: 'InProgress', slots: [single],
    }, 'InProgress');
    render([current]);
    expect(fixture.nativeElement.textContent).not.toMatch(/Drop This Night|Cancel Entire Stay/);

    fixture.destroy();
    const past = createTestBooking({}, 'Past');
    render([past], 'Past');
    expect(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"]')).toHaveLength(1);
    expect(fixture.nativeElement.textContent).toMatch(/read-only/i);
    expect(fixture.nativeElement.textContent).not.toMatch(/Drop This Night|Cancel Entire Stay/);
  });

  it('issues the parent DELETE through the shared dialog and refreshes only after success', () => {
    const slot = night('single', '2026-12-18T10:00:00Z', '2026-12-18T12:00:00Z');
    const booking = createTestBooking({ startUtc: slot.startUtc, endUtc: slot.endUtc, slots: [slot] });
    render([booking]);
    let refreshes = 0;
    component.refreshRequested.subscribe(() => refreshes++);
    clickButton(fixture, /^Cancel Entire Stay$/);
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const confirm = Array.from(dialog.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /^Cancel Booking$/i.test(button.textContent?.trim() ?? ''));
    confirm!.click();

    const request = http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`);
    expect(request.request.method).toBe('DELETE');
    expect(refreshes).toBe(0);
    request.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
    expect(dialog.open).toBe(false);
    expect(refreshes).toBe(1);
  });

  it('issues the selected-night DELETE and refreshes without optimistically removing sibling nights', () => {
    const first = night('first', '2026-12-18T00:00:00Z', '2026-12-19T00:00:00Z');
    const second = night('second', '2026-12-19T00:00:00Z', '2026-12-20T00:00:00Z');
    const booking = createTestBooking({
      startUtc: first.startUtc, endUtc: second.endUtc, slots: [first, second],
    });
    render([booking]);
    let refreshes = 0;
    component.refreshRequested.subscribe(() => refreshes++);
    clickButton(fixture, /^Drop This Night/);
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const confirm = Array.from(dialog.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Cancel Only Selected Day/i.test(button.textContent ?? ''));
    confirm!.click();

    const request = http.expectOne(
      `http://localhost:5050/v1/bookings/${booking.bookingId}/slots/${first.bookingSlotId}`,
    );
    expect(request.request.method).toBe('DELETE');
    expect(fixture.nativeElement.querySelectorAll('[data-testid="stay-night"]')).toHaveLength(2);
    expect(refreshes).toBe(0);
    request.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
    expect(refreshes).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('[data-testid="stay-night"]')).toHaveLength(2);
  });

  it('retains data and exact shared API failure details after a failed cancellation', () => {
    const slot = night('single', '2026-12-18T10:00:00Z', '2026-12-18T12:00:00Z');
    const booking = createTestBooking({ startUtc: slot.startUtc, endUtc: slot.endUtc, slots: [slot] });
    render([booking]);
    let refreshes = 0;
    component.refreshRequested.subscribe(() => refreshes++);
    clickButton(fixture, /^Cancel Entire Stay$/);
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const confirm = Array.from(dialog.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /^Cancel Booking$/i.test(button.textContent?.trim() ?? ''));
    confirm!.click();
    http.expectOne(`http://localhost:5050/v1/bookings/${booking.bookingId}`).flush({
      title: 'Cancellation refused by API', detail: 'Exact My Stays cancellation detail.',
    }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('[role="alert"] strong')?.textContent).toBe('Cancellation refused by API');
    expect(dialog.querySelector('[role="alert"] p')?.textContent).toBe('Exact My Stays cancellation detail.');
    expect(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"]')).toHaveLength(1);
    expect(refreshes).toBe(0);
  });
});
