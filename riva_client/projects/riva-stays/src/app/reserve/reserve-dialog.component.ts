// Native Reserve dialog with API-authoritative creation, retained inputs, privacy-safe errors, and retry.
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { BookingsApiService, ProblemDetailsErrorParser, UtcTimeHelper } from 'booking-api';
import type {
  ApiProblemError,
  BookingResponse,
  CreateBookingRequest,
  RoomResponse,
  UserResponse,
} from 'booking-api';
import type { Subscription } from 'rxjs';
import { StaySearch } from '../finder/stay-search';
import type { UtcInterval } from '../finder/utc-interval';

@Component({
  selector: 'riva-reserve-dialog',
  standalone: true,
  templateUrl: './reserve-dialog.component.html',
  styleUrl: './reserve-dialog.component.css',
})
export class ReserveDialogComponent implements OnChanges, OnDestroy {
  private static nextHeadingId = 1;

  @Input({ required: true }) room!: RoomResponse;
  @Input() activeUser: UserResponse | null = null;
  @Input({ required: true }) selectedRange!: UtcInterval;
  @Input() openWindows: UtcInterval[] = [];
  @Input({ required: true }) nowUtc!: string;
  @Input({ required: true }) prefillMode!: 'explicit' | 'implicit-today';
  @Input() synchronizationRevision = 0;
  @Output() readonly bookingCreated = new EventEmitter<BookingResponse>();
  @Output() readonly closed = new EventEmitter<void>();

  @ViewChild('reserveDialog', { static: true })
  private readonly dialogElement!: ElementRef<HTMLDialogElement>;

  readonly headingId = `reserve-stay-heading-${ReserveDialogComponent.nextHeadingId++}`;
  checkInDate = '';
  checkInTime = '';
  checkOutDate = '';
  checkOutTime = '';
  pending = false;
  creationError: ApiProblemError | null = null;

  private creationSubscription: Subscription | null = null;
  private outsidePointerDown = false;
  private hasOpened = false;
  private synchronizedSelectionKey = '';

  /**
   * Creates the dialog with shared creation HTTP and synchronous view updates for pending safety.
   * Inputs: BookingsApiService and ChangeDetectorRef. Output: an idle standalone native dialog.
   */
  constructor(
    private readonly bookingsApi: BookingsApiService,
    private readonly changeDetector: ChangeDetectorRef,
  ) {}

  /**
   * Releases an in-flight creation subscription and completes both outputs when destroyed.
   * Inputs: none. Output: no component-owned request or event emitter left active.
   */
  ngOnDestroy(): void {
    this.creationSubscription?.unsubscribe();
    this.creationSubscription = null;
    this.bookingCreated.complete();
    this.closed.complete();
  }

  /**
   * Applies only authoritative selection/mode changes after opening, ignoring unrelated input identities.
   * Inputs: Angular changed-input map. Output: synchronized editable fields and scheduled zoneless rendering.
   */
  ngOnChanges(changes: SimpleChanges): void {
    if (!this.hasOpened || this.pending ||
      (changes['selectedRange'] === undefined && changes['prefillMode'] === undefined &&
        changes['synchronizationRevision'] === undefined)) {
      return;
    }
    const selectionKey = this.selectionKey();
    if (selectionKey === this.synchronizedSelectionKey) {
      return;
    }
    this.applyPrefill();
    this.synchronizedSelectionKey = selectionKey;
    this.changeDetector.markForCheck();
  }

  /**
   * Opens modally and applies explicit exact or implicit full/earliest-open prefill.
   * Inputs: current room/range/mode/open-window inputs. Output: populated controls and an open native dialog.
   */
  open(): void {
    this.applyPrefill();
    this.synchronizedSelectionKey = this.selectionKey();
    this.hasOpened = true;
    this.creationError = null;
    this.changeDetector.detectChanges();
    const dialog = this.dialogElement.nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  /**
   * Supplies enabled/disabled quarter-hour options for one editable Reserve date.
   * Inputs: YYYY-MM-DD control value. Output: all 96 UTC choices with elapsed-today options disabled.
   */
  timeOptions(dateUtc: string) {
    return StaySearch.timeOptions(dateUtc, this.nowUtc);
  }

  /**
   * Updates one native control and clears stale API failure text without local semantic validation.
   * Inputs: control property name and native input/change event. Output: retained edited value and no stale alert.
   */
  onControlChange(
    control: 'checkInDate' | 'checkInTime' | 'checkOutDate' | 'checkOutTime',
    event: Event,
  ): void {
    this[control] = (event.target as HTMLInputElement | HTMLSelectElement).value;
    this.creationError = null;
  }

  /**
   * Submits every complete parseable range directly to POST, regardless of local finder/occupancy rules.
   * Inputs: current room, active user at submission time, and four controls. Output: one deduplicated API request or quiet no-op.
   */
  submit(): void {
    if (this.pending || this.activeUser === null || this.room === undefined) {
      return;
    }
    const startUtc = this.combineUtc(this.checkInDate, this.checkInTime);
    const endUtc = this.combineUtc(this.checkOutDate, this.checkOutTime);
    if (startUtc === null || endUtc === null) {
      return;
    }

    const request: CreateBookingRequest = {
      roomId: this.room.roomId,
      userId: this.activeUser.userId,
      startUtc,
      endUtc,
    };
    this.pending = true;
    this.creationError = null;
    this.changeDetector.detectChanges();
    this.creationSubscription = this.bookingsApi.createBooking(request).subscribe({
      next: (booking) => this.completeCreation(booking),
      error: (error: unknown) => this.failCreation(error),
    });
  }

  /**
   * Resubmits retained values after a retryable transport or server failure.
   * Inputs: none. Output: the same guarded creation path with stale error cleared.
   */
  retry(): void {
    this.submit();
  }

  /**
   * Closes only while idle and never creates a booking as part of dismissal.
   * Inputs: none. Output: closed dialog when no POST is pending.
   */
  dismiss(): void {
    if (!this.pending) {
      this.outsidePointerDown = false;
      this.dialogElement.nativeElement.close();
    }
  }

  /**
   * Prevents Escape from dismissing the dialog during creation.
   * Inputs: native dialog cancel event. Output: prevented pending cancellation; native idle behavior otherwise.
   */
  onDialogCancel(event: Event): void {
    if (this.pending) {
      event.preventDefault();
    }
  }

  /**
   * Publishes every completed idle native close through one parent-synchronization output.
   * Inputs: none; the native dialog close binding supplies no required payload. Output: one close notification and scheduled cleanup rendering.
   */
  onDialogClosed(): void {
    this.outsidePointerDown = false;
    if (!this.pending) {
      this.closed.emit();
      this.changeDetector.markForCheck();
    }
  }

  /**
   * Tracks outside pointerdown only for browsers without native closedBy light dismissal.
   * Inputs: document pointer event. Output: outside-gesture state, reset while pending.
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
   * Applies the shared outside-to-outside pointerup dismissal fallback only while idle.
   * Inputs: document pointer event. Output: idle close for a matching outside gesture.
   */
  @HostListener('document:pointerup', ['$event'])
  onDocumentPointerUp(event: PointerEvent): void {
    const startedOutside = this.outsidePointerDown;
    this.outsidePointerDown = false;
    const dialog = this.dialogElement.nativeElement;
    if (startedOutside && !this.pending && dialog.open && !this.hasNativeClosedBy(dialog) &&
      this.isOutsideDialog(event, dialog)) {
      dialog.close();
    }
  }

  /**
   * Applies the one shared selection-mode rule without consulting occupancy for explicit ranges.
   * Inputs: current selectedRange, prefillMode, and openWindows. Output: four editable UTC control values.
   */
  private applyPrefill(): void {
    let prefill = this.selectedRange;
    if (this.prefillMode === 'implicit-today') {
      const fullRangeIsOpen = this.openWindows.some((interval) =>
        Date.parse(interval.startUtc) === Date.parse(this.selectedRange.startUtc) &&
        Date.parse(interval.endUtc) === Date.parse(this.selectedRange.endUtc));
      const earliestOpen = [...this.openWindows]
        .filter((interval) => Date.parse(interval.endUtc) - Date.parse(interval.startUtc) >= 15 * 60 * 1000)
        .sort((left, right) => Date.parse(left.startUtc) - Date.parse(right.startUtc))[0];
      prefill = fullRangeIsOpen ? this.selectedRange : earliestOpen ?? this.selectedRange;
    }
    this.checkInDate = prefill.startUtc.slice(0, 10);
    this.checkInTime = prefill.startUtc.slice(11, 16);
    this.checkOutDate = prefill.endUtc.slice(0, 10);
    this.checkOutTime = prefill.endUtc.slice(11, 16);
  }

  /**
   * Creates a semantic key that also distinguishes a repeated valid selection after intervening finder states.
   * Inputs: current range bounds, explicit/implicit mode, and parent transition revision. Output: stable synchronization discriminator.
   */
  private selectionKey(): string {
    return `${this.synchronizationRevision}:${this.prefillMode}:${this.selectedRange.startUtc}:${this.selectedRange.endUtc}`;
  }

  /**
   * Combines native UTC fields only when they represent real complete calendar values.
   * Inputs: YYYY-MM-DD and HH:mm strings, including programmatic off-grid minutes. Output: minute-only uppercase-Z UTC or null.
   */
  private combineUtc(dateUtc: string, timeUtc: string): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateUtc) || !/^\d{2}:\d{2}$/.test(timeUtc)) {
      return null;
    }
    const combined = `${dateUtc}T${timeUtc}:00Z`;
    const parsed = new Date(combined);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 16) !== `${dateUtc}T${timeUtc}`) {
      return null;
    }
    return UtcTimeHelper.formatUtc(parsed);
  }

  /**
   * Closes on the created response, clears pending, and emits exactly one refresh-triggering result.
   * Inputs: API booking response. Output: closed idle dialog and one bookingCreated emission.
   */
  private completeCreation(booking: BookingResponse): void {
    this.pending = false;
    this.creationError = null;
    this.creationSubscription = null;
    this.dialogElement.nativeElement.close();
    this.bookingCreated.emit(booking);
    this.changeDetector.markForCheck();
  }

  /**
   * Retains open dialog values and renders only normalized RFC 7807/transport failure information.
   * Inputs: HTTP error. Output: idle pending state and accessible privacy-safe API error model.
   */
  private failCreation(error: unknown): void {
    this.pending = false;
    this.creationSubscription = null;
    this.creationError = ProblemDetailsErrorParser.parse(error as HttpErrorResponse);
    this.changeDetector.markForCheck();
  }

  /**
   * Detects native closedBy support while retaining compatibility with the shared test shim.
   * Inputs: rendered dialog. Output: true when native light dismissal is implemented.
   */
  private hasNativeClosedBy(dialog: HTMLDialogElement): boolean {
    return 'closedBy' in dialog;
  }

  /**
   * Tests pointer coordinates against the dialog border rectangle.
   * Inputs: pointer event and native dialog. Output: true only outside its bounds.
   */
  private isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
    const bounds = dialog.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom;
  }
}
