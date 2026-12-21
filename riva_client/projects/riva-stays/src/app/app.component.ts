// API-backed Riva Stays shell with blank controls, immediate remaining-Today cards, Reserve, jump recovery, and refresh.
import { AsyncPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import {
  ActiveUserStoreService,
  BookingsApiService,
  ProblemDetailsErrorParser,
  RoomsApiService,
} from 'booking-api';
import type {
  ApiProblemError,
  BookingResponse,
  RoomResponse,
  UserResponse,
} from 'booking-api';
import { Observable, Subscription } from 'rxjs';
import { MyStaysStateService } from './my-stays/my-stays-state.service';
import { MyStaysComponent } from './my-stays/my-stays.component';
import type { MyStaysMode } from './my-stays/my-stays-mode';
import { ReserveDialogComponent } from './reserve/reserve-dialog.component';
import { StayAvailability } from './finder/stay-availability';
import { StayClockService } from './finder/stay-clock.service';
import { StayPresets } from './finder/stay-presets';
import { StaySearch } from './finder/stay-search';
import type { StayTimeOption } from './finder/stay-time-option';
import type { SuiteAvailability } from './finder/suite-availability';
import type { UtcInterval } from './finder/utc-interval';

@Component({
  selector: 'riva-root',
  standalone: true,
  imports: [AsyncPipe, MyStaysComponent, ReserveDialogComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit, OnDestroy {
  readonly users$: Observable<UserResponse[]>;

  rooms: RoomResponse[] = [];
  activeBookings: BookingResponse[] = [];
  scopedBookings: BookingResponse[] = [];
  activeUser: UserResponse | null = null;
  primaryView: 'Find a Stay' | 'My Stays' = 'Find a Stay';
  staysMode: MyStaysMode = 'Active';
  checkInDate = '';
  checkInTime = '';
  checkOutDate = '';
  checkOutTime = '';
  nowUtc: string;
  loadError: ApiProblemError | null = null;
  jumpFeedback = '';
  reserveRoom: RoomResponse | null = null;
  reserveRange: UtcInterval | null = null;
  reserveOpenWindows: UtcInterval[] = [];
  reservePrefillMode: 'explicit' | 'implicit-today' = 'implicit-today';
  reserveSynchronizationRevision = 0;

  @ViewChild(ReserveDialogComponent)
  private reserveDialog?: ReserveDialogComponent;

  private readonly subscriptions = new Subscription();
  private lastFailedOperation: 'users' | 'rooms' | 'occupancy' | 'stays' | null = null;
  private lastFinderSelectionKey = JSON.stringify(['', '', '', '']);

  /**
   * Last calculated suite cards and the inputs they were calculated from. Change detection (including every clock
   * tick) reads availableSuites several times; the cards are only recalculated when the range, the rooms array, or
   * the active-bookings array changes. Both arrays are always replaced on reload, never mutated in place.
   */
  private suitesCache: {
    rooms: RoomResponse[];
    bookings: BookingResponse[];
    startUtc: string;
    endUtc: string;
    suites: SuiteAvailability[];
  } | null = null;
  private finderSelectionRevision = 0;

  /**
   * Creates the shell with shared stores/endpoints and a deterministic app clock without initial HTTP calls.
   * Inputs: injected API/state/clock collaborators. Output: blank finder controls and explicit current UTC state.
   */
  constructor(
    readonly activeUserStore: ActiveUserStoreService,
    private readonly roomsApi: RoomsApiService,
    private readonly bookingsApi: BookingsApiService,
    readonly myStaysState: MyStaysStateService,
    private readonly clock: StayClockService,
    private readonly changeDetector: ChangeDetectorRef,
  ) {
    this.users$ = this.activeUserStore.users$;
    this.nowUtc = this.clock.nowUtc().toISOString();
  }

  /**
   * Starts API loads, clock/active-user subscriptions, and hidden-but-live scoped My Stays state.
   * Inputs: none. Output: live users, rooms, unfiltered occupancy, and cancellable user-scoped bookings.
   */
  ngOnInit(): void {
    this.subscriptions.add(this.activeUserStore.activeUser$.subscribe((user) => {
      this.activeUser = user;
      this.changeDetector.markForCheck();
    }));
    this.subscriptions.add(this.myStaysState.bookings$.subscribe((bookings) => {
      this.scopedBookings = bookings;
      this.changeDetector.markForCheck();
    }));
    this.subscriptions.add(this.myStaysState.errors$.subscribe((error) => {
      if (error !== null) {
        this.setLoadError(error, 'stays');
      } else if (this.lastFailedOperation === 'stays') {
        this.clearLoadError('stays');
      }
    }));
    this.subscriptions.add(this.clock.clockUtc$.subscribe((now) => {
      this.nowUtc = now.toISOString();
      this.changeDetector.markForCheck();
    }));
    this.loadUsers();
    this.loadRooms();
    this.loadOccupancy();
  }

  /**
   * Tears down every app-owned clock, store, state, and HTTP subscription.
   * Inputs: none. Output: no background polling or in-flight app request remains owned by this shell.
   */
  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  /**
   * Selects only an API-loaded user through the shared store; finder occupancy is intentionally unchanged.
   * Inputs: native Active User select event. Output: immediate user-scoped My Stays replacement.
   */
  selectActiveUser(event: Event): void {
    this.activeUserStore.selectUser((event.target as HTMLSelectElement).value);
  }

  /**
   * Switches between the exactly two primary application views.
   * Inputs: Find a Stay or My Stays. Output: selected navigation state without discarding finder values.
   */
  setPrimaryView(view: 'Find a Stay' | 'My Stays'): void {
    this.primaryView = view;
  }

  /**
   * Selects Active or Past scoped endpoint behavior for My Stays.
   * Inputs: desired mode. Output: reactive switchMap scope change and selected toggle state.
   */
  setStaysMode(mode: MyStaysMode): void {
    this.staysMode = mode;
    this.myStaysState.setMode(mode);
  }

  /**
   * Updates one finder control and quietly recalculates only complete eligible ranges.
   * Inputs: control name and native event. Output: retained value and cleared stale jump feedback.
   */
  onFinderControl(
    control: 'checkInDate' | 'checkInTime' | 'checkOutDate' | 'checkOutTime',
    event: Event,
  ): void {
    this[control] = (event.target as HTMLInputElement | HTMLSelectElement).value;
    this.jumpFeedback = '';
    this.trackFinderSelectionTransition();
  }

  /**
   * Prevents native search-form submission from reloading the standalone application.
   * Inputs: submit event. Output: prevented navigation; all finder work remains reactive.
   */
  onSearchSubmit(event: Event): void {
    event.preventDefault();
  }

  /**
   * Applies one locked dynamic UTC preset to all four controls and immediately reveals recalculated cards.
   * Inputs: Tonight, Weekend · 2 Nights, or Day-Use · 4h. Output: populated custom selectors from the injected clock.
   */
  applyPreset(preset: 'Tonight' | 'Weekend · 2 Nights' | 'Day-Use · 4h'): void {
    const now = this.clock.nowUtc();
    const range = preset === 'Tonight'
      ? StayPresets.tonight(now)
      : preset === 'Weekend · 2 Nights'
        ? StayPresets.weekend(now)
        : StayPresets.dayUse(now);
    this.setRangeFromInterval(range);
    this.jumpFeedback = '';
  }

  /**
   * Returns the current UTC calendar date for both native date-input minima.
   * Inputs: none. Output: YYYY-MM-DD from explicit nowUtc.
   */
  get currentUtcDate(): string {
    return this.nowUtc.slice(0, 10);
  }

  /**
   * Supplies all accessible quarter-hour choices for a finder date.
   * Inputs: selected YYYY-MM-DD value. Output: 96 options with today choices at or before now disabled.
   */
  timeOptions(dateUtc: string): StayTimeOption[] {
    return StaySearch.timeOptions(dateUtc, this.nowUtc);
  }

  /**
   * Builds the selected interval only when all four controls form a complete eligible finder range.
   * Inputs: current controls and explicit now. Output: half-open UTC range or null without validation messaging.
   */
  get selectedRange(): UtcInterval | null {
    if (!this.checkInDate || !this.checkInTime || !this.checkOutDate || !this.checkOutTime) {
      return null;
    }
    const range = {
      startUtc: `${this.checkInDate}T${this.checkInTime}:00Z`,
      endUtc: `${this.checkOutDate}T${this.checkOutTime}:00Z`,
    };
    return StaySearch.isEligibleRange(range, this.nowUtc) ? range : null;
  }

  /**
   * Identifies the implicit state without writing any of the four native finder controls.
   * Inputs: current control values. Output: true only when every finder control is blank.
   */
  get allFinderControlsBlank(): boolean {
    return !this.checkInDate && !this.checkInTime && !this.checkOutDate && !this.checkOutTime;
  }

  /**
   * Resolves one shared effective range for cards, counts, empty states, Reserve, and jump.
   * Inputs: explicit controls and injected current UTC state. Output: eligible explicit range, implicit Today, or null.
   */
  get effectiveRange(): UtcInterval | null {
    return this.allFinderControlsBlank ? StaySearch.remainingToday(this.nowUtc) : this.selectedRange;
  }

  /**
   * Detects the dedicated final-quarter-hour state so zero-duration ranges never enter availability searches.
   * Inputs: blank-control state and shared effective range. Output: true only for an implicit equal-bound range.
   */
  get isLateEveningZeroDuration(): boolean {
    if (!this.allFinderControlsBlank) {
      return false;
    }
    const range = this.effectiveRange;
    return range !== null && Date.parse(range.startUtc) === Date.parse(range.endUtc);
  }

  /**
   * Calculates each API room independently and omits every room without a 15-minute free interval.
   * Reuses the previous result while the range, rooms, and active bookings are unchanged.
   * Inputs: current rooms, unfiltered active BookingSlots, and positive effective range. Output: renderable suite cards.
   */
  get availableSuites(): SuiteAvailability[] {
    const selected = this.effectiveRange;
    if (selected === null || Date.parse(selected.endUtc) <= Date.parse(selected.startUtc)) {
      return [];
    }
    const cache = this.suitesCache;
    if (
      cache !== null &&
      cache.rooms === this.rooms &&
      cache.bookings === this.activeBookings &&
      cache.startUtc === selected.startUtc &&
      cache.endUtc === selected.endUtc
    ) {
      return cache.suites;
    }
    const suites = this.rooms
      .map((room) => ({
        room,
        openWindows: StayAvailability.openWindows(room.roomId, selected, this.activeBookings),
      }))
      .filter((suite) => suite.openWindows.length > 0);
    this.suitesCache = {
      rooms: this.rooms,
      bookings: this.activeBookings,
      startUtc: selected.startUtc,
      endUtc: selected.endUtc,
      suites,
    };
    return suites;
  }

  /**
   * Counts omitted API rooms for explicit or positive implicit ranges, never for late-evening zero duration.
   * Inputs: current API rooms, effective range, and calculated cards. Output: zero or unavailable room count.
   */
  get unavailableCount(): number {
    const range = this.effectiveRange;
    if (range === null || Date.parse(range.endUtc) <= Date.parse(range.startUtc)) {
      return 0;
    }
    return this.rooms.length - this.availableSuites.length;
  }

  /**
   * Determines both positive-range and late-evening recovery without mislabeling an empty API room response.
   * Inputs: current rooms, effective range, and calculated cards. Output: true when rooms exist but no cards can render.
   */
  get showNoAvailability(): boolean {
    return this.rooms.length > 0 && this.effectiveRange !== null && this.availableSuites.length === 0;
  }

  /**
   * Formats the live clock pill using UTC fields and avoids live-region announcement of every tick.
   * Inputs: none. Output: readable UTC timestamp text.
   */
  get clockText(): string {
    return `UTC · ${this.nowUtc.slice(0, 10)} · ${this.nowUtc.slice(11, 19)}`;
  }

  /**
   * Delegates deterministic suite accent selection to stable room identity.
   * Inputs: API room. Output: stable CSS accent value.
   */
  accentFor(room: RoomResponse): string {
    return StayAvailability.accentFor(room);
  }

  /**
   * Opens Reserve with the clicked card's exact effective range, mode, and current open windows.
   * Inputs: renderable suite card model. Output: captured modal inputs and no POST until explicit submission.
   */
  openReserve(suite: SuiteAvailability): void {
    const range = this.effectiveRange;
    if (range === null || Date.parse(range.endUtc) <= Date.parse(range.startUtc)) {
      return;
    }
    this.reserveRoom = suite.room;
    this.reserveRange = range;
    this.reserveOpenWindows = suite.openWindows;
    this.reservePrefillMode = this.allFinderControlsBlank ? 'implicit-today' : 'explicit';
    this.reserveSynchronizationRevision = this.finderSelectionRevision;
    this.changeDetector.detectChanges();
    this.reserveDialog?.open();
  }

  /**
   * Clears all parent Reserve state after any idle native or programmatic close without reloading finder data.
   * Inputs: child close notification; payload is not needed. Output: idempotently cleared modal state and scheduled DOM update.
   */
  onReserveClosed(): void {
    this.clearReserveState();
    this.changeDetector.markForCheck();
  }

  /**
   * Reloads exactly rooms, unfiltered occupancy, and the current scoped stays without touching users or finder values.
   * Inputs: top-bar Refresh activation. Output: three independent non-destructive API refreshes.
   */
  refreshAll(): void {
    this.loadRooms();
    this.loadOccupancy();
    this.myStaysState.refresh();
  }

  /**
   * Searches all loaded rooms for the same-duration opening or the exact one-hour late-evening fallback.
   * Inputs: shared effective range, rooms, injected now, and unfiltered occupancy. Output: jumped controls or neutral feedback.
   */
  jumpToNextWindow(): void {
    const selected = this.effectiveRange;
    if (selected === null || this.rooms.length === 0) {
      return;
    }
    const searchRange = this.isLateEveningZeroDuration
      ? StaySearch.lateEveningFallbackRange(this.nowUtc)
      : selected;
    if (Date.parse(searchRange.endUtc) <= Date.parse(searchRange.startUtc)) {
      return;
    }
    const next = StaySearch.findNextWindow(
      this.rooms, this.activeBookings, searchRange, this.clock.nowUtc(),
    );
    if (next === null) {
      this.jumpFeedback = 'No same-duration conflict-free window exists within the 90-day horizon.';
      return;
    }
    this.setRangeFromInterval(next);
    this.jumpFeedback = '';
  }

  /**
   * Refreshes both unfiltered finder occupancy and current hidden/visible user-scoped stays after creation.
   * Inputs: created response is not needed. Output: two coordinated API refreshes while finder values remain intact.
   */
  onBookingCreated(): void {
    this.clearReserveState();
    this.changeDetector.markForCheck();
    this.refreshAfterMutation();
  }

  /**
   * Refreshes the same two views after either parent-stay or single-night shared cancellation succeeds.
   * Inputs: none. Output: unfiltered occupancy and current My Stays requests without optimistic data removal.
   */
  onStayCancellationCompleted(): void {
    this.refreshAfterMutation();
  }

  /**
   * Reissues the actual failed load category, including forced user-store retry or current scoped refresh.
   * Inputs: none. Output: replacement HTTP operation without a page reload.
   */
  retryFailedLoad(): void {
    switch (this.lastFailedOperation) {
      case 'users':
        this.loadUsers(true);
        break;
      case 'rooms':
        this.loadRooms();
        break;
      case 'occupancy':
        this.loadOccupancy();
        break;
      case 'stays':
        this.myStaysState.refresh();
        break;
      case null:
        break;
    }
  }

  /**
   * Writes all four native UTC controls from one interval.
   * Inputs: preset or next-window UTC interval. Output: synchronized date/time values and immediate getter-based rerender.
   */
  private setRangeFromInterval(range: UtcInterval): void {
    this.checkInDate = range.startUtc.slice(0, 10);
    this.checkInTime = range.startUtc.slice(11, 16);
    this.checkOutDate = range.endUtc.slice(0, 10);
    this.checkOutTime = range.endUtc.slice(11, 16);
    this.trackFinderSelectionTransition();
  }

  /**
   * Records every distinct finder control state, including quiet partial and ineligible states.
   * Inputs: the four current finder values. Output: a monotonic transition revision and valid-selection synchronization;
   * duplicate native input/change events and non-finder updates leave the revision unchanged.
   */
  private trackFinderSelectionTransition(): void {
    const selectionKey = JSON.stringify([
      this.checkInDate, this.checkInTime, this.checkOutDate, this.checkOutTime,
    ]);
    if (selectionKey === this.lastFinderSelectionKey) {
      return;
    }
    this.lastFinderSelectionKey = selectionKey;
    this.finderSelectionRevision++;
    this.synchronizeOpenReserve();
  }

  /**
   * Synchronizes an open fixed-suite dialog only for a new complete eligible or all-blank selection.
   * Inputs: current finder controls, fixed room, and live occupancy. Output: exact range/mode and current open windows;
   * partial, ineligible, and zero-duration states retain the last valid editable modal values.
   */
  private synchronizeOpenReserve(): void {
    if (this.reserveRoom === null) {
      return;
    }
    const range = this.effectiveRange;
    if (range === null || Date.parse(range.endUtc) <= Date.parse(range.startUtc)) {
      return;
    }
    const mode = this.allFinderControlsBlank ? 'implicit-today' : 'explicit';
    this.reserveRange = range;
    this.reservePrefillMode = mode;
    this.reserveSynchronizationRevision = this.finderSelectionRevision;
    this.reserveOpenWindows = StayAvailability.openWindows(
      this.reserveRoom.roomId, range, this.activeBookings,
    );
  }

  /**
   * Recomputes only open-window context after occupancy changes, leaving authoritative range and modal edits untouched.
   * Inputs: fixed room/range and newly loaded active bookings. Output: current live open windows for the open dialog.
   */
  private refreshReserveOpenWindows(): void {
    if (this.reserveRoom === null || this.reserveRange === null) {
      return;
    }
    this.reserveOpenWindows = StayAvailability.openWindows(
      this.reserveRoom.roomId, this.reserveRange, this.activeBookings,
    );
  }

  /**
   * Clears every piece of parent-owned Reserve state using one idempotent close path.
   * Inputs: none. Output: no fixed room, range, windows, or stale prefill discriminator remains active.
   */
  private clearReserveState(): void {
    this.reserveRoom = null;
    this.reserveRange = null;
    this.reserveOpenWindows = [];
    this.reservePrefillMode = 'implicit-today';
    this.reserveSynchronizationRevision = 0;
  }

  /**
   * Triggers the shared post-mutation refresh pair.
   * Inputs: none. Output: finder and My Stays reloads independent of primary-view visibility.
   */
  private refreshAfterMutation(): void {
    this.loadOccupancy();
    this.myStaysState.refresh();
  }

  /**
   * Loads or force-retries users through the sole shared active-user store.
   * Inputs: forceReload for retry. Output: cached API users, automatic selection, and normalized accessible failures.
   */
  private loadUsers(forceReload = false): void {
    const request = forceReload
      ? this.activeUserStore.retryLoadUsers()
      : this.activeUserStore.loadUsers();
    this.subscriptions.add(request.subscribe({
      next: () => this.clearLoadError('users'),
      error: (error: unknown) => this.setLoadError(this.normalizeError(error), 'users'),
    }));
  }

  /**
   * Loads the fixed first room page and retains API order for availability and jump tie-breaking.
   * Inputs: none. Output: room DTO array or normalized load banner.
   */
  private loadRooms(): void {
    this.subscriptions.add(this.roomsApi.getAllRooms().subscribe({
      next: (rooms) => {
        this.rooms = rooms;
        this.clearLoadError('rooms');
      },
      error: (error: unknown) => this.setLoadError(ProblemDetailsErrorParser.parse(error as HttpErrorResponse), 'rooms'),
    }));
  }

  /**
   * Loads active bookings with no date or room filters for arbitrary ranges and future jump calculations.
   * Inputs: none. Output: unfiltered BookingSlot occupancy or normalized load banner.
   */
  private loadOccupancy(): void {
    this.subscriptions.add(this.bookingsApi.getActiveBookings().subscribe({
      next: (bookings) => {
        this.activeBookings = bookings;
        this.refreshReserveOpenWindows();
        this.clearLoadError('occupancy');
      },
      error: (error: unknown) => this.setLoadError(
        ProblemDetailsErrorParser.parse(error as HttpErrorResponse), 'occupancy',
      ),
    }));
  }

  /**
   * Records one visible load failure and its concrete retry operation.
   * Inputs: normalized problem and category. Output: accessible banner model.
   */
  private setLoadError(
    error: ApiProblemError,
    operation: 'users' | 'rooms' | 'occupancy' | 'stays',
  ): void {
    this.loadError = error;
    this.lastFailedOperation = operation;
    this.changeDetector.markForCheck();
  }

  /**
   * Clears only the currently displayed category after successful retry/new load.
   * Inputs: successful category. Output: removed stale banner when it owns that category.
   */
  private clearLoadError(operation: 'users' | 'rooms' | 'occupancy' | 'stays'): void {
    if (this.lastFailedOperation === operation) {
      this.loadError = null;
      this.lastFailedOperation = null;
    }
    this.changeDetector.markForCheck();
  }

  /**
   * Preserves already-normalized shared-store errors while parsing raw HttpErrorResponse values.
   * Inputs: unknown failed load value. Output: privacy-safe ApiProblemError with exact API text retained.
   */
  private normalizeError(error: unknown): ApiProblemError {
    if (error !== null && typeof error === 'object' && 'kind' in error && 'title' in error && 'detail' in error) {
      return error as ApiProblemError;
    }
    return ProblemDetailsErrorParser.parse(error as HttpErrorResponse);
  }
}
