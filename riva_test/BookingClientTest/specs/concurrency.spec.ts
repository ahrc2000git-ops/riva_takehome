// RIVA-FE-5: real 20-participant UI and browser-origin races proving exact occupancy, cancellation, privacy, persistence, and cleanup contracts.
import { expect, test } from '../support/fixtures';
import type { Response } from '@playwright/test';
import { BrowserBookingClient } from '../support/browser-booking-client';
import type { BrowserCreateRequest } from '../support/contracts/browser-create-request';
import type { BrowserHttpResult } from '../support/contracts/browser-http-result';
import type { BookingResponse } from '../support/contracts/booking-response';
import type { ProblemDetails } from '../support/contracts/problem-details';
import type { UtcInterval } from '../support/contracts/utc-interval';
import type { UserResponse } from '../support/contracts/user-response';
import {
  expectCreationConflict,
  expectCreationConflictAlert,
  expectExactStatusTally,
  expectNoDeadlockEvidence,
} from '../support/concurrency-assertions';
import type { LiveApiClient } from '../support/live-api-client';
import { ParticipantBarrier } from '../support/participant-barrier';
import { StaysPage } from '../support/stays-page';
import { TimelinePage } from '../support/timeline-page';
import { UtcWindowFinder } from '../support/utc-window-finder';

const PARTICIPANTS = 20;
const UI_RACE_TIMEOUT_MS = 300_000;
const BROWSER_BURST_TIMEOUT_MS = 180_000;

test.describe.serial('E. Real-network 20-participant concurrency', () => {
  test('1. twenty Stays tabs produce one creation and nineteen privacy-safe conflicts for one room', async ({ page, api }) => {
    test.setTimeout(UI_RACE_TIMEOUT_MS);
    const users = await api.users();
    const selection = await UtcWindowFinder.isolatedWindow(api, 120);
    const room = selection.rooms[0]!;
    const range = selection.range;
    const pages = [page];
    for (let index = 1; index < PARTICIPANTS; index += 1) {
      pages.push(await page.context().newPage());
    }
    const participants = pages.map((browserPage) => new StaysPage(browserPage));
    const participantUsers = participants.map((_, index) => users[index % users.length]!);

    for (let index = 0; index < participants.length; index += 1) {
      const stays = participants[index]!;
      await stays.goto();
      await stays.selectUser(participantUsers[index]!);
      await stays.setRange(range);
      await expect(stays.suiteCard(room)).toBeVisible();
      await stays.openReserve(room, range);
      await expect(stays.reserveDialog()).toBeVisible();
    }

    const barrier = new ParticipantBarrier(PARTICIPANTS);
    const settled = await Promise.allSettled(Array.from({ length: PARTICIPANTS }, (_, index) =>
      barrier.run(index, () => participants[index]!.reserve())));
    const wave = await collectUiWave(settled, api);

    expect(wave.failures, 'Every prepared Stays participant must submit and return an HTTP response').toEqual([]);
    expect(wave.responses.size).toBe(PARTICIPANTS);
    expectExactStatusTally([...wave.responses.values()].map((response) => response.status()), { 201: 1, 409: 19 });
    expectNoDeadlockEvidence(await responseBodies([...wave.responses.values()]));

    let openReserveDialogs = 0;
    let cleanlyClosedWinners = 0;
    for (const [index, response] of wave.responses) {
      const stays = participants[index]!;
      if (response.status() === 201) {
        await expect(stays.reserveDialog()).toHaveCount(0);
        await expect(stays.creationAlert()).toHaveCount(0);
        cleanlyClosedWinners += 1;
        continue;
      }
      expect(response.status()).toBe(409);
      await expect(stays.reserveDialog()).toBeVisible();
      openReserveDialogs += 1;
      const problem = expectCreationConflict(await response.text(), range, participantUsers);
      await expectCreationConflictAlert(
        stays.creationAlert(), 'Occupied UTC windows', problem, range, participantUsers,
      );
    }
    expect(openReserveDialogs).toBe(19);
    expect(cleanlyClosedWinners).toBe(1);

    expect(wave.winners.size).toBe(1);
    const [winnerIndex, winner] = [...wave.winners.entries()][0]!;
    const winnerRequest = wave.responses.get(winnerIndex)!.request().postDataJSON() as BrowserCreateRequest;
    expect(winnerRequest).toMatchObject({
      roomId: room.roomId,
      userId: participantUsers[winnerIndex]!.userId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
    });
    expect(winner).toMatchObject({
      roomId: room.roomId,
      bookedByUserId: participantUsers[winnerIndex]!.userId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
    });
    const active = activeAtExactRange(await api.activeBookings(), room.roomId, range);
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      bookingId: winner.bookingId,
      roomId: room.roomId,
      bookedByUserId: participantUsers[winnerIndex]!.userId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
    });
  });

  test('2. ten Stays and ten Timeline tabs race across apps and synchronize explicitly', async ({ page, api }) => {
    test.setTimeout(UI_RACE_TIMEOUT_MS);
    const users = await api.users();
    const selection = await UtcWindowFinder.isolatedWindow(api, 120);
    const room = selection.rooms[0]!;
    const range = selection.range;
    const staysPages = [page];
    for (let index = 1; index < PARTICIPANTS / 2; index += 1) {
      staysPages.push(await page.context().newPage());
    }
    const staysParticipants = staysPages.map((browserPage) => new StaysPage(browserPage));
    const timelineParticipants: TimelinePage[] = [];
    for (let index = 0; index < PARTICIPANTS / 2; index += 1) {
      timelineParticipants.push(new TimelinePage(await page.context().newPage()));
    }
    const participantUsers = Array.from({ length: PARTICIPANTS }, (_, index) => users[index % users.length]!);

    for (let index = 0; index < staysParticipants.length; index += 1) {
      const stays = staysParticipants[index]!;
      await stays.goto();
      await stays.selectUser(participantUsers[index]!);
      await stays.setRange(range);
      await expect(stays.suiteCard(room)).toBeVisible();
      await stays.openReserve(room, range);
    }
    for (let index = 0; index < timelineParticipants.length; index += 1) {
      const timeline = timelineParticipants[index]!;
      await timeline.goto();
      await timeline.selectUser(participantUsers[staysParticipants.length + index]!);
      await timeline.selectDate(range.startUtc.slice(0, 10));
      await timeline.fit24Hours();
      await timeline.drag(room, range);
      await timeline.editDrawer(room, range);
      await expect(timeline.drawer()).toBeVisible();
    }

    const operations = [
      ...staysParticipants.map((stays) => () => stays.reserve()),
      ...timelineParticipants.map((timeline) => () => timeline.submitDrawer()),
    ];
    const barrier = new ParticipantBarrier(PARTICIPANTS);
    const settled = await Promise.allSettled(operations.map((operation, index) =>
      barrier.run(index, operation)));
    const wave = await collectUiWave(settled, api);

    expect(wave.failures, 'Every cross-app participant must submit and return an HTTP response').toEqual([]);
    expect(wave.responses.size).toBe(PARTICIPANTS);
    expectExactStatusTally([...wave.responses.values()].map((response) => response.status()), { 201: 1, 409: 19 });
    expectNoDeadlockEvidence(await responseBodies([...wave.responses.values()]));

    let openDialogsAndDrawers = 0;
    let closedWinners = 0;
    for (const [index, response] of wave.responses) {
      const isStays = index < staysParticipants.length;
      if (response.status() === 201) {
        if (isStays) {
          const stays = staysParticipants[index]!;
          await expect(stays.reserveDialog()).toHaveCount(0);
          await expect(stays.creationAlert()).toHaveCount(0);
        } else {
          const timeline = timelineParticipants[index - staysParticipants.length]!;
          await expect(timeline.drawer()).toHaveCount(0);
          await expect(timeline.creationAlert()).toHaveCount(0);
        }
        closedWinners += 1;
        continue;
      }

      expect(response.status()).toBe(409);
      const problem = expectCreationConflict(await response.text(), range, participantUsers);
      openDialogsAndDrawers += 1;
      if (isStays) {
        const stays = staysParticipants[index]!;
        await expect(stays.reserveDialog()).toBeVisible();
        await expectCreationConflictAlert(
          stays.creationAlert(), 'Occupied UTC windows', problem, range, participantUsers,
        );
      } else {
        const timeline = timelineParticipants[index - staysParticipants.length]!;
        await expect(timeline.drawer()).toBeVisible();
        await expectCreationConflictAlert(
          timeline.creationAlert(), 'Conflicting UTC windows', problem, range, participantUsers,
        );
      }
    }
    expect(openDialogsAndDrawers).toBe(19);
    expect(closedWinners).toBe(1);

    expect(wave.winners.size).toBe(1);
    const [winnerIndex, winner] = [...wave.winners.entries()][0]!;
    const winningUser = participantUsers[winnerIndex]!;
    expect(winner).toMatchObject({
      roomId: room.roomId,
      bookedByUserId: winningUser.userId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
    });
    const active = activeAtExactRange(await api.activeBookings(), room.roomId, range);
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      bookingId: winner.bookingId,
      bookedByUserId: winningUser.userId,
      roomId: room.roomId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
    });

    const losingStaysIndex = [...wave.responses.entries()].find(([index, response]) =>
      index < staysParticipants.length && response.status() === 409)?.[0];
    expect(losingStaysIndex, 'A losing Stays tab is required for explicit Refresh verification').toBeDefined();
    const synchronizedStays = staysParticipants[losingStaysIndex!]!;
    await synchronizedStays.dismissReserve();
    await synchronizedStays.selectUser(winningUser);
    await synchronizedStays.setRange(range);
    await synchronizedStays.refresh();
    await expect(synchronizedStays.suiteCard(room)).toHaveCount(0);
    await synchronizedStays.openMyStays();
    await expect(synchronizedStays.stayCard(winner.bookingId)).toBeVisible();

    const freshTimeline = new TimelinePage(await page.context().newPage());
    await freshTimeline.goto();
    await freshTimeline.selectUser(winningUser);
    await freshTimeline.selectDate(range.startUtc.slice(0, 10));
    await freshTimeline.fit24Hours();
    await expect(freshTimeline.ownedBlock(room, range)).toBeVisible();
  });

  test('3. twenty browser-origin POSTs across five rooms yield exactly five winners and fifteen conflicts', async ({ page, api }) => {
    test.setTimeout(BROWSER_BURST_TIMEOUT_MS);
    const users = await api.users();
    const commonUser = users[0]!;
    const selection = await UtcWindowFinder.isolatedWindow(api, 120, 5);
    const rooms = selection.rooms;
    const range = selection.range;
    const stays = new StaysPage(page);
    await stays.goto();
    await stays.selectUser(commonUser);
    await stays.setRange(range);
    for (const room of rooms) {
      await expect(stays.suiteCard(room)).toBeVisible();
    }

    const requests: BrowserCreateRequest[] = Array.from({ length: PARTICIPANTS }, (_, requestIndex) => ({
      requestIndex,
      roomId: rooms[Math.floor(requestIndex / 4)]!.roomId,
      userId: commonUser.userId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
    }));
    const browser = new BrowserBookingClient(page);
    const results = await browser.createWave(requests);
    const winners = await trackBrowserWinners(results, api);

    expectBrowserTransportComplete(results, PARTICIPANTS);
    expectExactStatusTally(results.map((result) => result.status!), { 201: 5, 409: 15 });
    expectNoDeadlockEvidence(results.map((result) => `${result.body}\n${result.error ?? ''}`));
    for (const room of rooms) {
      const roomResults = results.filter((result) => requests[result.requestIndex]!.roomId === room.roomId);
      expect(roomResults).toHaveLength(4);
      expectExactStatusTally(roomResults.map((result) => result.status!), { 201: 1, 409: 3 });
    }
    for (const result of results.filter((candidate) => candidate.status === 409)) {
      expectCreationConflict(result.body, range, [commonUser]);
    }

    const active = (await api.activeBookings()).filter((booking) =>
      booking.status !== 'Cancelled' && booking.startUtc === range.startUtc && booking.endUtc === range.endUtc &&
      rooms.some((room) => room.roomId === booking.roomId));
    expect(active).toHaveLength(5);
    expect(new Set(active.map((booking) => booking.bookingId))).toEqual(new Set([...winners.values()].map((booking) => booking.bookingId)));
    for (const room of rooms) {
      const roomWinners = [...winners.entries()]
        .filter(([requestIndex]) => requests[requestIndex]!.roomId === room.roomId)
        .map(([, booking]) => booking);
      expect(roomWinners).toHaveLength(1);
      expect(roomWinners[0]).toMatchObject({
        roomId: room.roomId,
        bookedByUserId: commonUser.userId,
        startUtc: range.startUtc,
        endUtc: range.endUtc,
      });
      expect(active.filter((booking) => booking.roomId === room.roomId)).toHaveLength(1);
    }

    await stays.refresh();
    for (const room of rooms) {
      await expect(stays.suiteCard(room)).toHaveCount(0);
    }
    await stays.openMyStays();
    for (const winner of winners.values()) {
      await expect(stays.stayCard(winner.bookingId)).toBeVisible();
    }
  });

  test('4. twenty prepared Cancel Booking dialogs produce one 204 and nineteen verbatim 409 alerts', async ({ page, api }) => {
    test.setTimeout(UI_RACE_TIMEOUT_MS);
    const users = await api.users();
    const fixtureUser = users[0]!;
    const selection = await UtcWindowFinder.isolatedWindow(api, 120);
    const room = selection.rooms[0]!;
    const range = selection.range;
    const fixture = await api.createOccupancyFixture(room.roomId, fixtureUser.userId, range);
    expect(fixture.slots).toHaveLength(1);

    const pages = [page];
    for (let index = 1; index < PARTICIPANTS; index += 1) {
      pages.push(await page.context().newPage());
    }
    const participants = pages.map((browserPage) => new StaysPage(browserPage));
    for (const stays of participants) {
      await stays.goto();
      await stays.selectUser(fixtureUser);
      await stays.openMyStays();
      await expect(stays.stayCard(fixture.bookingId)).toBeVisible();
      await stays.openCancelEntireStay(fixture);
      await expect(stays.cancelDialog()).toBeVisible();
    }

    const barrier = new ParticipantBarrier(PARTICIPANTS);
    const settled = await Promise.allSettled(participants.map((stays, index) =>
      barrier.run(index, () => stays.confirmCancelEntireStay(fixture, 'Cancel Booking'))));
    const wave = await collectUiWave(settled, api);

    expect(wave.failures, 'Every prepared cancellation must return an HTTP response').toEqual([]);
    expect(wave.responses.size).toBe(PARTICIPANTS);
    expectExactStatusTally([...wave.responses.values()].map((response) => response.status()), { 204: 1, 409: 19 });
    expectNoDeadlockEvidence(await responseBodies([...wave.responses.values()]));

    let openCancelDialogs = 0;
    for (const [index, response] of wave.responses) {
      const stays = participants[index]!;
      if (response.status() === 204) {
        await expect(stays.cancelDialog()).toHaveCount(0);
        await expect(stays.cancellationAlert()).toHaveCount(0);
        continue;
      }
      expect(response.status()).toBe(409);
      await expect(stays.cancelDialog()).toBeVisible();
      openCancelDialogs += 1;
      const problem = JSON.parse(await response.text()) as ProblemDetails;
      expect(problem.title).toBeTruthy();
      expect(problem.detail).toBeTruthy();
      const alert = stays.cancellationAlert();
      await expect(alert).toBeVisible();
      await expect(alert.locator('strong')).toHaveText(problem.title);
      await expect(alert.locator('p')).toHaveText(problem.detail);
    }
    expect(openCancelDialogs).toBe(19);

    const cancelled = await api.booking(fixture.bookingId);
    expect(cancelled.status).toBe('Cancelled');
    expect(cancelled.slots.length).toBeGreaterThan(0);
    expect(cancelled.slots.every((slot) => slot.status === 'Cancelled')).toBe(true);
    expect(activeAtExactRange(await api.activeBookings(), room.roomId, range)).toHaveLength(0);
  });

  test('5. browser-origin cancel-and-rebook wave allows at most one tracked replacement with privacy-safe conflicts', async ({ page, api }) => {
    test.setTimeout(BROWSER_BURST_TIMEOUT_MS);
    const users = await api.users();
    const selection = await UtcWindowFinder.isolatedWindow(api, 120);
    const room = selection.rooms[0]!;
    const range = selection.range;
    const fixture = await api.createOccupancyFixture(room.roomId, users[0]!.userId, range);
    expect(fixture.slots).toHaveLength(1);
    const stays = new StaysPage(page);
    await stays.goto();
    await stays.selectUser(users[0]!);

    const requests: BrowserCreateRequest[] = Array.from({ length: PARTICIPANTS - 1 }, (_, requestIndex) => ({
      requestIndex,
      roomId: room.roomId,
      userId: users[requestIndex % users.length]!.userId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
    }));
    const browser = new BrowserBookingClient(page);
    const results = await browser.cancelAndCreateWave(fixture.bookingId, requests);
    const winners = await trackBrowserWinners(results, api);

    expectBrowserTransportComplete(results, PARTICIPANTS);
    expect(results.every((result) => [201, 204, 409].includes(result.status!))).toBe(true);
    expectNoDeadlockEvidence(results.map((result) => `${result.body}\n${result.error ?? ''}`));
    const deleteResults = results.filter((result) => result.operation === 'DELETE');
    expect(deleteResults).toHaveLength(1);
    expect(deleteResults[0]!.requestIndex).toBe(PARTICIPANTS - 1);
    expect(deleteResults[0]!.status).toBe(204);
    expect(results.filter((result) => result.status === 204)).toHaveLength(1);

    const postResults = results.filter((result) => result.operation === 'POST');
    expect(postResults).toHaveLength(PARTICIPANTS - 1);
    expect(postResults.every((result) => result.status === 201 || result.status === 409)).toBe(true);
    expect(postResults.filter((result) => result.status === 201)).toHaveLength(winners.size);
    expect(winners.size).toBeLessThanOrEqual(1);
    for (const result of postResults.filter((candidate) => candidate.status === 409)) {
      expectCreationConflict(result.body, range, users);
    }

    expect((await api.booking(fixture.bookingId)).status).toBe('Cancelled');
    const active = activeAtExactRange(await api.activeBookings(), room.roomId, range);
    expect(active).toHaveLength(winners.size);
    if (winners.size === 1) {
      const [winnerIndex, winner] = [...winners.entries()][0]!;
      const winnerRequest = requests[winnerIndex]!;
      expect(winner).toMatchObject({
        roomId: winnerRequest.roomId,
        bookedByUserId: winnerRequest.userId,
        startUtc: winnerRequest.startUtc,
        endUtc: winnerRequest.endUtc,
      });
      expect(active[0]).toMatchObject({
        bookingId: winner.bookingId,
        roomId: room.roomId,
        bookedByUserId: winner.bookedByUserId,
        startUtc: range.startUtc,
        endUtc: range.endUtc,
      });
    }
  });
});

/**
 * Collects every all-settled UI response and tracks all 201 winners before any scenario tally or DOM assertion.
 * Inputs: index-preserving settled submissions and the live API tracker. Output: indexed responses, winners, and action failures.
 */
async function collectUiWave(
  settled: readonly PromiseSettledResult<Response>[],
  api: LiveApiClient,
): Promise<{
  responses: Map<number, Response>;
  winners: Map<number, BookingResponse>;
  failures: string[];
}> {
  const responses = new Map<number, Response>();
  const winners = new Map<number, BookingResponse>();
  const failures: string[] = [];
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      responses.set(index, result.value);
    } else {
      failures.push(`Participant ${index}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    }
  });
  for (const [index, response] of responses) {
    if (response.status() === 201) {
      winners.set(index, await api.captureUiCreation(response));
    }
  }
  return { responses, winners, failures };
}

/**
 * Reads available raw UI response bodies for deadlock evidence while treating empty 204 responses as empty strings.
 * Inputs: collected Playwright responses. Output: raw bodies in participant iteration order.
 */
async function responseBodies(responses: readonly Response[]): Promise<string[]> {
  return Promise.all(responses.map((response) => response.status() === 204 ? Promise.resolve('') : response.text()));
}

/**
 * Tracks every browser-fetch 201 before any tally or persistence assertion can fail.
 * Inputs: index-preserving fetch results and live API tracker. Output: winners keyed by request index.
 */
async function trackBrowserWinners(
  results: readonly BrowserHttpResult[],
  api: LiveApiClient,
): Promise<Map<number, BookingResponse>> {
  const winners = new Map<number, BookingResponse>();
  for (const result of results) {
    if (result.operation === 'POST' && result.status === 201) {
      const booking = JSON.parse(result.body) as BookingResponse;
      api.tracker.track(booking.bookingId);
      winners.set(result.requestIndex, booking);
    }
  }
  return winners;
}

/**
 * Requires a complete serializable browser wave with original indices and no transport-level rejection.
 * Inputs: browser results and exact participant count. Output: assertions only; statuses remain available for later exact tallies.
 */
function expectBrowserTransportComplete(results: readonly BrowserHttpResult[], expectedCount: number): void {
  expect(results).toHaveLength(expectedCount);
  expect(results.map((result) => result.requestIndex)).toEqual(Array.from({ length: expectedCount }, (_, index) => index));
  expect(results.filter((result) => result.status === null || result.error !== null)).toEqual([]);
}

/**
 * Filters live active occupancy by room and exact parent UTC bounds while ignoring cancelled audit records.
 * Inputs: API active bookings, API room ID, and exact UTC interval. Output: only matching active run evidence.
 */
function activeAtExactRange(
  bookings: readonly BookingResponse[],
  roomId: string,
  range: UtcInterval,
): BookingResponse[] {
  return bookings.filter((booking) => booking.status !== 'Cancelled' && booking.roomId === roomId &&
    booking.startUtc === range.startUtc && booking.endUtc === range.endUtc);
}
