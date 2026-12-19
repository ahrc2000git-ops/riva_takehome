// User-scoped Active/Past booking cards with lifecycle chips and shared two-tier cancellation setup.
import { ChangeDetectorRef, Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { CancelBookingDialogComponent, UtcTimeHelper } from 'booking-api';
import type { BookingResponse, BookingSlotResponse, BookingStatus } from 'booking-api';
import { TimelineViewModel } from '../timeline/timeline-view-model';

@Component({
  selector: 'riva-bookings-view',
  standalone: true,
  imports: [CancelBookingDialogComponent],
  templateUrl: './bookings-view.component.html',
  styleUrl: './bookings-view.component.css',
})
export class BookingsViewComponent {
  @Input() bookings: BookingResponse[] = [];
  @Input({ required: true }) nowUtc!: string;
  @Output() readonly refreshRequested = new EventEmitter<void>();

  @ViewChild(CancelBookingDialogComponent)
  private cancelDialog?: CancelBookingDialogComponent;

  dialogBooking: BookingResponse | null = null;
  dialogSlot: BookingSlotResponse | null = null;

  /**
   * Creates the view with change detection used to apply dialog inputs before opening native UI.
   * Inputs: Angular change detector. Output: a booking list component with no implicit HTTP behavior.
   */
  constructor(private readonly changeDetector: ChangeDetectorRef) {}

  /**
   * Derives one slot's chip label from actual now rather than trusting a stale lifecycle DTO value.
   * Inputs: API slot. Output: Past, InProgress, Upcoming, or Cancelled.
   */
  slotLifecycle(slot: BookingSlotResponse): BookingStatus {
    return TimelineViewModel.lifecycle(slot.status, slot.startUtc, slot.endUtc, this.nowUtc);
  }

  /**
   * Derives parent lifecycle for full-cancellation availability.
   * Inputs: API booking. Output: current lifecycle using explicit component nowUtc.
   */
  bookingLifecycle(booking: BookingResponse): BookingStatus {
    return TimelineViewModel.lifecycle(booking.status, booking.startUtc, booking.endUtc, this.nowUtc);
  }

  /**
   * Determines whether the parent structurally spans multiple UTC days.
   * Inputs: parent booking. Output: true when its parent UTC range contains more than one day projection.
   */
  isMultiDay(booking: BookingResponse): boolean {
    return UtcTimeHelper.projectToUtcDaySlots(booking.startUtc, booking.endUtc).length > 1;
  }

  /**
   * Shows full cancellation only for active upcoming or started bookings; Past/Cancelled remain read-only.
   * Inputs: parent booking. Output: whether a full-cancellation control belongs in the card.
   */
  showFullCancellation(booking: BookingResponse): boolean {
    const lifecycle = this.bookingLifecycle(booking);
    return lifecycle === 'Upcoming' || lifecycle === 'InProgress';
  }

  /**
   * Locks full cancellation for a started parent while independent future-day actions remain available.
   * Inputs: parent booking. Output: true unless the complete parent is Upcoming.
   */
  fullCancellationDisabled(booking: BookingResponse): boolean {
    return this.bookingLifecycle(booking) !== 'Upcoming';
  }

  /**
   * Shows an individual-day action only for multi-day, genuinely unstarted slots.
   * Inputs: parent booking and day slot. Output: whether Cancel Day should be rendered.
   */
  showDayCancellation(booking: BookingResponse, slot: BookingSlotResponse): boolean {
    return this.isMultiDay(booking) && this.slotLifecycle(slot) === 'Upcoming' &&
      this.bookingLifecycle(booking) !== 'Cancelled';
  }

  /**
   * Supplies parent, selected day, and explicit now to the real shared native cancellation dialog.
   * Inputs: parent and future day slot. Output: opened dialog configured for selected-day deletion.
   */
  openDayCancellation(booking: BookingResponse, slot: BookingSlotResponse): void {
    this.dialogBooking = booking;
    this.dialogSlot = slot;
    this.changeDetector.detectChanges();
    this.cancelDialog?.open();
  }

  /**
   * Supplies parent and a null selected slot for full booking cancellation.
   * Inputs: unstarted parent booking. Output: opened shared dialog unless lifecycle rules disable the operation.
   */
  openFullCancellation(booking: BookingResponse): void {
    if (this.fullCancellationDisabled(booking)) {
      return;
    }
    this.dialogBooking = booking;
    this.dialogSlot = null;
    this.changeDetector.detectChanges();
    this.cancelDialog?.open();
  }

  /**
   * Requests a shared refresh only after the shared dialog confirms successful deletion.
   * Inputs: none; dialog completion payload is intentionally not needed. Output: one refresh event without optimistic removal.
   */
  onCancelCompleted(): void {
    this.refreshRequested.emit();
  }
}
