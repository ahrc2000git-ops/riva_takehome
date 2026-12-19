// User-scoped My Stays itinerary cards with derived lifecycles and shared two-tier cancellation.
import { ChangeDetectorRef, Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { CancelBookingDialogComponent, UtcTimeHelper } from 'booking-api';
import type { BookingResponse, BookingSlotResponse, BookingStatus } from 'booking-api';
import type { MyStaysMode } from './my-stays-mode';

@Component({
  selector: 'riva-my-stays',
  standalone: true,
  imports: [CancelBookingDialogComponent],
  templateUrl: './my-stays.component.html',
  styleUrl: './my-stays.component.css',
})
export class MyStaysComponent {
  @Input() bookings: BookingResponse[] = [];
  @Input({ required: true }) nowUtc!: string;
  @Input() mode: MyStaysMode = 'Active';
  @Output() readonly refreshRequested = new EventEmitter<void>();

  @ViewChild(CancelBookingDialogComponent)
  private cancelDialog?: CancelBookingDialogComponent;

  dialogBooking: BookingResponse | null = null;
  dialogSlot: BookingSlotResponse | null = null;

  /**
   * Creates the itinerary with change detection used to apply dialog inputs before native opening.
   * Inputs: Angular change detector. Output: a presentation component with no parallel DELETE implementation.
   */
  constructor(private readonly changeDetector: ChangeDetectorRef) {}

  /**
   * Filters Active content to genuinely non-cancelled current/future parents; Past remains read-only API content.
   * Inputs: current bookings, mode, and explicit now. Output: cards eligible for this view.
   */
  get visibleBookings(): BookingResponse[] {
    if (this.mode === 'Past') {
      return this.bookings;
    }
    return this.bookings.filter((booking) => {
      const lifecycle = this.bookingLifecycle(booking);
      return (lifecycle === 'Upcoming' || lifecycle === 'InProgress') &&
        Date.parse(booking.endUtc) > Date.parse(this.nowUtc);
    });
  }

  /**
   * Derives a parent lifecycle from Cancelled status and exact explicit-now time boundaries.
   * Inputs: API booking. Output: Upcoming, InProgress, Past, or Cancelled.
   */
  bookingLifecycle(booking: BookingResponse): BookingStatus {
    return this.lifecycle(booking.status, booking.startUtc, booking.endUtc);
  }

  /**
   * Derives a returned night's lifecycle from timestamps rather than trusting stale API status alone.
   * Inputs: API booking slot. Output: current lifecycle label.
   */
  slotLifecycle(slot: BookingSlotResponse): BookingStatus {
    return this.lifecycle(slot.status, slot.startUtc, slot.endUtc);
  }

  /**
   * Removes cancelled returned children so reopened nights disappear after refresh.
   * Inputs: parent booking. Output: non-cancelled returned slots in API order.
   */
  visibleSlots(booking: BookingResponse): BookingSlotResponse[] {
    return booking.slots.filter((slot) => this.slotLifecycle(slot) !== 'Cancelled');
  }

  /**
   * Detects structural multi-day stays from the full parent range, not filtered child count.
   * Inputs: parent booking. Output: true when UTC day projection has more than one entry.
   */
  isMultiDay(booking: BookingResponse): boolean {
    return UtcTimeHelper.projectToUtcDaySlots(booking.startUtc, booking.endUtc).length > 1;
  }

  /**
   * Determines whether a full-stay action belongs on this Active card.
   * Inputs: parent booking. Output: Upcoming stays plus started multi-day stays only.
   */
  showFullCancellation(booking: BookingResponse): boolean {
    if (this.mode === 'Past') {
      return false;
    }
    const lifecycle = this.bookingLifecycle(booking);
    return lifecycle === 'Upcoming' || (lifecycle === 'InProgress' && this.isMultiDay(booking));
  }

  /**
   * Locks parent deletion once any part of the stay has started.
   * Inputs: parent booking. Output: true unless the complete parent is Upcoming.
   */
  fullCancellationDisabled(booking: BookingResponse): boolean {
    return this.bookingLifecycle(booking) !== 'Upcoming';
  }

  /**
   * Shows Drop This Night only for structurally multi-day Active stays and unstarted returned nights.
   * Inputs: parent and child slot. Output: whether the enabled slot-cancellation entry action belongs here.
   */
  showNightCancellation(booking: BookingResponse, slot: BookingSlotResponse): boolean {
    const parentLifecycle = this.bookingLifecycle(booking);
    return this.mode === 'Active' && this.isMultiDay(booking) &&
      (parentLifecycle === 'Upcoming' || parentLifecycle === 'InProgress') &&
      this.slotLifecycle(slot) === 'Upcoming';
  }

  /**
   * Configures the real shared dialog for one future night and opens it without issuing a request.
   * Inputs: parent booking and selected Upcoming slot. Output: shared dialog with parent, slot, and explicit now.
   */
  openNightCancellation(booking: BookingResponse, slot: BookingSlotResponse): void {
    if (!this.showNightCancellation(booking, slot)) {
      return;
    }
    this.dialogBooking = booking;
    this.dialogSlot = slot;
    this.changeDetector.detectChanges();
    this.cancelDialog?.open();
  }

  /**
   * Configures parent-only full cancellation for an unstarted stay.
   * Inputs: parent booking. Output: shared dialog with null selected slot, or no-op when locked.
   */
  openFullCancellation(booking: BookingResponse): void {
    if (this.fullCancellationDisabled(booking) || !this.showFullCancellation(booking)) {
      return;
    }
    this.dialogBooking = booking;
    this.dialogSlot = null;
    this.changeDetector.detectChanges();
    this.cancelDialog?.open();
  }

  /**
   * Requests parent/finder refresh only after the shared dialog confirms successful deletion.
   * Inputs: none; shared result payload is not needed. Output: one refreshRequested event and no optimistic removal.
   */
  onCancelCompleted(): void {
    this.refreshRequested.emit();
  }

  /**
   * Applies Cancelled precedence and half-open lifecycle boundaries to either parent or child timestamps.
   * Inputs: API status, range bounds, and component nowUtc. Output: current lifecycle.
   */
  private lifecycle(status: BookingStatus, startUtc: string, endUtc: string): BookingStatus {
    if (status === 'Cancelled') {
      return 'Cancelled';
    }
    const now = Date.parse(this.nowUtc);
    if (Date.parse(startUtc) > now) {
      return 'Upcoming';
    }
    if (Date.parse(endUtc) <= now) {
      return 'Past';
    }
    return 'InProgress';
  }
}
