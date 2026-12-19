// Integration tests for direct API URLs, exact shell ProblemDetails, unique rooms/ruler DOM, privacy, refresh, and retry.
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingResponse, RoomResponse, UserResponse } from 'booking-api';
import {
  createTestBooking,
  createTestRooms,
  createTestSlot,
  createTestUsers,
} from '../../../booking-api/src/testing/booking-fixtures';
import { configureHttpTesting } from '../../../booking-api/src/testing/http-testing';
import { AppComponent } from '../app/app.component';
import { BookingDrawerComponent } from '../app/booking-drawer/booking-drawer.component';
import { BookingsViewComponent } from '../app/bookings/bookings-view.component';

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let http: HttpTestingController;
  let users: UserResponse[];
  let rooms: RoomResponse[];

  /** Creates the shell and answers its initial API requests. Inputs: rooms/bookings responses. Output: stable detected app. */
  function renderApp(roomResponse: RoomResponse[] = rooms, bookings: BookingResponse[] = []): void {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    http.expectOne('http://localhost:5050/v1/rooms?page=1&pageSize=50').flush({
      items: roomResponse, page: 1, pageSize: 50, totalCount: roomResponse.length, totalPages: 1,
    });
    const occupancy = http.expectOne((request) => request.url === 'http://localhost:5050/v1/bookings' && request.method === 'GET');
    expect(occupancy.request.params.keys()).toEqual([]);
    occupancy.flush(bookings);
    flushScopedBookings();
    fixture.detectChanges();
  }

  /** Completes any currently requested active-user booking lists. Inputs: none. Output: empty scoped lists. */
  function flushScopedBookings(): void {
    for (const request of http.match((candidate) => /^http:\/\/localhost:5050\/v1\/users\/[^/]+\/bookings$/.test(candidate.url))) {
      request.flush([]);
    }
  }

  /** Expects and completes one unfiltered all-active occupancy reload. Inputs: optional API bookings. Output: detected refreshed timeline. */
  function flushOccupancyRefresh(bookings: BookingResponse[] = []): void {
    const occupancy = http.expectOne((request) => request.url === 'http://localhost:5050/v1/bookings' && request.method === 'GET');
    expect(occupancy.request.params.keys()).toEqual([]);
    occupancy.flush(bookings);
    fixture.detectChanges();
  }

  /** Changes the native active-user select through its accessible control. Inputs: user ID. Output: detected ownership state. */
  function selectUser(userId: string): void {
    const select = fixture.nativeElement.querySelector('select[name="activeUser"]') as HTMLSelectElement;
    select.value = userId;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushScopedBookings();
    fixture.detectChanges();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:07:44Z'));
    configureHttpTesting();
    TestBed.configureTestingModule({ imports: [AppComponent] });
    http = TestBed.inject(HttpTestingController);
    users = createTestUsers();
    rooms = createTestRooms();
  });

  afterEach(() => {
    fixture?.destroy();
    http.verify();
    vi.useRealTimers();
  });

  it('renders the locked brand and exactly two keyboard-operable primary views', () => {
    renderApp();
    expect(fixture.nativeElement.textContent).toContain('Riva Workspace — Resource Timeline');
    const tabs = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="primary-view"]') as NodeListOf<HTMLButtonElement>);
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['Timeline Board', 'Bookings']);
    expect(tabs.every((tab) => tab.tagName === 'BUTTON')).toBe(true);
    expect(tabs[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('renders each API room once with no hardcoded extras and filters case-insensitively', () => {
    renderApp([rooms[0], rooms[1], { ...rooms[0], roomName: 'Duplicate' }]);
    let rows = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="room-row"]') as NodeListOf<HTMLElement>);
    expect(rows.map((row) => row.dataset['roomId'])).toEqual(['room-1', 'room-2']);
    expect(rows.map((row) => row.textContent)).toEqual(['North', 'South']);

    const search = fixture.nativeElement.querySelector('input[name="roomSearch"]') as HTMLInputElement;
    search.value = '  nOrTh ';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    rows = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="room-row"]') as NodeListOf<HTMLElement>);
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toBe('North');
  });

  it('renders all 25 hourly ruler labels, subtle half-hour ticks, and actual-now/floored-marker boundaries', () => {
    renderApp();
    const labels = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="ruler-hour"]') as NodeListOf<HTMLElement>);
    expect(labels.map((label) => label.textContent?.trim())).toEqual([
      ...Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`),
      '24:00',
    ]);
    const ticks = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="half-hour-tick"]') as NodeListOf<HTMLElement>);
    expect(ticks).toHaveLength(24);
    expect(ticks.every((tick) => (tick.textContent ?? '').trim() === '')).toBe(true);

    const marker = fixture.nativeElement.querySelector('[data-testid="now-marker"]') as HTMLElement;
    expect(marker.textContent).toContain('Now (UTC)');
    expect(marker.dataset['timeUtc']).toBe('2026-12-17T12:00:00Z');
    const shade = fixture.nativeElement.querySelector('[data-testid="past-shade"]') as HTMLElement;
    expect(shade.dataset['throughUtc']).toBe('2026-12-17T12:07:44Z');
    expect(shade.getAttribute('aria-label')).toMatch(/past|elapsed|unavailable/i);
  });

  it.each([480, 1200])('measures a %ipx viewport for Fit 24h and bounded Slider access through 24:00', (viewportWidth) => {
    renderApp();
    const viewport = fixture.nativeElement.querySelector('.timeline-viewport') as HTMLElement;
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, get: () => viewportWidth });
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();

    fixture.componentInstance.setZoom('Fit 24h');
    fixture.detectChanges();
    expect(fixture.componentInstance.canvasWidth).toBe(viewportWidth);
    expect(fixture.componentInstance.maximumScroll).toBe(0);
    const labels = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="ruler-hour"]') as NodeListOf<HTMLElement>);
    expect(Number.parseFloat(labels[24].style.left)).toBeCloseTo(viewportWidth, 6);

    fixture.componentInstance.setZoom('Slider');
    fixture.detectChanges();
    expect(fixture.componentInstance.canvasWidth).toBe(viewportWidth * 3);
    expect(fixture.componentInstance.maximumScroll).toBe(viewportWidth * 2);
    const scrubber = fixture.nativeElement.querySelector('[name="timelineScrubber"]') as HTMLInputElement;
    expect(Number(scrubber.max)).toBe(viewportWidth * 2);
    scrubber.value = String(viewportWidth * 3);
    scrubber.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.scrollOffset).toBe(viewportWidth * 2);
    expect(fixture.componentInstance.hourOffset(24) - fixture.componentInstance.scrollOffset).toBeCloseTo(viewportWidth, 6);
  });

  it('re-measures the timeline viewport after resizing instead of retaining its initial geometry', () => {
    renderApp();
    const viewport = fixture.nativeElement.querySelector('.timeline-viewport') as HTMLElement;
    let viewportWidth = 520;
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, get: () => viewportWidth });

    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    fixture.componentInstance.setZoom('Fit 24h');
    expect(fixture.componentInstance.canvasWidth).toBe(520);

    viewportWidth = 1320;
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(fixture.componentInstance.canvasWidth).toBe(1320);
    fixture.componentInstance.setZoom('Slider');
    expect(fixture.componentInstance.canvasWidth).toBe(3960);
    expect(fixture.componentInstance.maximumScroll).toBe(2640);
  });

  it('reloads all-active occupancy when another date-strip day is selected', () => {
    renderApp();
    const dateButton = Array.from(fixture.nativeElement.querySelectorAll('.date-button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.trim() === '2026-12-18');
    expect(dateButton).toBeDefined();
    dateButton!.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedDateUtc).toBe('2026-12-18');
    flushOccupancyRefresh();
  });

  it.each([
    { accessibleName: 'Next seven days', expectedDate: '2026-12-24' },
    { accessibleName: 'Previous seven days', expectedDate: '2026-12-10' },
  ])('reloads all-active occupancy after the $accessibleName week shift', ({ accessibleName, expectedDate }) => {
    renderApp();
    const shift = fixture.nativeElement.querySelector(`button[aria-label="${accessibleName}"]`) as HTMLButtonElement;
    shift.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedDateUtc).toBe(expectedDate);
    flushOccupancyRefresh();
  });

  it('reloads all-active occupancy after native UTC date selection', () => {
    renderApp();
    const dateInput = fixture.nativeElement.querySelector('input[name="selectedDate"]') as HTMLInputElement;
    dateInput.value = '2027-01-05';
    dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedDateUtc).toBe('2027-01-05');
    flushOccupancyRefresh();
  });

  it('switches owned details and anonymous Occupied blocks without identity, cancel actions, or coverage loss', () => {
    const booking = createTestBooking({
      bookedByUserId: 'user-2', bookedByUserName: 'Private Grace',
      startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z',
      slots: [createTestSlot({ startUtc: '2026-12-17T13:00:00Z', endUtc: '2026-12-17T14:00:00Z' })],
    });
    renderApp(rooms, [booking]);

    let block = fixture.nativeElement.querySelector('[data-testid="occupancy-block"]') as HTMLElement;
    expect(block.textContent?.trim()).toBe('Occupied');
    expect(block.outerHTML).not.toMatch(/Private Grace|user-2|bookedByUser/i);
    expect(block.querySelector('button')).toBeNull();
    const originalPosition = block.getAttribute('style');

    selectUser('user-2');
    block = fixture.nativeElement.querySelector('[data-testid="occupancy-block"]') as HTMLElement;
    expect(block.textContent).toContain('13:00');
    expect(block.textContent).toContain('14:00');
    expect(block.getAttribute('style')).toBe(originalPosition);
    expect(block.querySelector('button')).not.toBeNull();

    selectUser('user-1');
    block = fixture.nativeElement.querySelector('[data-testid="occupancy-block"]') as HTMLElement;
    expect(block.textContent?.trim()).toBe('Occupied');
    expect(block.outerHTML).not.toMatch(/Private Grace|user-2|bookedByUser/i);
  });

  it.each(['network', 'server'] as const)('shows a friendly accessible %s failure banner and retries the failed load', (failure) => {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    const roomsRequest = http.expectOne('http://localhost:5050/v1/rooms?page=1&pageSize=50');
    if (failure === 'network') {
      roomsRequest.error(new ProgressEvent('error'));
    } else {
      roomsRequest.flush({ title: 'Server unavailable', detail: 'Please retry shortly.' }, {
        status: 503, statusText: 'Unavailable',
      });
    }
    http.expectOne((request) => request.url === 'http://localhost:5050/v1/bookings' && request.method === 'GET').flush([]);
    flushScopedBookings();
    fixture.detectChanges();

    const banner = fixture.nativeElement.querySelector('[data-testid="load-error"][role="alert"]') as HTMLElement;
    expect(banner.textContent).toMatch(/Network connection unavailable|Server unavailable/);
    const retry = Array.from(banner.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Retry/i.test(button.textContent ?? ''));
    expect(retry).toBeDefined();
    retry!.click();
    http.expectOne('http://localhost:5050/v1/rooms?page=1&pageSize=50').flush({
      items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1,
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('[data-testid="room-row"]')).toHaveLength(2);
  });

  it.each([
    { operation: 'users', status: 400, title: 'Users API rejected the request', detail: 'Exact users API detail.' },
    { operation: 'rooms', status: 404, title: 'Rooms API missing', detail: 'Exact rooms API detail.' },
    { operation: 'occupancy', status: 500, title: 'Occupancy API failed', detail: 'Exact occupancy API detail.' },
  ])('renders exact $operation ProblemDetails title/detail for an initial $status failure', ({ operation, status, title, detail }) => {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const usersRequest = http.expectOne('http://localhost:5050/v1/users');
    const roomsRequest = http.expectOne('http://localhost:5050/v1/rooms?page=1&pageSize=50');
    const occupancyRequest = http.expectOne((request) =>
      request.url === 'http://localhost:5050/v1/bookings' && request.method === 'GET');
    const problem = { title, detail, instance: '/v1/bookings' };
    const failure = { status, statusText: 'API failure' };

    if (operation === 'users') {
      roomsRequest.flush({ items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1 });
      occupancyRequest.flush([]);
      usersRequest.flush(problem, failure);
    } else {
      usersRequest.flush(users);
      flushScopedBookings();
      if (operation === 'rooms') {
        occupancyRequest.flush([]);
        roomsRequest.flush(problem, failure);
      } else {
        roomsRequest.flush({ items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1 });
        occupancyRequest.flush(problem, failure);
      }
    }
    fixture.detectChanges();

    const banner = fixture.nativeElement.querySelector('[data-testid="load-error"][role="alert"]') as HTMLElement;
    expect(banner.querySelector('strong')?.textContent).toBe(title);
    expect(banner.querySelector('span')?.textContent).toBe(detail);
  });

  it('renders exact active-user-scoped ProblemDetails propagated through BookingsStateService', () => {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    http.expectOne('http://localhost:5050/v1/users').flush(users);
    http.expectOne('http://localhost:5050/v1/rooms?page=1&pageSize=50').flush({
      items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1,
    });
    http.expectOne((request) => request.url === 'http://localhost:5050/v1/bookings' && request.method === 'GET').flush([]);
    http.expectOne('http://localhost:5050/v1/users/user-1/bookings').flush({
      title: 'Scoped bookings unavailable',
      detail: 'Exact scoped bookings API detail.',
      instance: '/v1/users/user-1/bookings',
    }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    const banner = fixture.nativeElement.querySelector('[data-testid="load-error"][role="alert"]') as HTMLElement;
    expect(banner.querySelector('strong')?.textContent).toBe('Scoped bookings unavailable');
    expect(banner.querySelector('span')?.textContent).toBe('Exact scoped bookings API detail.');
  });

  it('refreshes both all-active occupancy and the current user bookings after drawer creation', () => {
    renderApp();
    const drawer = fixture.debugElement.query(By.directive(BookingDrawerComponent)).componentInstance as BookingDrawerComponent;
    drawer.bookingCreated.emit(createTestBooking());

    const occupancy = http.expectOne((request) => request.url === 'http://localhost:5050/v1/bookings' && request.method === 'GET');
    expect(occupancy.request.params.keys()).toEqual([]);
    occupancy.flush([]);
    const scoped = http.expectOne('http://localhost:5050/v1/users/user-1/bookings');
    scoped.flush([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')).toBeNull();
  });

  it('uses the same two-view refresh after Bookings cancellation completes', () => {
    renderApp();
    const bookingsTab = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="primary-view"]') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.trim() === 'Bookings')!;
    bookingsTab.click();
    flushScopedBookings();
    fixture.detectChanges();
    const view = fixture.debugElement.query(By.directive(BookingsViewComponent)).componentInstance as BookingsViewComponent;
    view.refreshRequested.emit();

    http.expectOne((request) => request.url === 'http://localhost:5050/v1/bookings' && request.method === 'GET').flush([]);
    http.expectOne('http://localhost:5050/v1/users/user-1/bookings').flush([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')).toBeNull();
  });
});
