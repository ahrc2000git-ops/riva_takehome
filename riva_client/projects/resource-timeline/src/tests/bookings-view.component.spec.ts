// Verifies per-day lifecycle chips and parent/selected-slot setup for the shared two-tier native cancellation dialog.
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingsApiService, CancelBookingDialogComponent } from 'booking-api';
import type { BookingResponse, BookingSlotResponse } from 'booking-api';
import { createTestBooking, createTestSlot } from '../../../booking-api/src/testing/booking-fixtures';
import { BookingsViewComponent } from '../app/bookings/bookings-view.component';

const NOW = '2026-12-17T12:00:00Z';

/** Clicks a button by exact accessible text pattern. Inputs: fixture and name. Output: the clicked button. */
function clickButton(fixture: ComponentFixture<BookingsViewComponent>, name: RegExp): HTMLButtonElement {
  const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
    .find((candidate) => name.test(candidate.textContent?.replace(/\s+/g, ' ').trim() ?? ''));
  expect(button, `Missing button ${String(name)}`).toBeDefined();
  button!.click();
  fixture.detectChanges();
  return button!;
}

/** Creates one dated child slot. Inputs: id, UTC date, start/end hours, and API status. Output: booking slot DTO. */
function daySlot(
  bookingSlotId: string,
  dateUtc: string,
  startHour: number,
  endHour: number,
  status: BookingSlotResponse['status'],
): BookingSlotResponse {
  const nextDate = new Date(`${dateUtc}T00:00:00Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + (endHour === 24 ? 1 : 0));
  return createTestSlot({
    bookingSlotId,
    dateUtc,
    startUtc: `${dateUtc}T${String(startHour).padStart(2, '0')}:00:00Z`,
    endUtc: endHour === 24
      ? `${nextDate.toISOString().slice(0, 10)}T00:00:00Z`
      : `${dateUtc}T${String(endHour).padStart(2, '0')}:00:00Z`,
    status,
  });
}

describe('BookingsViewComponent', () => {
  let fixture: ComponentFixture<BookingsViewComponent>;
  let component: BookingsViewComponent;

  /** Renders API parent/child data with deterministic now. Inputs: bookings. Output: detected component fixture. */
  function render(bookings: BookingResponse[]): void {
    fixture = TestBed.createComponent(BookingsViewComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('bookings', bookings);
    fixture.componentRef.setInput('nowUtc', NOW);
    fixture.detectChanges();
  }

  /** Returns the real shared cancellation child. Inputs: none. Output: shared dialog component instance. */
  function cancelDialog(): CancelBookingDialogComponent {
    return fixture.debugElement.query(By.directive(CancelBookingDialogComponent)).componentInstance;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BookingsViewComponent],
      providers: [{
        provide: BookingsApiService,
        useValue: { cancelBooking: vi.fn(), cancelBookingSlot: vi.fn() },
      }],
    });
  });

  it('renders parent room/time data and per-day Past, InProgress, and Upcoming chips using explicit now', () => {
    const slots = [
      daySlot('past', '2026-12-16', 10, 24, 'Upcoming'),
      daySlot('current', '2026-12-17', 0, 24, 'Upcoming'),
      daySlot('future', '2026-12-18', 0, 10, 'Upcoming'),
    ];
    const booking = createTestBooking({
      startUtc: slots[0].startUtc, endUtc: slots[2].endUtc, status: 'InProgress', slots,
    }, 'InProgress');
    render([booking]);

    const chips = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="slot-chip"]') as NodeListOf<HTMLElement>);
    expect(chips.map((chip) => chip.textContent?.trim())).toEqual(['Past', 'InProgress', 'Upcoming']);
    expect(fixture.nativeElement.textContent).toContain(booking.roomName);
    expect(fixture.nativeElement.textContent).toContain(booking.startUtc);
    expect(fixture.nativeElement.textContent).toContain(booking.endUtc);
  });

  it('opens the shared dialog with parent, selected future day, and explicit now for Cancel Day', () => {
    const future = daySlot('future', '2026-12-18', 0, 24, 'Upcoming');
    const current = daySlot('current', '2026-12-17', 0, 24, 'InProgress');
    const booking = createTestBooking({
      startUtc: current.startUtc, endUtc: future.endUtc, status: 'InProgress', slots: [current, future],
    }, 'InProgress');
    render([booking]);

    clickButton(fixture, /^Cancel Day/);
    const dialog = cancelDialog();
    expect(dialog.booking).toBe(booking);
    expect(dialog.selectedSlot).toBe(future);
    expect(dialog.nowUtc).toBe(NOW);
    expect((fixture.nativeElement.querySelector('dialog') as HTMLDialogElement).open).toBe(true);
  });

  it('opens an unstarted single-day full cancellation without a selected slot', () => {
    const slot = daySlot('single', '2026-12-18', 10, 12, 'Upcoming');
    const booking = createTestBooking({ startUtc: slot.startUtc, endUtc: slot.endUtc, slots: [slot] });
    render([booking]);

    clickButton(fixture, /^Cancel Booking$/);
    const dialog = cancelDialog();
    expect(dialog.booking).toBe(booking);
    expect(dialog.selectedSlot).toBeNull();
    expect(dialog.nowUtc).toBe(NOW);
  });

  it('locks full cancellation for an InProgress multi-day parent while retaining its future day action', () => {
    const current = daySlot('current', '2026-12-17', 0, 24, 'InProgress');
    const future = daySlot('future', '2026-12-18', 0, 24, 'Upcoming');
    const booking = createTestBooking({
      startUtc: current.startUtc, endUtc: future.endUtc, status: 'InProgress', slots: [current, future],
    }, 'InProgress');
    render([booking]);

    const full = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Cancel Entire Booking/i.test(button.textContent ?? ''));
    expect(full?.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toMatch(/started|future days/i);
    const day = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /^Cancel Day/.test(button.textContent?.trim() ?? ''));
    expect(day?.disabled).toBe(false);
  });

  it.each(['Past', 'Cancelled'] as const)('renders %s content read-only without cancellation actions', (status) => {
    const booking = createTestBooking({ status }, status);
    render([booking]);
    const destructive = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .filter((button) => /Cancel Day|Cancel Booking|Cancel Entire/i.test(button.textContent ?? ''));
    expect(destructive).toEqual([]);
  });

  it('emits one shared refresh request on cancelCompleted without optimistic removal', () => {
    const booking = createTestBooking();
    render([booking]);
    let refreshes = 0;
    component.refreshRequested.subscribe(() => refreshes++);
    cancelDialog().cancelCompleted.emit({ scope: 'booking', bookingId: booking.bookingId, slotId: null });
    fixture.detectChanges();

    expect(refreshes).toBe(1);
    expect(component.bookings).toEqual([booking]);
    expect(fixture.nativeElement.textContent).toContain(booking.roomName);
  });
});
