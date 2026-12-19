// Non-modal booking editor with validation, advisory occupancy ghosts, exact creation DTOs, and privacy-safe errors.
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import {
  BookingValidationHelper,
  BookingsApiService,
  ProblemDetailsErrorParser,
  UtcTimeHelper,
} from 'booking-api';
import type {
  ApiProblemError,
  BookingConflictWindow,
  BookingResponse,
  CreateBookingRequest,
  RoomResponse,
  UserResponse,
} from 'booking-api';
import type { Subscription } from 'rxjs';
import type { BookingDrawerSelection } from './booking-drawer-selection';
import type { BookingGhost } from './booking-ghost';
import type { BookingGhostState } from './booking-ghost-state';

@Component({
  selector: 'riva-booking-drawer',
  standalone: true,
  templateUrl: './booking-drawer.component.html',
  styleUrl: './booking-drawer.component.css',
})
export class BookingDrawerComponent implements OnChanges, OnDestroy {
  @Input() rooms: RoomResponse[] = [];
  @Input() activeUser: UserResponse | null = null;
  @Input() selection: BookingDrawerSelection | null = null;
  @Input() activeBookings: BookingResponse[] = [];
  @Input({ required: true }) visibleDateUtc!: string;
  @Input({ required: true }) nowUtc!: string;

  @Output() readonly bookingCreated = new EventEmitter<BookingResponse>();
  @Output() readonly dismissed = new EventEmitter<void>();
  @Output() readonly ghostChanged = new EventEmitter<BookingGhost | null>();

  isOpen = false;
  pending = false;
  ghostState: BookingGhostState = 'idle';
  roomId = '';
  startDate = '';
  startTime = '';
  endDate = '';
  endTime = '';
  validationMessages: string[] = [];
  creationError: ApiProblemError | null = null;
  conflicts: BookingConflictWindow[] = [];

  private createSubscription: Subscription | null = null;

  /**
   * Creates the editor with the shared API service and no implicit requests.
   * Inputs: booking endpoint service and Angular change detector. Output: standalone non-modal drawer component.
   */
  constructor(
    private readonly bookingsApi: BookingsApiService,
    private readonly changeDetector: ChangeDetectorRef,
  ) {}

  /**
   * Initializes controls for a new selection and recomputes ghosts when occupancy or clock inputs change.
   * Inputs: Angular changed-input map. Output: current editable values and advisory preview state.
   */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['selection'] !== undefined) {
      this.isOpen = this.selection !== null;
      this.pending = false;
      this.creationError = null;
      this.conflicts = [];
      this.validationMessages = [];
      if (this.selection === null) {
        this.ghostState = 'idle';
        this.ghostChanged.emit(null);
      } else {
        this.roomId = this.selection.roomId;
        this.startDate = this.selection.startUtc.slice(0, 10);
        this.startTime = this.selection.startUtc.slice(11, 16);
        this.endDate = this.selection.endUtc.slice(0, 10);
        this.endTime = this.selection.endUtc.slice(11, 16);
        this.refreshGhost();
      }
    } else if (this.isOpen) {
      this.refreshGhost();
    }
  }

  /**
   * Cleans up app-owned creation work and completes public outputs on component destruction.
   * Inputs: none. Output: unsubscribed HTTP request and completed event emitters.
   */
  ngOnDestroy(): void {
    this.createSubscription?.unsubscribe();
    this.bookingCreated.complete();
    this.dismissed.complete();
    this.ghostChanged.complete();
  }

  /**
   * Applies one native date/time/room edit, clears stale errors, and recomputes the live ghost.
   * Inputs: control field name and native input/change event. Output: updated control state and validation feedback.
   */
  onControlEdit(field: 'roomId' | 'startDate' | 'startTime' | 'endDate' | 'endTime', event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLSelectElement).value;
    this[field] = value;
    this.creationError = null;
    this.conflicts = [];
    this.refreshGhost();
  }

  /**
   * Validates and submits exactly one active-user creation DTO while preventing duplicate submissions.
   * Inputs: current native control values. Output: one POST, retained editable errors, or success output and closed drawer.
   */
  submit(): void {
    if (this.pending || !this.isOpen) {
      return;
    }

    this.creationError = null;
    this.conflicts = [];
    const range = this.currentRange();
    if (range === null) {
      this.validationMessages = ['Complete valid UTC room, start, and end fields before creating a booking.'];
      this.ghostState = 'invalid';
      return;
    }

    this.validationMessages = BookingValidationHelper.validateBooking(range.startUtc, range.endUtc, this.nowUtc);
    if (this.activeUser === null || this.roomId.length === 0) {
      this.validationMessages = [...this.validationMessages, 'Select a room and active user.'];
    }
    if (this.validationMessages.length > 0) {
      this.ghostState = 'invalid';
      this.emitGhost(range);
      return;
    }

    const request: CreateBookingRequest = {
      roomId: this.roomId,
      userId: this.activeUser!.userId,
      startUtc: UtcTimeHelper.formatUtc(range.startUtc),
      endUtc: UtcTimeHelper.formatUtc(range.endUtc),
    };
    this.pending = true;
    this.createSubscription = this.bookingsApi.createBooking(request).subscribe({
      next: (booking) => this.completeCreation(booking),
      error: (error: unknown) => this.failCreation(error),
    });
  }

  /**
   * Retries the retained values after a normalized network or server failure.
   * Inputs: none. Output: a replacement create request through the duplicate-protected submit path.
   */
  retry(): void {
    this.submit();
  }

  /**
   * Dismisses temporary selection and ghost without issuing a create request.
   * Inputs: none. Output: closed idle drawer and one dismissal notification.
   */
  dismiss(): void {
    if (this.pending) {
      return;
    }
    this.isOpen = false;
    this.pending = false;
    this.ghostState = 'idle';
    this.validationMessages = [];
    this.creationError = null;
    this.conflicts = [];
    this.ghostChanged.emit(null);
    this.dismissed.emit();
  }

  /**
   * Revalidates the edited range and marks it invalid, occupied, or available using all loaded active slots.
   * Inputs: current controls, explicit now, room, and active bookings. Output: updated ghost state and preview emission.
   */
  private refreshGhost(): void {
    if (!this.isOpen) {
      this.ghostState = 'idle';
      this.ghostChanged.emit(null);
      return;
    }
    const range = this.currentRange();
    if (range === null) {
      this.validationMessages = ['Complete all UTC start and end fields with valid values.'];
      this.ghostState = 'invalid';
      this.ghostChanged.emit(null);
      return;
    }

    this.validationMessages = BookingValidationHelper.validateBooking(range.startUtc, range.endUtc, this.nowUtc);
    if (this.activeUser === null) {
      this.validationMessages = [...this.validationMessages, 'Select an active user before creating a booking.'];
    }
    if (this.validationMessages.length > 0) {
      this.ghostState = 'invalid';
      this.emitGhost(range);
      return;
    }

    this.ghostState = this.hasOccupancyOverlap(range.startUtc, range.endUtc) ? 'occupied' : 'available';
    this.emitGhost(range);
  }

  /**
   * Combines native date/time controls into exact minute-only UTC candidates.
   * Inputs: current public control strings. Output: exact start/end candidates or null for incomplete input.
   */
  private currentRange(): { startUtc: string; endUtc: string } | null {
    if (!this.startDate || !this.startTime || !this.endDate || !this.endTime || !this.roomId) {
      return null;
    }
    const startUtc = `${this.startDate}T${this.startTime}:00Z`;
    const endUtc = `${this.endDate}T${this.endTime}:00Z`;
    if (!Number.isFinite(Date.parse(startUtc)) || !Number.isFinite(Date.parse(endUtc))) {
      return null;
    }
    return { startUtc, endUtc };
  }

  /**
   * Tests half-open overlap against every non-cancelled slot for the selected room, including off-screen days.
   * Inputs: candidate UTC bounds. Output: true for any genuine known active occupancy intersection.
   */
  private hasOccupancyOverlap(startUtc: string, endUtc: string): boolean {
    return this.activeBookings.some((booking) =>
      booking.roomId === this.roomId && booking.status !== 'Cancelled' && booking.slots.some((slot) => {
        if (slot.status === 'Cancelled') {
          return false;
        }
        try {
          return UtcTimeHelper.overlaps(startUtc, endUtc, slot.startUtc, slot.endUtc);
        } catch {
          return false;
        }
      }));
  }

  /**
   * Emits a sanitized ghost range when the candidate is structurally readable.
   * Inputs: exact candidate bounds. Output: current non-idle ghost model for app timeline rendering.
   */
  private emitGhost(range: { startUtc: string; endUtc: string }): void {
    if (this.ghostState === 'idle') {
      this.ghostChanged.emit(null);
      return;
    }
    this.ghostChanged.emit({
      roomId: this.roomId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
      state: this.ghostState,
    });
  }

  /**
   * Applies successful creation ordering: clear pending/ghost, close, then notify the shared shell to refresh.
   * Inputs: created API booking. Output: idle closed drawer and one bookingCreated event.
   */
  private completeCreation(booking: BookingResponse): void {
    this.pending = false;
    this.createSubscription = null;
    this.ghostState = 'idle';
    this.isOpen = false;
    this.ghostChanged.emit(null);
    this.bookingCreated.emit(booking);
    this.changeDetector.detectChanges();
  }

  /**
   * Retains all entered values and normalizes privacy-safe conflict or retryable transport/server failures.
   * Inputs: unknown HTTP error. Output: restored pending state and accessible error/conflict models.
   */
  private failCreation(error: unknown): void {
    this.pending = false;
    this.createSubscription = null;
    this.creationError = ProblemDetailsErrorParser.parse(error as HttpErrorResponse);
    this.conflicts = this.creationError.conflicts;
    this.changeDetector.detectChanges();
  }
}
