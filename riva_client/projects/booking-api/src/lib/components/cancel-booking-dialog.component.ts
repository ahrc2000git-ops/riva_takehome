// Reusable native-dialog component owning lifecycle-aware parent or UTC-day booking cancellation.
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import type { Subscription } from 'rxjs';
import { ProblemDetailsErrorParser } from '../helpers/problem-details-error-parser';
import { toUtcEpochMilliseconds } from '../helpers/utc-instant';
import { UtcTimeHelper } from '../helpers/utc-time-helper';
import type { BookingCancellationResult } from '../models/booking-cancellation-result';
import type { BookingResponse } from '../models/booking-response';
import type { BookingSlotResponse } from '../models/booking-slot-response';
import type { BookingStatus } from '../models/booking-status';
import type { ApiProblemError } from '../models/api-problem-error';
import { BookingsApiService } from '../services/bookings-api.service';

@Component({
  selector: 'riva-cancel-booking-dialog',
  standalone: true,
  templateUrl: './cancel-booking-dialog.component.html',
  styleUrl: './cancel-booking-dialog.component.css',
})
export class CancelBookingDialogComponent implements OnChanges, OnDestroy {
  private static nextHeadingId = 1;

  @Input({ required: true }) booking!: BookingResponse;
  @Input() selectedSlot: BookingSlotResponse | null = null;
  @Input({ required: true }) nowUtc!: Date | string | number;
  @Output() readonly cancelCompleted = new EventEmitter<BookingCancellationResult>();

  @ViewChild('bookingDialog', { static: true })
  private readonly dialogElement!: ElementRef<HTMLDialogElement>;

  readonly headingId = `cancel-booking-heading-${CancelBookingDialogComponent.nextHeadingId++}`;
  parentLifecycle: BookingStatus = 'Upcoming';
  slotLifecycle: BookingStatus | null = null;
  isMultiDay = false;
  pending = false;
  cancellationError: ApiProblemError | null = null;

  private cancellationSubscription: Subscription | null = null;
  private outsidePointerDown = false;

  /**
   * Creates the cancellation component with its endpoint service and no implicit requests.
   * Inputs: the shared BookingsApiService. Output: a standalone component ready for parent inputs/open.
   */
  constructor(private readonly bookingsApi: BookingsApiService) {}

  /**
   * Recomputes all lifecycle and multi-day state whenever deterministic parent inputs change.
   * Inputs: Angular supplies booking, selectedSlot, and nowUtc before this change hook.
   * Output: updated public view state derived from timestamps rather than stale DTO status alone.
   */
  ngOnChanges(): void {
    this.deriveViewState();
  }

  /**
   * Tears down any owned HTTP subscription when the parent destroys the component.
   * Inputs: none. Output: an unsubscribed pending request and completed component output.
   */
  ngOnDestroy(): void {
    this.cancellationSubscription?.unsubscribe();
    this.cancellationSubscription = null;
    this.cancelCompleted.complete();
  }

  /**
   * Opens the real native dialog modally, unless it is already open.
   * Inputs: none; uses the current parent inputs. Output: showModal invoked on the rendered dialog.
   */
  open(): void {
    this.deriveViewState();
    const dialog = this.dialogElement.nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  /**
   * Dismisses without deletion or completion emission, except while a result is pending.
   * Inputs: none. Output: closes the native dialog when idle and leaves all booking data unchanged.
   */
  dismiss(): void {
    if (!this.pending) {
      this.outsidePointerDown = false;
      this.dialogElement.nativeElement.close();
    }
  }

  /**
   * Confirms the allowed full-booking route for single-day or unstarted multi-day bookings.
   * Inputs: none; reads current lifecycle state. Output: one parent DELETE request or a guarded no-op.
   */
  confirmBookingCancellation(): void {
    if (this.parentLifecycle === 'Upcoming') {
      this.startCancellation('booking');
    }
  }

  /**
   * Confirms cancellation only for an Upcoming selected slot of a cancellable multi-day parent.
   * Inputs: none; reads the selected slot and derived lifecycles. Output: one slot DELETE or no-op.
   */
  confirmSlotCancellation(): void {
    const parentAllowsDayCancellation = this.parentLifecycle === 'Upcoming' ||
      this.parentLifecycle === 'InProgress';
    if (
      this.isMultiDay &&
      this.selectedSlot !== null &&
      this.slotLifecycle === 'Upcoming' &&
      parentAllowsDayCancellation
    ) {
      this.startCancellation('slot');
    }
  }

  /**
   * Prevents Escape from dismissing the dialog while its owned DELETE result is in flight.
   * Inputs: the native dialog cancel event. Output: prevented pending cancellation; native idle behavior otherwise.
   */
  onDialogCancel(event: Event): void {
    if (this.pending) {
      event.preventDefault();
    }
  }

  /**
   * Records only pointerdown gestures beginning outside the dialog when native closedBy is unavailable.
   * Inputs: a document PointerEvent with viewport coordinates. Output: outside-gesture tracking state.
   */
  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent): void {
    const dialog = this.dialogElement.nativeElement;
    if (this.pending || !dialog.open || this.hasNativeClosedBy(dialog)) {
      this.outsidePointerDown = false;
      return;
    }
    this.outsidePointerDown = this.isOutsideDialog(event, dialog);
  }

  /**
   * Closes only a matching outside-to-outside fallback gesture and rejects mixed gestures.
   * Inputs: the corresponding document PointerEvent. Output: non-destructive close or preserved open dialog.
   */
  @HostListener('document:pointerup', ['$event'])
  onDocumentPointerUp(event: PointerEvent): void {
    const startedOutside = this.outsidePointerDown;
    this.outsidePointerDown = false;
    const dialog = this.dialogElement.nativeElement;
    if (
      startedOutside &&
      !this.pending &&
      dialog.open &&
      !this.hasNativeClosedBy(dialog) &&
      this.isOutsideDialog(event, dialog)
    ) {
      dialog.close();
    }
  }

  /**
   * Derives parent/selected-slot lifecycle and parent UTC day count from current explicit inputs.
   * Inputs: current booking, selectedSlot, and nowUtc properties.
   * Output: updated parentLifecycle, slotLifecycle, and isMultiDay fields.
   */
  private deriveViewState(): void {
    this.parentLifecycle = this.deriveLifecycle(
      this.booking.status,
      this.booking.startUtc,
      this.booking.endUtc,
    );
    this.slotLifecycle = this.selectedSlot === null
      ? null
      : this.deriveLifecycle(
        this.selectedSlot.status,
        this.selectedSlot.startUtc,
        this.selectedSlot.endUtc,
      );
    this.isMultiDay = UtcTimeHelper.projectToUtcDaySlots(
      this.booking.startUtc,
      this.booking.endUtc,
    ).length > 1;
  }

  /**
   * Derives lifecycle with Cancelled read-only precedence and exact half-open time boundaries.
   * Inputs: DTO status, range start/end strings, and the component's explicit nowUtc.
   * Output: Cancelled, Upcoming, Past, or InProgress based on current timestamps.
   */
  private deriveLifecycle(status: BookingStatus, startUtc: string, endUtc: string): BookingStatus {
    if (status === 'Cancelled') {
      return 'Cancelled';
    }
    const now = toUtcEpochMilliseconds(this.nowUtc);
    if (toUtcEpochMilliseconds(startUtc) > now) {
      return 'Upcoming';
    }
    if (toUtcEpochMilliseconds(endUtc) <= now) {
      return 'Past';
    }
    return 'InProgress';
  }

  /**
   * Starts exactly one appropriate service call and resets stale failure state.
   * Inputs: booking or slot scope. Output: pending UI and one owned DELETE subscription.
   */
  private startCancellation(scope: 'booking' | 'slot'): void {
    if (this.pending) {
      return;
    }

    const slotId = scope === 'slot' ? this.selectedSlot?.bookingSlotId ?? null : null;
    if (scope === 'slot' && slotId === null) {
      return;
    }

    this.pending = true;
    this.cancellationError = null;
    let request;
    if (scope === 'booking') {
      request = this.bookingsApi.cancelBooking(this.booking.bookingId);
    } else {
      if (slotId === null) {
        this.pending = false;
        return;
      }
      request = this.bookingsApi.cancelBookingSlot(this.booking.bookingId, slotId);
    }

    this.cancellationSubscription = request.subscribe({
      next: () => this.completeCancellation(scope, slotId),
      error: (error: unknown) => this.failCancellation(error),
    });
  }

  /**
   * Applies 204 success ordering so the native dialog closes before exactly one completion emission.
   * Inputs: completed scope and selected slot ID or null. Output: idle state, closed dialog, one result.
   */
  private completeCancellation(scope: 'booking' | 'slot', slotId: string | null): void {
    this.pending = false;
    this.cancellationError = null;
    this.dialogElement.nativeElement.close();
    this.cancelCompleted.emit({
      scope,
      bookingId: this.booking.bookingId,
      slotId,
    });
  }

  /**
   * Keeps a failed request open with sanitized ProblemDetails and restores lifecycle-allowed actions.
   * Inputs: any HTTP error value. Output: cleared pending state and a normalized accessible alert model.
   */
  private failCancellation(error: unknown): void {
    this.pending = false;
    this.cancellationSubscription = null;
    this.cancellationError = ProblemDetailsErrorParser.parse(error as HttpErrorResponse);
  }

  /**
   * Detects native closedBy support without narrowing newer DOM dialog types to never in fallback code.
   * Inputs: the rendered native dialog. Output: true when the browser implements native light dismissal.
   */
  private hasNativeClosedBy(dialog: HTMLDialogElement): boolean {
    return 'closedBy' in dialog;
  }

  /**
   * Tests viewport coordinates against the dialog's actual border bounds.
   * Inputs: pointer coordinates and the native dialog. Output: true only outside its bounding rectangle.
   */
  private isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
    const bounds = dialog.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom;
  }
}
