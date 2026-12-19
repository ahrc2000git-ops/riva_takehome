// Riva Stays shell/finder integration tests for blank state, API users, UTC controls, suite cards, jump, refresh, and load retry.
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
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
import { StayClockService } from '../app/finder/stay-clock.service';
import { MyStaysComponent } from '../app/my-stays/my-stays.component';
import { ReserveDialogComponent } from '../app/reserve/reserve-dialog.component';

const NOW = '2026-12-17T10:07:44Z';
const USERS_URL = 'http://localhost:5050/v1/users';
const ROOMS_URL = 'http://localhost:5050/v1/rooms?page=1&pageSize=50';
const OCCUPANCY_URL = 'http://localhost:5050/v1/bookings';

/** Sets a native finder control through its normal events. Inputs: fixture, control name, value. Output: detected finder state. */
function setControl(fixture: ComponentFixture<AppComponent>, name: string, value: string): void {
  const control = fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement | null;
  expect(control, `Missing finder control ${name}`).not.toBeNull();
  control!.value = value;
  control!.dispatchEvent(new Event('input', { bubbles: true }));
  control!.dispatchEvent(new Event('change', { bubbles: true }));
  fixture.detectChanges();
}

/** Sets all four finder controls to a complete range. Inputs: fixture, UTC dates/times. Output: detected availability cards. */
function setRange(
  fixture: ComponentFixture<AppComponent>,
  startDate = '2026-12-18', startTime = '10:00', endDate = '2026-12-18', endTime = '14:00',
): void {
  setControl(fixture, 'checkInDate', startDate);
  setControl(fixture, 'checkInTime', startTime);
  setControl(fixture, 'checkOutDate', endDate);
  setControl(fixture, 'checkOutTime', endTime);
}

/** Creates an active booking occupying only the supplied child slot. Inputs: room, bounds, and optional private identity. Output: booking DTO. */
function busy(roomId: string, startUtc: string, endUtc: string, privateName = 'Private Booker'): BookingResponse {
  return createTestBooking({
    roomId, bookedByUserId: 'private-user-id', bookedByUserName: privateName,
    startUtc, endUtc,
    slots: [createTestSlot({ startUtc, endUtc, dateUtc: startUtc.slice(0, 10) })],
  });
}

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let http: HttpTestingController;
  let users: UserResponse[];
  let rooms: RoomResponse[];

  /** Completes every currently pending active-user booking request. Inputs: response to repeat. Output: no outstanding scoped requests. */
  function flushScoped(bookings: BookingResponse[] = []): void {
    const requests = http.match((candidate) =>
      /^http:\/\/localhost:5050\/v1\/users\/[^/]+\/bookings$/.test(candidate.url));
    requests.forEach((request) => request.flush(bookings));
  }

  /** Expects one unfiltered occupancy GET. Inputs: bookings to flush. Output: completed finder occupancy request. */
  function flushOccupancy(bookings: BookingResponse[] = []): void {
    const request = http.expectOne((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'GET');
    expect(request.request.params.keys()).toEqual([]);
    request.flush(bookings);
  }

  /** Creates the app and completes its four initial API load categories. Inputs: rooms, occupancy, and scoped bookings. Output: detected shell. */
  function renderApp(
    roomResponse: RoomResponse[] = rooms,
    occupancy: BookingResponse[] = [],
    scoped: BookingResponse[] = [],
  ): void {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    http.expectOne(USERS_URL).flush(users);
    http.expectOne(ROOMS_URL).flush({
      items: roomResponse, page: 1, pageSize: 50, totalCount: roomResponse.length, totalPages: 1,
    });
    flushOccupancy(occupancy);
    flushScoped(scoped);
    fixture.detectChanges();
  }

  /** Changes the shared active user and completes its scoped replacement. Inputs: user ID and response. Output: detected new scope. */
  function selectUser(userId: string, bookings: BookingResponse[] = []): void {
    const select = fixture.nativeElement.querySelector('select[name="activeUser"]') as HTMLSelectElement;
    select.value = userId;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushScoped(bookings);
    fixture.detectChanges();
  }

  /** Finds a primary-view button by exact label. Inputs: label. Output: native button. */
  function primaryView(label: string): HTMLButtonElement {
    const button = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="primary-view"]') as NodeListOf<HTMLButtonElement>)
      .find((candidate) => candidate.textContent?.trim() === label);
    expect(button).toBeDefined();
    return button!;
  }

  beforeEach(() => {
    configureHttpTesting();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [{
        provide: StayClockService,
        useValue: { nowUtc: () => new Date(NOW), clockUtc$: of(new Date(NOW)) },
      }],
    });
    http = TestBed.inject(HttpTestingController);
    users = createTestUsers();
    rooms = createTestRooms();
  });

  afterEach(() => {
    fixture?.destroy();
    http.verify();
  });

  it('renders the locked brand, API users, live accessible UTC clock, and exactly two selected-state views', () => {
    renderApp();
    expect(fixture.nativeElement.textContent).toContain('Riva Stays — Boutique Suites');
    const select = fixture.nativeElement.querySelector('select[name="activeUser"]') as HTMLSelectElement;
    expect(select.getAttribute('aria-label') ?? fixture.nativeElement.querySelector('label[for="activeUser"]')?.textContent).toMatch(/Active User/);
    expect(Array.from(select.options).map((option) => option.textContent?.trim())).toEqual(['Ada', 'Grace', 'Linus']);
    expect(select.value).toBe('user-1');
    const clock = fixture.nativeElement.querySelector('[data-testid="utc-clock"]') as HTMLElement;
    expect(clock.getAttribute('aria-label')).toMatch(/Current UTC time/i);
    expect(clock.textContent).toContain('UTC');
    const views = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="primary-view"]') as NodeListOf<HTMLButtonElement>);
    expect(views.map((view) => view.textContent?.trim())).toEqual(['Find a Stay', 'My Stays']);
    expect(views[0].getAttribute('aria-pressed')).toBe('true');
    expect(views[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('starts with four blank controls and only the exact clean prompt, never invented dates/cards/count/jump', () => {
    renderApp();
    const names = ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'];
    expect(names.map((name) =>
      (fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement).value)).toEqual(['', '', '', '']);
    expect(fixture.nativeElement.querySelector('[data-testid="finder-prompt"]')?.textContent?.trim()).toBe(
      'Select Check-in and Check-out dates (UTC) to view available suites',
    );
    expect(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Jump to Next Available Window');
  });

  it('changes active user and My Stays immediately without reloading or changing suite occupancy', () => {
    const adasStay = createTestBooking({
      bookingId: 'ada-stay', roomId: 'room-1', roomName: 'North', bookedByUserId: 'user-1', bookedByUserName: 'Ada',
      startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z',
      slots: [createTestSlot({ startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z' })],
    });
    renderApp(rooms, [], [adasStay]);
    setRange(fixture);
    const before = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]') as NodeListOf<HTMLElement>)
      .map((card) => card.outerHTML);
    const gracesStay = createTestBooking({
      roomId: 'room-2', roomName: 'South', bookedByUserId: 'user-2', bookedByUserName: 'Grace',
      startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z',
      slots: [createTestSlot({ startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z' })],
    });
    selectUser('user-2', [gracesStay]);
    http.expectNone((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'GET');
    const after = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]') as NodeListOf<HTMLElement>)
      .map((card) => card.outerHTML);
    expect(after).toEqual(before);

    primaryView('My Stays').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('South');
    expect(fixture.nativeElement.textContent).not.toContain('North');
  });

  it('sets the current UTC date minimum and disables today times <= now while future choices stay enabled', () => {
    renderApp();
    const checkInDate = fixture.nativeElement.querySelector('[name="checkInDate"]') as HTMLInputElement;
    const checkOutDate = fixture.nativeElement.querySelector('[name="checkOutDate"]') as HTMLInputElement;
    expect(checkInDate.min).toBe('2026-12-17');
    expect(checkOutDate.min).toBe('2026-12-17');
    setControl(fixture, 'checkInDate', '2026-12-17');
    let options = Array.from((fixture.nativeElement.querySelector('[name="checkInTime"]') as HTMLSelectElement).options);
    expect(options.find((option) => option.value === '10:00')?.disabled).toBe(true);
    expect(options.find((option) => option.value === '10:15')?.disabled).toBe(false);
    setControl(fixture, 'checkInDate', '2026-12-18');
    options = Array.from((fixture.nativeElement.querySelector('[name="checkInTime"]') as HTMLSelectElement).options);
    expect(options.filter((option) => option.value !== '').every((option) => !option.disabled)).toBe(true);
    expect(options.filter((option) => option.value !== '')).toHaveLength(96);
  });

  it('keeps incomplete or programmatically past/ineligible values quiet with no availability or validation banner', () => {
    renderApp();
    setControl(fixture, 'checkInDate', '2026-12-16');
    setControl(fixture, 'checkInTime', '10:00');
    setControl(fixture, 'checkOutDate', '2026-12-18');
    expect(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    setControl(fixture, 'checkOutTime', '11:00');
    expect(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });

  it('fills all four controls and immediately renders results for each dynamic preset without replacing custom selectors', () => {
    renderApp();
    const expectations = [
      { label: 'Tonight', values: ['2026-12-17', '15:00', '2026-12-18', '11:00'] },
      { label: 'Weekend · 2 Nights', values: ['2026-12-18', '15:00', '2026-12-20', '11:00'] },
      { label: 'Day-Use · 4h', values: ['2026-12-17', '10:15', '2026-12-17', '14:15'] },
    ];
    for (const expectation of expectations) {
      const preset = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
        .find((button) => button.textContent?.trim() === expectation.label);
      expect(preset).toBeDefined();
      preset!.click();
      fixture.detectChanges();
      expect(['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'].map((name) =>
        (fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement).value)).toEqual(expectation.values);
      expect(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]')).toHaveLength(2);
      expect(fixture.nativeElement.querySelector('[name="checkInTime"]')).not.toBeNull();
    }
    http.expectNone((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'GET');
  });

  it('renders exact API room card titles/badges and every partial open window with singular omitted count and no identity', () => {
    const occupancy = [
      busy('room-1', '2026-12-18T11:00:00Z', '2026-12-18T12:00:00Z', 'Secret Ada'),
      busy('room-2', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z', 'Secret Grace'),
    ];
    renderApp(rooms, occupancy);
    setRange(fixture);
    const cards = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]') as NodeListOf<HTMLElement>);
    expect(cards.map((card) => card.dataset['roomId'])).toEqual(['room-1']);
    expect(cards[0].querySelector('h2, h3')?.textContent?.trim()).toBe('The North Suite');
    expect(cards[0].textContent).toContain('room: North');
    expect(cards[0].textContent).toContain('Book Stay');
    const windows = Array.from(cards[0].querySelectorAll('[data-testid="open-window"]') as NodeListOf<HTMLElement>);
    expect(windows.map((window) => window.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '2026-12-18T10:00:00Z → 2026-12-18T11:00:00Z',
      '2026-12-18T12:00:00Z → 2026-12-18T14:00:00Z',
    ]);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')?.textContent?.trim()).toBe(
      '1 room fully booked for these dates',
    );
    expect(fixture.nativeElement.outerHTML).not.toMatch(/Secret Ada|Secret Grace|private-user-id|bookedByUser/i);
  });

  it('omits a fully booked room without a placeholder and uses readable plural omitted wording', () => {
    renderApp(rooms, [
      busy('room-1', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z'),
      busy('room-2', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z'),
    ]);
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '11:00');
    // Shortening the range endpoint-touching the existing 10:00 slots leaves both rooms unavailable only when occupied exactly.
    fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]');
    expect(cards).toHaveLength(0);
    expect(fixture.nativeElement.textContent).toContain('2 rooms fully booked for these dates');
  });

  it('keeps a room accent stable across active-user and availability rerenders', () => {
    renderApp();
    setRange(fixture);
    const north = () => fixture.nativeElement.querySelector('[data-testid="suite-card"][data-room-id="room-1"]') as HTMLElement;
    const accent = north().getAttribute('data-accent') ?? north().getAttribute('style');
    selectUser('user-2');
    expect(north().getAttribute('data-accent') ?? north().getAttribute('style')).toBe(accent);
    setControl(fixture, 'checkOutTime', '13:00');
    expect(north().getAttribute('data-accent') ?? north().getAttribute('style')).toBe(accent);
  });

  it('does not call zero API rooms fully booked or offer a meaningless jump', () => {
    renderApp([]);
    setRange(fixture);
    expect(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]')).toHaveLength(0);
    expect(fixture.nativeElement.textContent).not.toMatch(/rooms? fully booked/i);
    expect(fixture.nativeElement.textContent).not.toContain('Jump to Next Available Window');
  });

  it('jumps to the globally earliest same-duration window and immediately rerenders the winning fully open card', () => {
    renderApp(rooms, [
      busy('room-1', '2026-12-18T10:00:00Z', '2026-12-18T13:00:00Z'),
      busy('room-2', '2026-12-18T10:00:00Z', '2026-12-18T12:00:00Z'),
    ]);
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '12:00');
    const jump = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.trim() === 'Jump to Next Available Window');
    expect(jump).toBeDefined();
    jump!.click();
    fixture.detectChanges();
    expect(['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'].map((name) =>
      (fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement).value)).toEqual([
      '2026-12-18', '12:00', '2026-12-18', '14:00',
    ]);
    const winner = fixture.nativeElement.querySelector('[data-testid="suite-card"][data-room-id="room-2"]') as HTMLElement;
    expect(winner).not.toBeNull();
    expect(winner.querySelector('[data-testid="open-window"]')?.textContent).toContain('2026-12-18T12:00:00Z');
    expect(winner.querySelector('[data-testid="open-window"]')?.textContent).toContain('2026-12-18T14:00:00Z');
    http.expectNone((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'GET');
  });

  it('refreshes unfiltered occupancy and hidden My Stays after creation while retaining finder values', () => {
    renderApp();
    setRange(fixture);
    const bookStay = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"] button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.trim() === 'Book Stay');
    bookStay!.click();
    fixture.detectChanges();
    const reserve = fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance as ReserveDialogComponent;
    reserve.bookingCreated.emit(createTestBooking());
    flushOccupancy([]);
    flushScoped([]);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('[name="checkInTime"]') as HTMLSelectElement).value).toBe('10:00');
    expect((fixture.nativeElement.querySelector('[name="checkOutTime"]') as HTMLSelectElement).value).toBe('14:00');
  });

  it('uses the same two-view refresh after shared cancellation completion', () => {
    renderApp();
    primaryView('My Stays').click();
    fixture.detectChanges();
    flushScoped([]);
    const stays = fixture.debugElement.query(By.directive(MyStaysComponent)).componentInstance as MyStaysComponent;
    stays.refreshRequested.emit();
    flushOccupancy([]);
    flushScoped([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')).toBeNull();
  });

  it.each([
    { operation: 'users', url: USERS_URL },
    { operation: 'rooms', url: ROOMS_URL },
    { operation: 'occupancy', url: OCCUPANCY_URL },
    { operation: 'My Stays', url: `${USERS_URL}/user-1/bookings` },
  ])('shows exact $operation API title/detail and retries the actual failed operation', ({ operation, url }) => {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const title = `Exact ${operation} title`;
    const detail = `Exact ${operation} detail.`;
    if (operation === 'My Stays') {
      http.expectOne(USERS_URL).flush(users);
      http.expectOne(ROOMS_URL).flush({
        items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1,
      });
      flushOccupancy([]);
      http.expectOne(url).flush({ title, detail }, { status: 503, statusText: 'Unavailable' });
    } else {
      const pending = http.match((request) => request.method === 'GET');
      for (const request of pending) {
        if (request.request.urlWithParams === url || (operation === 'occupancy' && request.request.url === OCCUPANCY_URL)) {
          request.flush({ title, detail }, { status: 503, statusText: 'Unavailable' });
        } else if (request.request.url === USERS_URL && request.request.method === 'GET') {
          request.flush(users);
          flushScoped([]);
        } else if (request.request.urlWithParams === ROOMS_URL) {
          request.flush({ items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1 });
        } else {
          request.flush([]);
        }
      }
    }
    fixture.detectChanges();
    const banner = fixture.nativeElement.querySelector('[data-testid="load-error"][role="alert"]') as HTMLElement;
    expect(banner.querySelector('strong')?.textContent).toBe(title);
    expect(banner.querySelector('span, p')?.textContent).toBe(detail);
    const retry = Array.from(banner.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Retry/i.test(button.textContent ?? ''));
    retry!.click();

    if (operation === 'users') {
      http.expectOne(USERS_URL).flush(users);
      flushScoped([]);
    } else if (operation === 'rooms') {
      http.expectOne(ROOMS_URL).flush({ items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1 });
    } else if (operation === 'occupancy') {
      flushOccupancy([]);
    } else {
      http.expectOne(`${USERS_URL}/user-1/bookings`).flush([]);
    }
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')).toBeNull();
  });

  it('shows a friendly offline rooms banner and clears it after a successful real retry', () => {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    http.expectOne(USERS_URL).flush(users);
    flushScoped([]);
    http.expectOne(ROOMS_URL).error(new ProgressEvent('error'));
    flushOccupancy([]);
    fixture.detectChanges();
    const banner = fixture.nativeElement.querySelector('[data-testid="load-error"][role="alert"]') as HTMLElement;
    expect(banner.textContent).toContain('Network connection unavailable');
    const retry = Array.from(banner.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => /Retry/i.test(button.textContent ?? ''));
    retry!.click();
    http.expectOne(ROOMS_URL).flush({ items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')).toBeNull();
  });
});
