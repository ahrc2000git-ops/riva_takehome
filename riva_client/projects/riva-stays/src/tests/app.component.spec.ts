// Riva Stays shell/finder integration tests for implicit Today cards, explicit ranges, Reserve, jump, refresh, and retry.
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { defer, of } from 'rxjs';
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
import { StayAvailability } from '../app/finder/stay-availability';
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

/** Reads all four outer finder controls. Inputs: rendered fixture. Output: check-in date/time then check-out date/time values. */
function finderValues(fixture: ComponentFixture<AppComponent>): string[] {
  return ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'].map((name) =>
    (fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement).value);
}

/** Reads the four editable values from the open native Reserve dialog. Inputs: composed app fixture. Output: modal check-in date/time and check-out date/time. */
function reserveValues(fixture: ComponentFixture<AppComponent>): string[] {
  const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement | null;
  expect(dialog, 'Expected the native Reserve dialog').not.toBeNull();
  return ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'].map((name) =>
    (dialog!.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement).value);
}

/** Edits one modal-local control without touching the outer finder. Inputs: composed fixture, control name, and value. Output: detected Reserve edit. */
function setReserveControl(fixture: ComponentFixture<AppComponent>, name: string, value: string): void {
  const control = fixture.nativeElement.querySelector(`dialog [name="${name}"]`) as HTMLInputElement | HTMLSelectElement | null;
  expect(control, `Missing Reserve control ${name}`).not.toBeNull();
  control!.value = value;
  control!.dispatchEvent(new Event('input', { bubbles: true }));
  control!.dispatchEvent(new Event('change', { bubbles: true }));
  fixture.detectChanges();
}

/** Opens Reserve from one currently rendered room card. Inputs: composed fixture and API room ID. Output: detected open dialog without a POST. */
function openReserveFor(fixture: ComponentFixture<AppComponent>, roomId = 'room-1'): void {
  const card = fixture.nativeElement.querySelector(`[data-testid="suite-card"][data-room-id="${roomId}"]`) as HTMLElement | null;
  expect(card, `Expected a rendered card for ${roomId}`).not.toBeNull();
  const book = Array.from(card!.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
    .find((button) => button.textContent?.trim() === 'Book Stay');
  book!.click();
  fixture.detectChanges();
}

/** Lists rendered cards in DOM/API order. Inputs: rendered fixture. Output: stable API room identifiers. */
function visibleRoomIds(fixture: ComponentFixture<AppComponent>): string[] {
  return Array.from(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]') as NodeListOf<HTMLElement>)
    .map((card) => card.dataset['roomId'] ?? '');
}

/** Finds one exact-label action in the rendered app. Inputs: fixture and accessible button text. Output: native button. */
function buttonWithLabel(fixture: ComponentFixture<AppComponent>, label: string): HTMLButtonElement {
  const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
    .find((candidate) => candidate.textContent?.trim() === label);
  expect(button, `Missing button ${label}`).toBeDefined();
  return button!;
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
  let currentNow: string;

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

  /** Starts the app once and awaits Angular stabilization after asynchronous startup responses, with no final manual detection. Inputs: API fixtures. Output: stabilized zoneless DOM. */
  async function renderAppWithoutFinalDetection(
    roomResponse: RoomResponse[] = rooms,
    occupancy: BookingResponse[] = [],
    scoped: BookingResponse[] = [],
  ): Promise<void> {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    http.expectOne(USERS_URL).flush(users);
    await fixture.whenStable();
    http.expectOne(ROOMS_URL).flush({
      items: roomResponse, page: 1, pageSize: 50, totalCount: roomResponse.length, totalPages: 1,
    });
    flushOccupancy(occupancy);
    flushScoped(scoped);
    await fixture.whenStable();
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
    currentNow = NOW;
    configureHttpTesting();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [{
        provide: StayClockService,
        useValue: {
          nowUtc: () => new Date(currentNow),
          clockUtc$: defer(() => of(new Date(currentNow))),
        },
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

  it('keeps all four controls blank while immediately rendering every API room with its exact remaining-Today window', () => {
    renderApp();
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(fixture.nativeElement.querySelector('[data-testid="finder-prompt"]')).toBeNull();
    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-2']);
    const cards = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="suite-card"]') as NodeListOf<HTMLElement>);
    expect(cards.map((card) => card.querySelector('h3')?.textContent?.trim())).toEqual([
      'The North Suite', 'The South Suite',
    ]);
    expect(cards.map((card) => card.querySelector('.room-badge')?.textContent?.trim())).toEqual([
      'room: North', 'room: South',
    ]);
    for (const card of cards) {
      const windows = Array.from(card.querySelectorAll('[data-testid="open-window"]') as NodeListOf<HTMLElement>);
      expect(windows.map((window) => window.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
        '2026-12-17T10:15:00Z → 2026-12-18T00:00:00Z',
      ]);
      expect(Array.from(card.querySelectorAll('button')).some((button) => button.textContent?.trim() === 'Book Stay')).toBe(true);
    }
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Jump to Next Available Window');
  });

  it('recalculates suite availability only when the range, rooms, or occupancy change', () => {
    renderApp();
    const openWindows = vi.spyOn(StayAvailability, 'openWindows');
    try {
      // Repeated change detection (as on every clock tick) and repeated getter reads reuse the cached cards.
      fixture.detectChanges();
      fixture.detectChanges();
      const component = fixture.componentInstance;
      expect(component.availableSuites).toBe(component.availableSuites);
      void component.unavailableCount;
      void component.showNoAvailability;
      expect(openWindows).not.toHaveBeenCalled();

      // A new explicit range recalculates once per room.
      setRange(fixture);
      expect(openWindows).toHaveBeenCalledTimes(rooms.length);
      openWindows.mockClear();

      // Reloaded occupancy (a new array) recalculates once per room and removes the now-booked room.
      component.refreshAll();
      http.expectOne(ROOMS_URL).flush({
        items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1,
      });
      openWindows.mockClear();
      flushOccupancy([busy('room-1', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z')]);
      flushScoped();
      fixture.detectChanges();
      expect(openWindows).toHaveBeenCalledTimes(rooms.length);
      expect(visibleRoomIds(fixture)).toEqual(['room-2']);
    } finally {
      openWindows.mockRestore();
    }
  });

  it('renders initial blank-finder cards and native placeholders after asynchronous startup without a final detection hack', async () => {
    await renderAppWithoutFinalDetection();

    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-2']);
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    for (const name of ['checkInTime', 'checkOutTime']) {
      const select = fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLSelectElement;
      expect(select.value).toBe('');
      expect(select.options[0].textContent).toBe('Select time');
      expect(select.options[0].selected).toBe(true);
      expect(select.selectedOptions[0]).toBe(select.options[0]);
    }
  });

  it('updates the visible scoped-stay DOM after an asynchronous user-scope response without another click', async () => {
    const adasStay = createTestBooking({ bookingId: 'ada-visible', roomName: 'North', bookedByUserId: 'user-1' });
    renderApp(rooms, [], [adasStay]);
    primaryView('My Stays').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('North');

    const select = fixture.nativeElement.querySelector('select[name="activeUser"]') as HTMLSelectElement;
    select.value = 'user-2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    flushScoped([createTestBooking({ bookingId: 'grace-visible', roomName: 'South', bookedByUserId: 'user-2' })]);
    await fixture.whenStable();

    const ids = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"]') as NodeListOf<HTMLElement>)
      .map((card) => card.dataset['bookingId']);
    expect(ids).toEqual(['grace-visible']);
    expect(fixture.nativeElement.textContent).toContain('South');
  });

  it('renders every partial remaining-Today window and omits an unavailable room with a singular subtle count', () => {
    renderApp(rooms, [
      busy('room-1', '2026-12-17T11:00:00Z', '2026-12-17T12:00:00Z', 'Secret Ada'),
      busy('room-2', '2026-12-17T10:15:00Z', '2026-12-18T00:00:00Z', 'Secret Grace'),
    ]);
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(visibleRoomIds(fixture)).toEqual(['room-1']);
    const north = fixture.nativeElement.querySelector('[data-room-id="room-1"]') as HTMLElement;
    const windows = Array.from(north.querySelectorAll('[data-testid="open-window"]') as NodeListOf<HTMLElement>);
    expect(windows.map((window) => window.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '2026-12-17T10:15:00Z → 2026-12-17T11:00:00Z',
      '2026-12-17T12:00:00Z → 2026-12-18T00:00:00Z',
    ]);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')?.textContent?.trim()).toBe(
      '1 room fully booked for these dates',
    );
    expect(fixture.nativeElement.outerHTML).not.toMatch(/Secret Ada|Secret Grace|private-user-id|bookedByUser/i);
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

  it('keeps finder native values, selected options, and blank placeholders aligned through edits, presets, and reset', () => {
    renderApp();
    setRange(fixture, '2026-12-18', '10:15', '2026-12-18', '14:30');
    for (const [name, expected] of [['checkInTime', '10:15'], ['checkOutTime', '14:30']] as const) {
      const select = fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLSelectElement;
      expect(select.value).toBe(expected);
      expect(select.selectedOptions[0]?.value).toBe(expected);
      expect(Array.from(select.options).filter((option) => option.selected)).toHaveLength(1);
    }

    buttonWithLabel(fixture, 'Day-Use · 4h').click();
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['2026-12-17', '10:15', '2026-12-17', '14:15']);
    expect((fixture.nativeElement.querySelector('[name="checkOutTime"]') as HTMLSelectElement).selectedOptions[0]?.value)
      .toBe('14:15');

    for (const name of ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime']) {
      setControl(fixture, name, '');
    }
    for (const name of ['checkInTime', 'checkOutTime']) {
      const select = fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLSelectElement;
      expect(select.value).toBe('');
      expect(select.options[0].selected).toBe(true);
      expect(select.selectedOptions[0]).toBe(select.options[0]);
    }
  });

  it('keeps partial or ineligible nonblank values quiet and never falls back to implicit Today', () => {
    renderApp();
    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-2']);
    setControl(fixture, 'checkInDate', '2026-12-18');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Jump to Next Available Window');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();

    setControl(fixture, 'checkInDate', '2026-12-16');
    setControl(fixture, 'checkInTime', '10:00');
    setControl(fixture, 'checkOutDate', '2026-12-18');
    expect(visibleRoomIds(fixture)).toEqual([]);
    setControl(fixture, 'checkOutTime', '11:00');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Jump to Next Available Window');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });

  it('replaces implicit Today filtering with a complete eligible custom range whose availability differs', () => {
    renderApp(rooms, [
      busy('room-1', '2026-12-17T10:15:00Z', '2026-12-18T00:00:00Z'),
      busy('room-2', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z'),
    ]);
    expect(visibleRoomIds(fixture)).toEqual(['room-2']);
    setRange(fixture);
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
    expect(visibleRoomIds(fixture)).toEqual(['room-1']);
    const windows = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="open-window"]') as NodeListOf<HTMLElement>);
    expect(windows.map((window) => window.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '2026-12-18T10:00:00Z → 2026-12-18T14:00:00Z',
    ]);

    for (const control of ['checkOutTime', 'checkOutDate', 'checkInTime', 'checkInDate']) {
      setControl(fixture, control, '');
    }
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(visibleRoomIds(fixture)).toEqual(['room-2']);
    expect(fixture.nativeElement.querySelector('[data-room-id="room-2"] [data-testid="open-window"]')?.textContent)
      .toContain('2026-12-17T10:15:00Z → 2026-12-18T00:00:00Z');
    http.expectNone((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'GET');
  });

  it.each([
    {
      label: 'Tonight',
      values: ['2026-12-17', '10:15', '2026-12-18', '12:00'],
      range: { startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-18T12:00:00Z' },
      defaultBusy: { startUtc: '2026-12-17T09:45:00Z', endUtc: '2026-12-17T10:15:00Z' },
      defaultRooms: ['room-1'],
    },
    {
      label: 'Weekend · 2 Nights',
      values: ['2026-12-18', '15:00', '2026-12-20', '11:00'],
      range: { startUtc: '2026-12-18T15:00:00Z', endUtc: '2026-12-20T11:00:00Z' },
      defaultBusy: { startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-18T00:00:00Z' },
      defaultRooms: ['room-2'],
    },
    {
      label: 'Day-Use · 4h',
      values: ['2026-12-17', '10:15', '2026-12-17', '14:15'],
      range: { startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-17T14:15:00Z' },
      defaultBusy: { startUtc: '2026-12-17T14:15:00Z', endUtc: '2026-12-18T00:00:00Z' },
      defaultRooms: ['room-1', 'room-2'],
    },
  ])('immediately replaces differing implicit Today results with the $label preset', ({ label, values, range, defaultBusy, defaultRooms }) => {
    renderApp(rooms, [
      busy('room-1', defaultBusy.startUtc, defaultBusy.endUtc),
      busy('room-2', range.startUtc, range.endUtc),
    ]);
    expect(visibleRoomIds(fixture)).toEqual(defaultRooms);
    buttonWithLabel(fixture, label).click();
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(values);
    expect(visibleRoomIds(fixture)).toEqual(['room-1']);
    const windows = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="open-window"]') as NodeListOf<HTMLElement>);
    expect(windows.map((window) => window.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      `${range.startUtc} → ${range.endUtc}`,
    ]);
    expect(fixture.nativeElement.querySelector('[name="checkInTime"]')).not.toBeNull();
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

  it('shows all-booked remaining-Today recovery and jumps by the exact implicit duration without another occupancy request', () => {
    renderApp(rooms, rooms.map((room) =>
      busy(room.roomId, '2026-12-17T10:15:00Z', '2026-12-18T00:00:00Z')));
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')?.textContent?.trim()).toBe(
      '2 rooms fully booked for these dates',
    );
    const jump = buttonWithLabel(fixture, 'Jump to Next Available Window');
    expect(jump.disabled).toBe(false);
    jump.click();
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['2026-12-18', '00:00', '2026-12-18', '13:45']);
    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-2']);
    const firstWindow = fixture.nativeElement.querySelector('[data-room-id="room-1"] [data-testid="open-window"]');
    expect(firstWindow?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '2026-12-18T00:00:00Z → 2026-12-18T13:45:00Z',
    );
    http.expectNone((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'GET');
  });

  it('uses the dedicated late-evening empty state and an enabled exact one-hour next-day fallback jump', () => {
    currentNow = '2026-12-17T23:59:59.999Z';
    renderApp(rooms, [
      busy('room-1', '2026-12-18T00:00:00Z', '2026-12-18T01:15:00Z'),
      busy('room-2', '2026-12-18T00:00:00Z', '2026-12-18T00:15:00Z'),
    ]);
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toMatch(/rooms? fully booked/i);
    expect(fixture.nativeElement.textContent).toMatch(/no bookable time remains today/i);
    const jump = buttonWithLabel(fixture, 'Jump to Next Available Window');
    expect(jump.disabled).toBe(false);
    jump.click();
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['2026-12-18', '00:15', '2026-12-18', '01:15']);
    expect(visibleRoomIds(fixture)).toEqual(['room-2']);
    const winnerWindow = fixture.nativeElement.querySelector('[data-room-id="room-2"] [data-testid="open-window"]');
    expect(winnerWindow?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '2026-12-18T00:15:00Z → 2026-12-18T01:15:00Z',
    );
    http.expectNone((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'GET');
  });

  it.each([
    { state: 'positive-duration', now: NOW },
    { state: 'zero-duration late-evening', now: '2026-12-17T23:45:00Z' },
  ])('does not call zero API rooms fully booked or offer a meaningless jump in the $state blank state', ({ now }) => {
    currentNow = now;
    renderApp([]);
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(fixture.nativeElement.querySelector('[data-testid="unavailable-count"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toMatch(/rooms? fully booked/i);
    expect(fixture.nativeElement.textContent).not.toContain('Jump to Next Available Window');
    expect(fixture.nativeElement.textContent).toContain('No suites were returned by the API.');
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

  it('opens an explicit partially occupied card with every exact outer value, never an earliest-open redirect', () => {
    renderApp(rooms, [busy('room-1', '2026-12-18T11:00:00Z', '2026-12-18T12:00:00Z')]);
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '14:00');
    openReserveFor(fixture);

    expect(reserveValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
    const reserve = fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance as ReserveDialogComponent;
    expect(reserve.openWindows).toEqual([
      { startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T11:00:00Z' },
      { startUtc: '2026-12-18T12:00:00Z', endUtc: '2026-12-18T14:00:00Z' },
    ]);
  });

  it('synchronizes manual and preset explicit selections one-way while quiet edits retain submittable modal values', () => {
    renderApp();
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '14:00');
    openReserveFor(fixture);
    setRange(fixture, '2026-12-18', '16:00', '2026-12-18', '18:00');
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '16:00', '2026-12-18', '18:00']);

    const modalCheckIn = fixture.nativeElement.querySelector('dialog [name="checkInTime"]') as HTMLSelectElement;
    modalCheckIn.value = '16:30';
    modalCheckIn.dispatchEvent(new Event('input', { bubbles: true }));
    modalCheckIn.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['2026-12-18', '16:00', '2026-12-18', '18:00']);

    setControl(fixture, 'checkInTime', '');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect((fixture.nativeElement.querySelector('dialog') as HTMLDialogElement).open).toBe(true);
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '16:30', '2026-12-18', '18:00']);
    setRange(fixture, '2026-12-18', '18:00', '2026-12-18', '16:00');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '16:30', '2026-12-18', '18:00']);

    buttonWithLabel(fixture, 'Tonight').click();
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['2026-12-17', '10:15', '2026-12-18', '12:00']);
    expect(reserveValues(fixture)).toEqual(['2026-12-17', '10:15', '2026-12-18', '12:00']);
  });

  it('synchronizes a fixed open suite back to implicit earliest-open prefill on an all-blank return', () => {
    renderApp(rooms, [busy('room-1', '2026-12-17T11:00:00Z', '2026-12-17T12:00:00Z')]);
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '14:00');
    openReserveFor(fixture);
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);

    for (const name of ['checkOutTime', 'checkOutDate', 'checkInTime', 'checkInDate']) {
      setControl(fixture, name, '');
    }
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(reserveValues(fixture)).toEqual(['2026-12-17', '10:15', '2026-12-17', '11:00']);
    const reserve = fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance as ReserveDialogComponent;
    expect(reserve.room.roomId).toBe('room-1');
    expect((fixture.nativeElement.querySelector('dialog') as HTMLDialogElement).open).toBe(true);
  });

  it('re-prefills the same explicit range after local edits and quiet invalid finder states without reopening', () => {
    renderApp(rooms, [busy('room-1', '2026-12-18T11:00:00Z', '2026-12-18T12:00:00Z')]);
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '14:00');
    openReserveFor(fixture);
    const reserve = fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance as ReserveDialogComponent;
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const reopen = vi.spyOn(reserve, 'open');
    setReserveControl(fixture, 'checkInTime', '10:30');
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '10:30', '2026-12-18', '14:00']);

    fixture.componentInstance.nowUtc = '2026-12-17T10:08:44Z';
    fixture.detectChanges();
    selectUser('user-2');
    buttonWithLabel(fixture, 'Refresh').click();
    http.expectOne(ROOMS_URL).flush({
      items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1,
    });
    flushOccupancy([busy('room-1', '2026-12-18T11:00:00Z', '2026-12-18T12:00:00Z')]);
    flushScoped();
    fixture.detectChanges();
    expect(reserveValues(fixture), 'Clock, user, and occupancy-only changes must preserve modal-local edits')
      .toEqual(['2026-12-18', '10:30', '2026-12-18', '14:00']);

    setControl(fixture, 'checkInTime', '');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '10:30', '2026-12-18', '14:00']);
    setRange(fixture, '2026-12-16', '10:00', '2026-12-16', '14:00');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '10:30', '2026-12-18', '14:00']);

    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '14:00');
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
    expect(reserveValues(fixture), 'Returning to the authoritative explicit range must replace local edits')
      .toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
    expect(dialog.open).toBe(true);
    expect(reserve.room.roomId).toBe('room-1');
    expect(fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance).toBe(reserve);
    expect(reopen).not.toHaveBeenCalled();
  });

  it('re-prefills the same implicit Today selection after local edits and quiet invalid finder states without reopening', () => {
    renderApp(rooms, [busy('room-1', '2026-12-17T11:00:00Z', '2026-12-17T12:00:00Z')]);
    openReserveFor(fixture);
    const reserve = fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance as ReserveDialogComponent;
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const reopen = vi.spyOn(reserve, 'open');
    expect(reserveValues(fixture)).toEqual(['2026-12-17', '10:15', '2026-12-17', '11:00']);
    setReserveControl(fixture, 'checkInTime', '10:30');

    fixture.componentInstance.nowUtc = '2026-12-17T10:08:44Z';
    fixture.detectChanges();
    selectUser('user-2');
    buttonWithLabel(fixture, 'Refresh').click();
    http.expectOne(ROOMS_URL).flush({
      items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1,
    });
    flushOccupancy([busy('room-1', '2026-12-17T11:00:00Z', '2026-12-17T12:00:00Z')]);
    flushScoped();
    fixture.detectChanges();
    expect(reserveValues(fixture), 'Clock, user, and occupancy-only changes must preserve modal-local edits')
      .toEqual(['2026-12-17', '10:30', '2026-12-17', '11:00']);

    setControl(fixture, 'checkInDate', '2026-12-18');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(reserveValues(fixture)).toEqual(['2026-12-17', '10:30', '2026-12-17', '11:00']);
    setRange(fixture, '2026-12-16', '10:00', '2026-12-16', '14:00');
    expect(visibleRoomIds(fixture)).toEqual([]);
    expect(reserveValues(fixture)).toEqual(['2026-12-17', '10:30', '2026-12-17', '11:00']);

    for (const name of ['checkOutTime', 'checkOutDate', 'checkInTime', 'checkInDate']) {
      setControl(fixture, name, '');
    }
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    expect(reserveValues(fixture), 'Returning to all blank must restore implicit earliest-open prefill')
      .toEqual(['2026-12-17', '10:15', '2026-12-17', '11:00']);
    expect(dialog.open).toBe(true);
    expect(reserve.room.roomId).toBe('room-1');
    expect(fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance).toBe(reserve);
    expect(reopen).not.toHaveBeenCalled();
  });

  it('applies Jump to Next Available Window to the open fixed suite as an exact explicit selection', () => {
    renderApp(rooms, rooms.map((room) =>
      busy(room.roomId, '2026-12-18T10:00:00Z', '2026-12-18T12:00:00Z')));
    setRange(fixture, '2026-12-18', '13:00', '2026-12-18', '14:00');
    openReserveFor(fixture);
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '12:00');
    expect(visibleRoomIds(fixture)).toEqual([]);

    buttonWithLabel(fixture, 'Jump to Next Available Window').click();
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['2026-12-18', '12:00', '2026-12-18', '14:00']);
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '12:00', '2026-12-18', '14:00']);
    const reserve = fixture.debugElement.query(By.directive(ReserveDialogComponent)).componentInstance as ReserveDialogComponent;
    expect(reserve.room.roomId).toBe('room-1');
  });

  it('isolates modal-local edits from the finder and uses fresh current outer values on reopen', () => {
    renderApp();
    setRange(fixture);
    openReserveFor(fixture);
    const modalCheckIn = fixture.nativeElement.querySelector('dialog [name="checkInTime"]') as HTMLSelectElement;
    modalCheckIn.value = '10:30';
    modalCheckIn.dispatchEvent(new Event('input', { bubbles: true }));
    modalCheckIn.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);

    buttonWithLabel(fixture, 'Keep Searching').click();
    fixture.detectChanges();
    setControl(fixture, 'checkOutTime', '15:00');
    openReserveFor(fixture);
    expect(reserveValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '15:00']);
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '15:00']);
  });

  it('opens Reserve from blank outer controls with the implicit range and earliest open window, then refreshes without filling the finder', () => {
    const originalOccupancy = busy('room-1', '2026-12-17T11:00:00Z', '2026-12-17T12:00:00Z');
    renderApp(rooms, [originalOccupancy]);
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    const north = fixture.nativeElement.querySelector('[data-testid="suite-card"][data-room-id="room-1"]') as HTMLElement;
    const bookStay = Array.from(north.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.trim() === 'Book Stay');
    expect(bookStay).toBeDefined();
    bookStay!.click();
    fixture.detectChanges();

    const reserveDebug = fixture.debugElement.query(By.directive(ReserveDialogComponent));
    expect(reserveDebug).not.toBeNull();
    const reserve = reserveDebug.componentInstance as ReserveDialogComponent;
    expect(reserve.room.roomId).toBe('room-1');
    expect(reserve.selectedRange).toEqual({
      startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-18T00:00:00Z',
    });
    expect(reserve.openWindows).toEqual([
      { startUtc: '2026-12-17T10:15:00Z', endUtc: '2026-12-17T11:00:00Z' },
      { startUtc: '2026-12-17T12:00:00Z', endUtc: '2026-12-18T00:00:00Z' },
    ]);
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime'].map((name) =>
      (dialog.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement).value)).toEqual([
      '2026-12-17', '10:15', '2026-12-17', '11:00',
    ]);
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    http.expectNone((candidate) => candidate.url === OCCUPANCY_URL && candidate.method === 'POST');

    reserve.bookingCreated.emit(createTestBooking());
    flushOccupancy([
      originalOccupancy,
      busy('room-1', '2026-12-17T10:15:00Z', '2026-12-17T11:00:00Z'),
    ]);
    flushScoped([]);
    fixture.detectChanges();
    expect(finderValues(fixture)).toEqual(['', '', '', '']);
    const refreshedWindows = Array.from(fixture.nativeElement.querySelectorAll(
      '[data-room-id="room-1"] [data-testid="open-window"]',
    ) as NodeListOf<HTMLElement>);
    expect(refreshedWindows.map((window) => window.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '2026-12-17T12:00:00Z → 2026-12-18T00:00:00Z',
    ]);
  });

  it.each([
    { dismissal: 'Keep Searching' },
    { dismissal: 'Escape followed by native close' },
    { dismissal: 'outside pointer fallback' },
  ])('preserves cards and finder values while clearing parent Reserve state after $dismissal', ({ dismissal }) => {
    renderApp();
    setRange(fixture);
    const beforeCards = visibleRoomIds(fixture);
    const beforeFinder = finderValues(fixture);
    openReserveFor(fixture);
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;

    if (dismissal === 'Keep Searching') {
      buttonWithLabel(fixture, dismissal).click();
    } else if (dismissal === 'Escape followed by native close') {
      const cancel = new Event('cancel', { bubbles: true, cancelable: true });
      dialog.dispatchEvent(cancel);
      expect(cancel.defaultPrevented).toBe(false);
      dialog.close();
    } else {
      vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 300, 300));
      document.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0 }));
      document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 0, clientY: 0 }));
    }
    fixture.detectChanges();

    expect(dialog.open).toBe(false);
    expect(fixture.componentInstance.reserveRoom).toBeNull();
    expect(fixture.componentInstance.reserveRange).toBeNull();
    expect(fixture.componentInstance.reserveOpenWindows).toEqual([]);
    expect(finderValues(fixture)).toEqual(beforeFinder);
    expect(visibleRoomIds(fixture)).toEqual(beforeCards);
    http.expectNone((request) => request.method === 'POST' || request.method === 'GET');
  });

  it('keeps pending creation guarded, then closes once and applies refreshed availability without a transient card wipe', () => {
    renderApp();
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '14:00');
    openReserveFor(fixture);
    buttonWithLabel(fixture, 'Reserve Suite').click();
    const post = http.expectOne((request) => request.method === 'POST' && request.url === OCCUPANCY_URL);
    expect(post.request.body).toEqual({
      roomId: 'room-1', userId: 'user-1',
      startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T14:00:00Z',
    });
    buttonWithLabel(fixture, 'Keep Searching').click();
    const cancel = new Event('cancel', { cancelable: true });
    (fixture.nativeElement.querySelector('dialog') as HTMLDialogElement).dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.reserveRoom?.roomId).toBe('room-1');

    post.flush(createTestBooking({
      bookingId: 'created-stay', roomId: 'room-1', bookedByUserId: 'user-1',
      startUtc: '2026-12-18T10:00:00Z', endUtc: '2026-12-18T14:00:00Z',
    }), { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    const occupancyRefresh = http.expectOne((request) => request.method === 'GET' && request.url === OCCUPANCY_URL);
    expect(occupancyRefresh.request.params.keys()).toEqual([]);
    const staysRefresh = http.expectOne(`${USERS_URL}/user-1/bookings`);
    http.expectNone(ROOMS_URL);

    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-2']);
    expect(fixture.componentInstance.reserveRoom).toBeNull();
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();

    occupancyRefresh.flush([busy('room-1', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z')]);
    staysRefresh.flush([]);
    fixture.detectChanges();
    expect(visibleRoomIds(fixture)).toEqual(['room-2']);
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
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

  it('keeps cancellation siblings visible during refresh and after the cancelled row is removed', () => {
    const cancelled = createTestBooking({
      bookingId: 'cancelled-stay', roomId: 'room-1', roomName: 'North',
      startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z',
      slots: [createTestSlot({ startUtc: '2026-12-19T10:00:00Z', endUtc: '2026-12-19T11:00:00Z' })],
    });
    const sibling = createTestBooking({
      bookingId: 'unaffected-sibling', roomId: 'room-2', roomName: 'South',
      startUtc: '2026-12-20T10:00:00Z', endUtc: '2026-12-20T11:00:00Z',
      slots: [createTestSlot({ bookingSlotId: 'sibling-slot', startUtc: '2026-12-20T10:00:00Z', endUtc: '2026-12-20T11:00:00Z' })],
    });
    renderApp(rooms, [], [cancelled, sibling]);
    primaryView('My Stays').click();
    fixture.detectChanges();
    const cancelledCard = fixture.nativeElement.querySelector('[data-booking-id="cancelled-stay"]') as HTMLElement;
    (Array.from(cancelledCard.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.trim() === 'Cancel Entire Stay'))!.click();
    fixture.detectChanges();
    buttonWithLabel(fixture, 'Cancel Booking').click();
    http.expectOne(`${OCCUPANCY_URL}/cancelled-stay`).flush(null, { status: 204, statusText: 'No Content' });
    const occupancyRefresh = http.expectOne((request) => request.method === 'GET' && request.url === OCCUPANCY_URL);
    const staysRefresh = http.expectOne(`${USERS_URL}/user-1/bookings`);
    fixture.detectChanges();

    expect(fixture.componentInstance.scopedBookings.map((booking) => booking.bookingId)).toEqual([
      'cancelled-stay', 'unaffected-sibling',
    ]);
    expect(Array.from(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"]') as NodeListOf<HTMLElement>)
      .map((card) => card.dataset['bookingId'])).toEqual(['cancelled-stay', 'unaffected-sibling']);
    expect(fixture.nativeElement.querySelector('.stay-list')).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('No stays in this view.');

    occupancyRefresh.flush([]);
    staysRefresh.flush([sibling]);
    fixture.detectChanges();
    expect(Array.from(fixture.nativeElement.querySelectorAll('[data-testid="stay-card"]') as NodeListOf<HTMLElement>)
      .map((card) => card.dataset['bookingId'])).toEqual(['unaffected-sibling']);
    expect(fixture.nativeElement.textContent).toContain('South');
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

  it('refreshes exactly rooms, unfiltered occupancy, and the current hidden My Stays scope from the top bar', async () => {
    const originalStay = createTestBooking({ bookingId: 'original-scope', bookedByUserId: 'user-2' });
    renderApp();
    selectUser('user-2', [originalStay]);
    setRange(fixture, '2026-12-18', '10:00', '2026-12-18', '14:00');
    const refresh = buttonWithLabel(fixture, 'Refresh');
    expect(refresh.type).toBe('button');
    expect(refresh.textContent?.trim()).toBe('Refresh');

    refresh.click();
    const roomsRefresh = http.expectOne(ROOMS_URL);
    const occupancyRefresh = http.expectOne((request) => request.method === 'GET' && request.url === OCCUPANCY_URL);
    const staysRefresh = http.expectOne(`${USERS_URL}/user-2/bookings`);
    expect(occupancyRefresh.request.params.keys()).toEqual([]);
    http.expectNone(USERS_URL);
    await fixture.whenStable();
    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-2']);
    expect(fixture.componentInstance.scopedBookings).toEqual([originalStay]);
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);

    const east = { roomId: 'room-3', roomName: 'East' };
    const refreshedStay = createTestBooking({ bookingId: 'refreshed-scope', bookedByUserId: 'user-2' });
    roomsRefresh.flush({ items: [...rooms, east], page: 1, pageSize: 50, totalCount: 3, totalPages: 1 });
    occupancyRefresh.flush([busy('room-2', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z')]);
    staysRefresh.flush([refreshedStay]);
    await fixture.whenStable();

    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-3']);
    expect(fixture.nativeElement.querySelector('[data-room-id="room-3"]')?.textContent).toContain('The East Suite');
    expect(fixture.componentInstance.scopedBookings).toEqual([refreshedStay]);
    expect(finderValues(fixture)).toEqual(['2026-12-18', '10:00', '2026-12-18', '14:00']);
  });

  it('clears a successful asynchronous retry banner and renders its rooms without manual final detection', async () => {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    http.expectOne(USERS_URL).flush(users);
    flushScoped([]);
    http.expectOne(ROOMS_URL).flush(
      { title: 'Rooms unavailable', detail: 'Exact rooms retry detail.' },
      { status: 503, statusText: 'Unavailable' },
    );
    flushOccupancy([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')?.textContent)
      .toContain('Exact rooms retry detail.');

    buttonWithLabel(fixture, 'Retry').click();
    await fixture.whenStable();
    http.expectOne(ROOMS_URL).flush({
      items: rooms, page: 1, pageSize: 50, totalCount: rooms.length, totalPages: 1,
    });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[data-testid="load-error"]')).toBeNull();
    expect(visibleRoomIds(fixture)).toEqual(['room-1', 'room-2']);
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
