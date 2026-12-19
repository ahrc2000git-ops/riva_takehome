// API-backed Resource Timeline shell with synchronized UTC grid, direct selection, drawer, bookings, refresh, and retry UI.
import { HttpErrorResponse } from '@angular/common/http';
import { AsyncPipe } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import {
  ActiveUserStoreService,
  BookingsApiService,
  CancelBookingDialogComponent,
  ProblemDetailsErrorParser,
  RoomsApiService,
  UtcTimeHelper,
} from 'booking-api';
import type {
  ApiProblemError,
  BookingResponse,
  BookingSlotResponse,
  RoomResponse,
  UserResponse,
} from 'booking-api';
import { Observable, Subscription } from 'rxjs';
import { BookingDrawerComponent } from './booking-drawer/booking-drawer.component';
import type { BookingDrawerSelection } from './booking-drawer/booking-drawer-selection';
import type { BookingGhost } from './booking-drawer/booking-ghost';
import { BookingsStateService } from './bookings/bookings-state.service';
import { BookingsViewComponent } from './bookings/bookings-view.component';
import type { BookingsViewMode } from './bookings/bookings-view-mode';
import { TimelineClockService } from './timeline/timeline-clock.service';
import { TimelineGeometry } from './timeline/timeline-geometry';
import type { TimelineGesture } from './timeline/timeline-gesture';
import type { TimelineOccupancyBlock } from './timeline/timeline-occupancy-block';
import { TimelineSelection } from './timeline/timeline-selection';
import type { TimelineSelectionProposal } from './timeline/timeline-selection-proposal';
import { TimelineViewModel } from './timeline/timeline-view-model';
import type { TimelineZoom } from './timeline/timeline-zoom';

@Component({
  selector: 'riva-root',
  standalone: true,
  imports: [AsyncPipe, BookingDrawerComponent, BookingsViewComponent, CancelBookingDialogComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly users$: Observable<UserResponse[]>;
  readonly hourlyLabels = TimelineViewModel.hourlyLabels();
  readonly halfHourTicks = TimelineViewModel.halfHourTicks();

  rooms: RoomResponse[] = [];
  activeBookings: BookingResponse[] = [];
  scopedBookings: BookingResponse[] = [];
  activeUser: UserResponse | null = null;
  primaryView: 'Timeline Board' | 'Bookings' = 'Timeline Board';
  bookingsMode: BookingsViewMode = 'Active';
  selectedDateUtc: string;
  dateStrip: string[] = [];
  roomSearch = '';
  zoom: TimelineZoom = 'Slider';
  scrollOffset = 0;
  nowUtc: string;
  markerUtc: string;
  loadError: ApiProblemError | null = null;
  drawerSelection: BookingDrawerSelection | null = null;
  ghost: BookingGhost | null = null;
  gesture: TimelineGesture | null = null;
  cancellationBooking: BookingResponse | null = null;
  cancellationSlot: BookingSlotResponse | null = null;

  @ViewChild('timelineCancellationDialog')
  private timelineCancellationDialog?: CancelBookingDialogComponent;

  @ViewChild('timelineViewport')
  private timelineViewport?: ElementRef<HTMLElement>;

  private readonly subscriptions = new Subscription();
  private lastFailedOperation: 'users' | 'rooms' | 'occupancy' | 'bookings' | null = null;
  private viewportWidth = 800;
  private viewportResizeObserver: ResizeObserver | null = null;

  /**
   * Creates the shell with shared stores, endpoint services, deterministic clock, and scoped booking state.
   * Inputs: Angular-injected collaborators. Output: initialized current-UTC date state without early HTTP requests.
   */
  constructor(
    readonly activeUserStore: ActiveUserStoreService,
    private readonly roomsApi: RoomsApiService,
    private readonly bookingsApi: BookingsApiService,
    readonly bookingsState: BookingsStateService,
    private readonly clock: TimelineClockService,
    private readonly changeDetector: ChangeDetectorRef,
  ) {
    this.users$ = this.activeUserStore.users$;
    const initialNow = this.clock.nowUtc();
    this.nowUtc = this.formatActualNow(initialNow);
    this.markerUtc = UtcTimeHelper.formatUtc(UtcTimeHelper.floorNowToQuarterHour(initialNow));
    this.selectedDateUtc = initialNow.toISOString().slice(0, 10);
    this.reanchorDateStrip(this.selectedDateUtc);
  }

  /**
   * Starts users, rooms, all-active occupancy, clocks, active-user, and scoped-booking subscriptions.
   * Inputs: none. Output: live API-backed shell state with cancellable scoped requests.
   */
  ngOnInit(): void {
    this.subscriptions.add(this.activeUserStore.activeUser$.subscribe((user) => {
      this.activeUser = user;
      this.changeDetector.markForCheck();
    }));
    this.subscriptions.add(this.bookingsState.bookings$.subscribe((bookings) => {
      this.scopedBookings = bookings;
      this.changeDetector.markForCheck();
    }));
    this.subscriptions.add(this.bookingsState.errors$.subscribe((error) => {
      if (error !== null) {
        this.setLoadError(error, 'bookings');
      }
    }));
    this.subscriptions.add(this.clock.clockUtc$.subscribe((now) => {
      this.nowUtc = this.formatActualNow(now);
      this.changeDetector.markForCheck();
    }));
    this.subscriptions.add(this.clock.markerUtc$.subscribe((marker) => {
      this.markerUtc = UtcTimeHelper.formatUtc(marker);
      this.changeDetector.markForCheck();
    }));
    this.loadUsers();
    this.loadRooms();
    this.loadOccupancy();
  }

  /**
   * Measures the rendered timeline viewport and observes element-level size changes.
   * Inputs: the ViewChild timeline viewport. Output: geometry based on real available width with bounded scrolling.
   */
  ngAfterViewInit(): void {
    this.measureViewport();
    const viewport = this.timelineViewport?.nativeElement;
    if (viewport !== undefined && typeof ResizeObserver !== 'undefined') {
      this.viewportResizeObserver = new ResizeObserver(() => this.measureViewport());
      this.viewportResizeObserver.observe(viewport);
    }
  }

  /**
   * Re-measures the real viewport after browser layout changes.
   * Inputs: window resize event supplied by Angular. Output: refreshed canvas and bounded common scroll geometry.
   */
  @HostListener('window:resize')
  onWindowResize(): void {
    this.measureViewport();
  }

  /**
   * Releases all app-owned subscriptions, resize observation, and in-flight loads.
   * Inputs: none. Output: torn down root subscriptions with no background synchronization left behind.
   */
  ngOnDestroy(): void {
    this.viewportResizeObserver?.disconnect();
    this.viewportResizeObserver = null;
    this.subscriptions.unsubscribe();
  }

  /**
   * Selects one API-backed active user through the sole shared user store.
   * Inputs: native select change event. Output: immediate ownership update and automatic scoped-booking replacement.
   */
  selectActiveUser(event: Event): void {
    this.activeUserStore.selectUser((event.target as HTMLSelectElement).value);
  }

  /**
   * Switches between exactly two primary views and refreshes only the newly relevant content.
   * Inputs: Timeline Board or Bookings. Output: selected view plus scoped or occupancy refresh.
   */
  setPrimaryView(view: 'Timeline Board' | 'Bookings'): void {
    if (this.primaryView === view) {
      return;
    }
    this.primaryView = view;
    this.gesture = null;
    if (view === 'Bookings') {
      this.bookingsState.refresh();
    } else {
      this.loadOccupancy();
    }
  }

  /**
   * Selects Active or Past and delegates endpoint switching to switchMap-backed state.
   * Inputs: desired bookings mode. Output: refreshed user-scoped endpoint selection.
   */
  setBookingsMode(mode: BookingsViewMode): void {
    this.bookingsMode = mode;
    this.bookingsState.setMode(mode);
  }

  /**
   * Updates readable room filtering without changing occupancy data or creating rows.
   * Inputs: native search input event. Output: trimmed case-insensitive rendered room projection.
   */
  updateRoomSearch(event: Event): void {
    this.roomSearch = (event.target as HTMLInputElement).value;
  }

  /**
   * Shifts both the selected date and seven-day anchor backward or forward by whole UTC weeks.
   * Inputs: direction -1 or +1. Output: coherent shifted date strip and bounded scroll.
   */
  shiftWeek(direction: -1 | 1): void {
    this.selectDate(this.addUtcDays(this.selectedDateUtc, direction * 7));
  }

  /**
   * Selects an arbitrary native date input value and reanchors the visible UTC week.
   * Inputs: native date input event. Output: selected valid date or no-op for incomplete input.
   */
  selectDateFromInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      this.selectDate(value);
    }
  }

  /**
   * Selects a UTC date and resets temporary direct-manipulation state.
   * Inputs: YYYY-MM-DD date. Output: reanchored seven-day strip and shared scroll reset.
   */
  selectDate(dateUtc: string): void {
    this.selectedDateUtc = dateUtc;
    this.scrollOffset = 0;
    this.gesture = null;
    this.reanchorDateStrip(dateUtc);
    this.loadOccupancy();
  }

  /**
   * Changes between eight-hour Slider and full-day Fit 24h presentation.
   * Inputs: selected zoom. Output: new canvas geometry and clamped common scroll offset.
   */
  setZoom(zoom: TimelineZoom): void {
    this.zoom = zoom;
    this.scrollOffset = TimelineGeometry.clampScroll(this.scrollOffset, this.viewportWidth, this.canvasWidth);
    this.changeDetector.markForCheck();
  }

  /**
   * Applies the one horizontal scrubber value shared by ruler, tracks, marker, blocks, selection, and ghost.
   * Inputs: native range input event. Output: bounded shared scroll offset.
   */
  scrub(event: Event): void {
    const requested = Number((event.target as HTMLInputElement).value);
    this.scrollOffset = TimelineGeometry.clampScroll(requested, this.viewportWidth, this.canvasWidth);
  }

  /**
   * Pans the same bounded scroll position as the scrubber in half-viewport increments.
   * Inputs: -1 left or +1 right. Output: clamped shared horizontal offset.
   */
  pan(direction: -1 | 1): void {
    this.scrollOffset = TimelineGeometry.clampScroll(
      this.scrollOffset + direction * this.viewportWidth / 2,
      this.viewportWidth,
      this.canvasWidth,
    );
  }

  /**
   * Retries the exact failed initial/load operation without reloading the page.
   * Inputs: none. Output: replacement users, rooms, occupancy, or scoped-booking request.
   */
  retryLoad(): void {
    const operation = this.lastFailedOperation;
    this.loadError = null;
    this.lastFailedOperation = null;
    switch (operation) {
      case 'users':
        this.loadUsers(true);
        break;
      case 'rooms':
        this.loadRooms();
        break;
      case 'occupancy':
        this.loadOccupancy();
        break;
      case 'bookings':
        this.bookingsState.refresh();
        break;
      default:
        this.loadUsers(true);
        this.loadRooms();
        this.loadOccupancy();
        this.bookingsState.refresh();
        break;
    }
  }

  /**
   * Returns unique API rooms matching the current search while preserving first-seen order.
   * Inputs: current API rooms and roomSearch fields. Output: filtered room rows with no hardcoded additions.
   */
  get filteredRooms(): RoomResponse[] {
    return TimelineViewModel.filterRooms(this.rooms, this.roomSearch);
  }

  /**
   * Derives the current 24-hour canvas width shared by every timeline visual.
   * Inputs: measured viewport width and selected zoom. Output: Fit width or three-viewport Slider canvas width.
   */
  get canvasWidth(): number {
    return TimelineGeometry.canvasWidth(this.viewportWidth, this.zoom);
  }

  /**
   * Derives the maximum bounded scrubber and pan position.
   * Inputs: current canvas and measured viewport widths. Output: nonnegative horizontal scroll range.
   */
  get maximumScroll(): number {
    return Math.max(0, this.canvasWidth - this.viewportWidth);
  }

  /**
   * Derives the floored current-day Now marker presentation.
   * Inputs: floored marker UTC, selected date, and canvas width. Output: positioned marker or null on other dates.
   */
  get nowMarker() {
    return TimelineViewModel.nowMarker(this.markerUtc, this.selectedDateUtc, this.canvasWidth);
  }

  /**
   * Derives actual-now elapsed shading independently of the floored marker.
   * Inputs: exact now UTC, selected date, and canvas width. Output: elapsed canvas width in pixels.
   */
  get pastShadeWidth(): number {
    return TimelineViewModel.pastShadeWidth(this.nowUtc, this.selectedDateUtc, this.canvasWidth);
  }

  /**
   * Maps an hourly label index to its shared horizontal position.
   * Inputs: zero-based hour index including terminal 24. Output: canvas pixel offset.
   */
  hourOffset(hour: number): number {
    return TimelineGeometry.minuteToOffset(hour * 60, this.canvasWidth);
  }

  /**
   * Maps one of the 24 subtle half-hour ticks to the shared horizontal position.
   * Inputs: zero-based tick index. Output: canvas pixel offset at half past the corresponding hour.
   */
  halfHourOffset(index: number): number {
    return TimelineGeometry.minuteToOffset(index * 60 + 30, this.canvasWidth);
  }

  /**
   * Projects all-active booking slots for a room/day using current active-user ownership.
   * Inputs: API roomId. Output: anonymous or full-detail occupancy blocks without identity leaks.
   */
  occupancyFor(roomId: string): TimelineOccupancyBlock[] {
    return TimelineViewModel.projectOccupancy(
      this.activeBookings.filter((booking) => booking.roomId === roomId),
      this.activeUser?.userId ?? '',
      this.selectedDateUtc,
      this.nowUtc,
    );
  }

  /** Shared occupancy/ghost left-edge mapping. Inputs: exact UTC boundary. Output: pixel offset. */
  timeOffset(valueUtc: string): number {
    return TimelineGeometry.utcToOffset(this.selectedDateUtc, valueUtc, this.canvasWidth);
  }

  /** Shared block width mapping. Inputs: visible start/end boundaries. Output: nonnegative pixel width. */
  timeWidth(startUtc: string, endUtc: string): number {
    return Math.max(0, this.timeOffset(endUtc) - this.timeOffset(startUtc));
  }

  /**
   * Opens the shared native cancellation dialog for an owned unstarted visible segment.
   * Inputs: privacy-safe occupancy block retaining parent/slot references. Output: configured native dialog or guarded no-op.
   */
  openTimelineCancellation(block: TimelineOccupancyBlock): void {
    if (!block.canCancel) {
      return;
    }
    this.cancellationBooking = block.booking;
    this.cancellationSlot = block.selectedSlot;
    this.changeDetector.detectChanges();
    this.timelineCancellationDialog?.open();
  }

  /**
   * Begins an open-space pointer gesture and snaps its anchor through shared track geometry.
   * Inputs: pointer event and API room. Output: active gesture state or no-op for occupied controls/past space.
   */
  onTrackPointerDown(event: PointerEvent, room: RoomResponse): void {
    if (event.button !== 0 || (event.target as HTMLElement).closest('[data-testid="occupancy-block"]') !== null) {
      return;
    }
    const anchorUtc = this.pointerUtc(event);
    if (Date.parse(anchorUtc) <= Date.parse(this.nowUtc)) {
      return;
    }
    this.gesture = { roomId: room.roomId, anchorUtc, releaseUtc: anchorUtc, pointerId: event.pointerId };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  /**
   * Updates only an active matching gesture; plain hover never creates a tooltip.
   * Inputs: pointer move event. Output: snapped release position and temporary selection feedback.
   */
  onTrackPointerMove(event: PointerEvent): void {
    if (this.gesture === null || this.gesture.pointerId !== event.pointerId) {
      return;
    }
    this.gesture = { ...this.gesture, releaseUtc: this.pointerUtc(event) };
  }

  /**
   * Completes click/drag selection, hides its tooltip, and opens valid proposals in the non-modal drawer.
   * Inputs: pointer up event. Output: drawer selection or no proposal for invalid/occupied/short ranges.
   */
  onTrackPointerUp(event: PointerEvent): void {
    if (this.gesture === null || this.gesture.pointerId !== event.pointerId) {
      return;
    }
    const completed = { ...this.gesture, releaseUtc: this.pointerUtc(event) };
    const proposal = TimelineSelection.propose({
      roomId: completed.roomId,
      dateUtc: this.selectedDateUtc,
      nowUtc: this.nowUtc,
      anchorUtc: completed.anchorUtc,
      releaseUtc: completed.releaseUtc,
      occupied: this.occupancyFor(completed.roomId).map((block) => ({
        startUtc: block.startUtc,
        endUtc: block.endUtc,
      })),
    });
    this.gesture = null;
    if (proposal !== null) {
      this.openDrawer(proposal);
    }
  }

  /**
   * Cancels gesture-only feedback when the pointer interaction is aborted.
   * Inputs: none. Output: null gesture and no lingering tooltip/selection.
   */
  cancelGesture(): void {
    this.gesture = null;
  }

  /**
   * Derives the current snapped proposal solely for active temporary selection display.
   * Inputs: active gesture, selected day, actual now, and occupied intervals. Output: clamped proposal or null at rest.
   */
  get gestureProposal(): TimelineSelectionProposal | null {
    if (this.gesture === null) {
      return null;
    }
    return TimelineSelection.propose({
      roomId: this.gesture.roomId,
      dateUtc: this.selectedDateUtc,
      nowUtc: this.nowUtc,
      anchorUtc: this.gesture.anchorUtc,
      releaseUtc: this.gesture.releaseUtc,
      occupied: this.occupancyFor(this.gesture.roomId).map((block) => ({
        startUtc: block.startUtc,
        endUtc: block.endUtc,
      })),
    });
  }

  /**
   * Derives the snapped UTC tooltip only while a pointer gesture is active.
   * Inputs: current gesture proposal and active gesture state. Output: readable range text or null at rest.
   */
  get gestureTooltip(): string | null {
    const proposal = this.gestureProposal;
    return TimelineSelection.tooltip(
      proposal?.startUtc ?? null,
      proposal?.endUtc ?? null,
      this.gesture !== null,
    );
  }

  /**
   * Closes temporary drawer state after explicit dismissal without sending any request.
   * Inputs: none. Output: cleared selection and ghost.
   */
  dismissDrawer(): void {
    this.drawerSelection = null;
    this.ghost = null;
  }

  /**
   * Receives successful creation, removes temporary state, and reloads occupancy plus current user bookings.
   * Inputs: created API booking (identity is not rendered here). Output: two-view refresh and closed drawer inputs.
   */
  onBookingCreated(): void {
    this.drawerSelection = null;
    this.ghost = null;
    this.refreshAfterMutation();
  }

  /** Stores a sanitized drawer ghost for shared timeline rendering. Inputs: ghost or null. Output: current ghost state. */
  onGhostChanged(ghost: BookingGhost | null): void {
    this.ghost = ghost;
  }

  /**
   * Clears timeline cancellation context and refreshes both views after confirmed deletion.
   * Inputs: none. Output: cancelled space reloaded without optimistic occupancy removal.
   */
  onTimelineCancelCompleted(): void {
    this.cancellationBooking = null;
    this.cancellationSlot = null;
    this.refreshAfterMutation();
  }

  /**
   * Computes the visible-day slice of an edited multi-day ghost.
   * Inputs: current sanitized ghost. Output: clamped visible start/end or null when off-screen/invalid.
   */
  visibleGhostRange(): { startUtc: string; endUtc: string } | null {
    if (this.ghost === null) {
      return null;
    }
    const dayStart = Date.parse(`${this.selectedDateUtc}T00:00:00Z`);
    const dayEnd = dayStart + 24 * 60 * 60_000;
    const start = Math.max(dayStart, Date.parse(this.ghost.startUtc));
    const end = Math.min(dayEnd, Date.parse(this.ghost.endUtc));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return null;
    }
    return { startUtc: UtcTimeHelper.formatUtc(start), endUtc: UtcTimeHelper.formatUtc(end) };
  }

  /**
   * Preserves the clock's complete UTC instant for strict validation and elapsed-time calculations.
   * Inputs: Date supplied by the injectable timeline clock. Output: exact uppercase trailing-Z UTC timestamp.
   */
  formatActualNow(now: Date): string {
    return `${now.toISOString().slice(0, 19)}Z`;
  }

  /**
   * Reads the actual timeline content width and keeps the shared scroll offset within its new bounds.
   * Inputs: rendered timeline ViewChild clientWidth. Output: measured positive width or retained fallback before layout.
   */
  private measureViewport(): void {
    const measuredWidth = this.timelineViewport?.nativeElement.clientWidth ?? 0;
    if (measuredWidth <= 0) {
      return;
    }
    this.viewportWidth = measuredWidth;
    this.scrollOffset = TimelineGeometry.clampScroll(this.scrollOffset, this.viewportWidth, this.canvasWidth);
    this.changeDetector.markForCheck();
  }

  /**
   * Loads users through the shared memory-only store and normalizes initial/retry failures.
   * Inputs: optional force reload for explicit retry. Output: shared users$ and automatic first-user selection.
   */
  private loadUsers(forceReload = false): void {
    this.loadError = null;
    this.subscriptions.add(this.activeUserStore.loadUsers(forceReload).subscribe({
      error: (error: unknown) => this.setLoadError(error, 'users'),
    }));
  }

  /** Loads the complete API room page with no fallback data. Inputs: none. Output: room state or normalized retry banner. */
  private loadRooms(): void {
    this.loadError = null;
    this.subscriptions.add(this.roomsApi.getAllRooms().subscribe({
      next: (rooms) => {
        this.rooms = rooms;
        if (this.lastFailedOperation === 'rooms') {
          this.lastFailedOperation = null;
        }
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => this.setLoadError(error, 'rooms'),
    }));
  }

  /** Loads all active bookings without filters so off-day drawer conflicts remain known. Inputs: none. Output: occupancy state. */
  private loadOccupancy(): void {
    this.loadError = null;
    this.subscriptions.add(this.bookingsApi.getActiveBookings().subscribe({
      next: (bookings) => {
        this.activeBookings = bookings;
        if (this.lastFailedOperation === 'occupancy') {
          this.lastFailedOperation = null;
        }
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => this.setLoadError(error, 'occupancy'),
    }));
  }

  /** Shared successful-mutation refresh for occupancy and current Active/Past scope. Inputs: none. Output: fresh two-view data. */
  refreshAfterMutation(): void {
    this.loadOccupancy();
    this.bookingsState.refresh();
  }

  /** Opens a valid snapped selection in the non-modal drawer. Inputs: room/start/end proposal. Output: selection input and reset ghost. */
  private openDrawer(proposal: TimelineSelectionProposal): void {
    this.ghost = null;
    this.drawerSelection = { ...proposal };
  }

  /** Converts pointer coordinates using the transformed track's own shared canvas bounds. Inputs: pointer event. Output: snapped UTC instant. */
  private pointerUtc(event: PointerEvent): string {
    const track = event.currentTarget as HTMLElement;
    const bounds = track.getBoundingClientRect();
    const offset = Math.min(this.canvasWidth, Math.max(0, event.clientX - bounds.left));
    return TimelineGeometry.offsetToUtc(this.selectedDateUtc, offset, this.canvasWidth);
  }

  /** Rebuilds seven consecutive UTC dates beginning at the supplied anchor. Inputs: YYYY-MM-DD anchor. Output: dateStrip mutation. */
  private reanchorDateStrip(anchorUtc: string): void {
    this.dateStrip = Array.from({ length: 7 }, (_, index) => this.addUtcDays(anchorUtc, index));
  }

  /** Adds calendar days using UTC fields only. Inputs: YYYY-MM-DD and signed day count. Output: shifted YYYY-MM-DD. */
  private addUtcDays(dateUtc: string, days: number): string {
    const value = new Date(`${dateUtc}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }

  /** Normalizes raw HTTP or already parsed store errors into one accessible retry banner. Inputs: error and operation. Output: loadError state. */
  private setLoadError(
    error: unknown,
    operation: 'users' | 'rooms' | 'occupancy' | 'bookings',
  ): void {
    const candidate = error as Partial<ApiProblemError> | null;
    this.loadError = candidate !== null && typeof candidate === 'object' && typeof candidate.kind === 'string' &&
      typeof candidate.title === 'string' && typeof candidate.detail === 'string'
      ? candidate as ApiProblemError
      : ProblemDetailsErrorParser.parse(error as HttpErrorResponse);
    this.lastFailedOperation = operation;
    this.changeDetector.markForCheck();
  }
}
