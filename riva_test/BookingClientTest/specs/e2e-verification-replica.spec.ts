// Frontend-origin replica of all 50 live checks in docs/E2E-Verification.md using real browser fetches and isolated relative-UTC fixtures.
import { expect, test } from '../support/fixtures';
import { BrowserVerificationClient } from '../support/browser-verification-client';
import type { BrowserVerificationResponse } from '../support/contracts/browser-verification-response';
import type { BookingResponse } from '../support/contracts/booking-response';
import type { PagedResponse } from '../support/contracts/paged-response';
import type { ProblemDetails } from '../support/contracts/problem-details';
import type { RoomResponse } from '../support/contracts/room-response';
import type { UserResponse } from '../support/contracts/user-response';
import type { UtcInterval } from '../support/contracts/utc-interval';
import type { BookingTracker } from '../support/booking-tracker';
import { expectExactStatusTally, expectNoDeadlockEvidence } from '../support/concurrency-assertions';
import { E2eVerificationFixtures } from '../support/e2e-verification-fixtures';
import { StaysPage } from '../support/stays-page';
import { UtcWindowFinder } from '../support/utc-window-finder';

const QUARTER_HOUR_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

interface StepObservation {
  step: number;
  expected: string;
  observed: string;
}

test.describe.serial('F. Frontend-origin RIVA-8 backend verification replica', () => {
  test('all 50 backend live checks preserve their expected results from the Riva Stays browser origin', async ({ page, api }) => {
    test.setTimeout(600_000);
    const stays = new StaysPage(page);
    await stays.goto();
    const client = new BrowserVerificationClient(page);
    const fixtures = new E2eVerificationFixtures(api);
    const observations: StepObservation[] = [];
    await fixtures.seed();

    /** Executes and records one source-numbered verification step. Inputs: step number, expected contract, assertion. Output: captured observed summary. */
    const step = async (number: number, expected: string, assertion: () => Promise<string>): Promise<void> => {
      let observed = '';
      await test.step(`Step ${number}`, async () => {
        observed = await assertion();
      });
      const result = { step: number, expected, observed };
      observations.push(result);
      console.log(`RIVA8_STEP ${JSON.stringify(result)}`);
    };

    try {
      const rooms = (await api.rooms()).items;
      const users = await api.users();
      const fullDayPlan = await UtcWindowFinder.isolatedWindow(api, 32 * 60, 1, '09:00');
      const fullDayRange = {
        startUtc: fullDayPlan.range.startUtc,
        endUtc: iso(Date.parse(fullDayPlan.range.startUtc) + 8 * 60 * 60_000),
      };
      const fullDay = (await createBooking(client, api.tracker, fullDayPlan.rooms[0]!, users[4]!, fullDayRange)).booking;
      const fewHours = (await createBooking(
        client, api.tracker, ...(await fixtureArguments(api, users[5]!, 150, '13:00')),
      )).booking;
      const midnight = (await createBooking(
        client, api.tracker, ...(await fixtureArguments(api, users[6]!, 150, '23:00')),
      )).booking;
      const multiDay = (await createBooking(
        client, api.tracker, ...(await fixtureArguments(api, users[7]!, 52 * 60, '10:00')),
      )).booking;

      let defaultRoomsBody = '';
      await step(1, '200; page=1, pageSize=2, totalCount=5, totalPages=3, two default rooms.', async () => {
        const response = await client.request('GET', '/v1/rooms');
        const body = readJson<PagedResponse<RoomResponse>>(response, 200);
        expect(body).toMatchObject({ page: 1, pageSize: 2, totalCount: 5, totalPages: 3 });
        expect(body.items).toHaveLength(2);
        defaultRoomsBody = response.body;
        return `200; page=${body.page}, pageSize=${body.pageSize}, totalCount=${body.totalCount}, totalPages=${body.totalPages}, items=${body.items.length}.`;
      });

      let allRoomsBody = '';
      await step(2, '200; all five seeded rooms, totalCount=5 and totalPages=1.', async () => {
        const response = await client.request('GET', '/v1/rooms?page=1&pageSize=50');
        const body = readJson<PagedResponse<RoomResponse>>(response, 200);
        expect(body.items.map((room) => room.roomName)).toEqual(['Batman', 'Iron Man', 'Spider-Man', 'Superman', 'Wonder Woman']);
        expect(body).toMatchObject({ totalCount: 5, totalPages: 1 });
        allRoomsBody = response.body;
        return `200; ${body.items.length} rooms in ascending name order; totalCount=${body.totalCount}, totalPages=${body.totalPages}.`;
      });

      let usersBody = '';
      await step(3, '200; 15 active seeded users with deterministic identities.', async () => {
        const response = await client.request('GET', '/v1/users');
        const body = readJson<UserResponse[]>(response, 200);
        expect(body).toHaveLength(15);
        expect(new Set(body.map((user) => user.userId)).size).toBe(15);
        usersBody = response.body;
        return `200; ${body.length} unique active users (${body[0]!.name}–${body[body.length - 1]!.name}).`;
      });

      await page.reload();
      await step(4, 'Fresh frontend reload returns the identical default room envelope without duplicates.', async () => {
        const response = await client.request('GET', '/v1/rooms');
        expect(response.status).toBe(200);
        expect(response.body).toBe(defaultRoomsBody);
        return '200; payload byte-for-byte identical to Step 1 after frontend reload.';
      });
      await step(5, 'Fresh frontend reload returns the identical five-room payload.', async () => {
        const response = await client.request('GET', '/v1/rooms?page=1&pageSize=50');
        expect(response.status).toBe(200);
        expect(response.body).toBe(allRoomsBody);
        return '200; five-room payload identical to Step 2 after frontend reload.';
      });
      await step(6, 'Fresh frontend reload returns the identical 15-user payload.', async () => {
        const response = await client.request('GET', '/v1/users');
        expect(response.status).toBe(200);
        expect(response.body).toBe(usersBody);
        return '200; 15-user payload identical to Step 3 after frontend reload.';
      });

      await step(7, 'Swagger /swagger redirects to 200 HTML containing Swagger UI.', async () => {
        const swaggerPage = await page.context().newPage();
        try {
          const apiBaseUrl = (process.env['API_BASE_URL'] ?? 'http://localhost:5050').replace(/\/$/, '');
          const response = await swaggerPage.goto(`${apiBaseUrl}/swagger`);
          expect(response).not.toBeNull();
          const redirect = response!.request().redirectedFrom();
          expect(redirect).not.toBeNull();
          expect((await redirect!.response())?.status()).toBe(301);
          expect(response!.status()).toBe(200);
          await expect(swaggerPage).toHaveTitle('Swagger UI');
          return `${(await redirect!.response())?.status()} → ${response!.status()}; rendered browser title=Swagger UI.`;
        } finally {
          await swaggerPage.close();
        }
      });
      await step(8, 'Swagger JSON returns OpenAPI v1 with eight paths covering ten operations.', async () => {
        const swaggerPage = await page.context().newPage();
        try {
          const apiBaseUrl = (process.env['API_BASE_URL'] ?? 'http://localhost:5050').replace(/\/$/, '');
          const response = await swaggerPage.goto(`${apiBaseUrl}/swagger/v1/swagger.json`);
          expect(response?.status()).toBe(200);
          const body = JSON.parse(await swaggerPage.locator('body').innerText()) as { openapi: string; info: { title: string; version: string }; paths: Record<string, Record<string, unknown>> };
          const operationCount = Object.values(body.paths).reduce((count, path) => count + Object.keys(path).length, 0);
          expect(body.openapi).toBe('3.0.4');
          expect(body.info).toMatchObject({ title: 'Riva Meeting Room Booking API', version: 'v1' });
          expect(Object.keys(body.paths)).toHaveLength(8);
          expect(operationCount).toBe(10);
          return `200; OpenAPI ${body.openapi}, 8 paths, ${operationCount} operations.`;
        } finally {
          await swaggerPage.close();
        }
      });

      await step(9, 'Active read contains the isolated InProgress and four Upcoming fixtures in ascending start order.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', '/v1/bookings'), 200);
        const expected = [fixtures.inProgress, fullDay, fewHours, midnight, multiDay];
        for (const fixture of expected) {
          expect(body.find((booking) => booking.bookingId === fixture.bookingId)?.status).toBe(fixture.status);
        }
        expectSorted(body, 'ascending');
        return `200; all 5 isolated active fixtures present with expected statuses; ${body.length} total live rows sorted ascending.`;
      });
      await step(10, 'Midnight-crossing day-1 read exposes the first split slot ending at midnight.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', `/v1/bookings?date=${midnight.slots[0]!.dateUtc}&roomId=${midnight.roomId}`), 200);
        const target = body.find((booking) => booking.bookingId === midnight.bookingId);
        expect(target?.slots).toEqual([midnight.slots[0]!]);
        expect(midnight.slots[0]!.endUtc).toBe(`${addDays(midnight.slots[0]!.dateUtc, 1)}T00:00:00Z`);
        return `200; booking ${midnight.bookingId} Day 1 slot ${midnight.slots[0]!.startUtc} → ${midnight.slots[0]!.endUtc}.`;
      });
      await step(11, 'Midnight-crossing day-2 room route exposes the second split slot.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', `/v1/rooms/${midnight.roomId}/bookings?date=${midnight.slots[1]!.dateUtc}`), 200);
        const target = body.find((booking) => booking.bookingId === midnight.bookingId);
        expect(target?.slots).toEqual([midnight.slots[1]!]);
        return `200; booking ${midnight.bookingId} Day 2 slot ${midnight.slots[1]!.startUtc} → ${midnight.slots[1]!.endUtc}.`;
      });
      await step(12, 'Multi-day middle-day room route exposes one full UTC-day slot.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', `/v1/rooms/${multiDay.roomId}/bookings?date=${multiDay.slots[1]!.dateUtc}`), 200);
        const target = body.find((booking) => booking.bookingId === multiDay.bookingId);
        expect(target?.slots).toEqual([multiDay.slots[1]!]);
        expect(Date.parse(multiDay.slots[1]!.endUtc) - Date.parse(multiDay.slots[1]!.startUtc)).toBe(DAY_MS);
        return `200; middle-day slot ${multiDay.slots[1]!.startUtc} → ${multiDay.slots[1]!.endUtc}.`;
      });
      await step(13, 'In-progress user read excludes the elapsed day and returns InProgress plus two Upcoming slots.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', `/v1/users/${fixtures.inProgress.bookedByUserId}/bookings`), 200);
        const target = body.find((booking) => booking.bookingId === fixtures.inProgress.bookingId);
        expect(target?.status).toBe('InProgress');
        expect(target?.slots.map((slot) => slot.status)).toEqual(['InProgress', 'Upcoming', 'Upcoming']);
        return `200; parent InProgress with 3 active slots [InProgress, Upcoming, Upcoming]; elapsed slot excluded.`;
      });
      await step(14, 'Past read contains all four historical archetypes and is descending by startUtc.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', '/v1/bookings/past'), 200);
        for (const fixture of [fixtures.inProgress, fixtures.pastMidnight, fixtures.pastMulti, fixtures.pastSingle]) {
          expect(body.some((booking) => booking.bookingId === fixture.bookingId)).toBe(true);
        }
        expectSorted(body, 'descending');
        return `200; all 4 isolated historical fixtures present; ${body.length} total live rows sorted descending.`;
      });
      await step(15, 'Past roomId filter returns the three-day Past fixture with three Past slots.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', `/v1/bookings/past?roomId=${fixtures.pastMulti.roomId}`), 200);
        const target = body.find((booking) => booking.bookingId === fixtures.pastMulti.bookingId);
        expect(target?.status).toBe('Past');
        expect(target?.slots).toHaveLength(3);
        expect(target?.slots.every((slot) => slot.status === 'Past')).toBe(true);
        return `200; booking ${fixtures.pastMulti.bookingId} has 3 Past slots.`;
      });
      await step(16, 'Past userId+date filter returns midnight-crossing Day 1 only.', async () => {
        const body = readJson<BookingResponse[]>(await client.request('GET', `/v1/bookings/past?userId=${fixtures.pastMidnight.bookedByUserId}&date=${fixtures.pastMidnight.slots[0]!.dateUtc}`), 200);
        const target = body.find((booking) => booking.bookingId === fixtures.pastMidnight.bookingId);
        expect(target?.slots).toEqual([fixtures.pastMidnight.slots[0]!]);
        return `200; Day 1 slot ${fixtures.pastMidnight.slots[0]!.startUtc} → ${fixtures.pastMidnight.slots[0]!.endUtc}.`;
      });
      await step(17, 'Past roomId+userId+date filters return the isolated past single-day booking.', async () => {
        const fixture = fixtures.pastSingle;
        const body = readJson<BookingResponse[]>(await client.request('GET', `/v1/bookings/past?roomId=${fixture.roomId}&userId=${fixture.bookedByUserId}&date=${fixture.slots[0]!.dateUtc}`), 200);
        const target = body.find((booking) => booking.bookingId === fixture.bookingId);
        expect(target?.slots).toEqual([fixture.slots[0]!]);
        return `200; booking ${fixture.bookingId} with 1 Past slot.`;
      });
      await step(18, 'Unfiltered GET by ID returns all four independently projected in-progress slots.', async () => {
        const body = readJson<BookingResponse>(await client.request('GET', `/v1/bookings/${fixtures.inProgress.bookingId}`), 200);
        expect(body.status).toBe('InProgress');
        expect(body.slots.map((slot) => slot.status)).toEqual(['Past', 'InProgress', 'Upcoming', 'Upcoming']);
        return '200; parent InProgress; slots [Past, InProgress, Upcoming, Upcoming].';
      });

      const singleSelection = await UtcWindowFinder.isolatedWindow(api, 60);
      const single = await createBooking(client, api.tracker, singleSelection.rooms[0]!, users[8]!, singleSelection.range);
      let location = '';
      await step(19, 'Single-day browser POST returns 201, complete BookingResponse, and exact relative Location.', async () => {
        expect(single.response.status).toBe(201);
        location = single.response.headers['location'] ?? '';
        expect(location).toBe(`/v1/bookings/${single.booking.bookingId}`);
        expect(single.booking.status).toBe('Upcoming');
        expect(single.booking.slots).toHaveLength(1);
        return `201; Location=${location}; booking and 1 Upcoming slot returned.`;
      });
      await step(20, 'GET Location dereferences the same single-day booking.', async () => {
        const body = readJson<BookingResponse>(await client.request('GET', location), 200);
        expect(body).toMatchObject({ bookingId: single.booking.bookingId, roomId: single.booking.roomId, bookedByUserId: users[8]!.userId });
        expect(body.slots).toHaveLength(1);
        return `200; Location returned booking ${body.bookingId} for ${body.bookedByUserName} with 1 slot.`;
      });

      const midnightEnd = await createBooking(client, api.tracker, ...(await fixtureArguments(api, users[9]!, 60, '23:00')));
      await step(21, 'Midnight-ending POST creates exactly one slot and no empty next-day slot.', async () => {
        expect(midnightEnd.response.status).toBe(201);
        expect(midnightEnd.booking.slots).toHaveLength(1);
        expect(midnightEnd.booking.slots[0]!.endUtc.endsWith('T00:00:00Z')).toBe(true);
        expect(midnightEnd.booking.slots[0]!.dateUtc).toBe(midnightEnd.booking.startUtc.slice(0, 10));
        return `201; exactly 1 slot ${midnightEnd.booking.slots[0]!.startUtc} → ${midnightEnd.booking.slots[0]!.endUtc}; zero empty next-day slots.`;
      });
      const twoDay = await createBooking(client, api.tracker, ...(await fixtureArguments(api, users[10]!, 26 * 60, '10:00')));
      await step(22, 'Two-day POST creates two ordered UTC-day slots.', async () => {
        expect(twoDay.response.status).toBe(201);
        expect(twoDay.booking.slots).toHaveLength(2);
        expect(Date.parse(twoDay.booking.slots[0]!.startUtc)).toBeLessThan(Date.parse(twoDay.booking.slots[1]!.startUtc));
        return `201; 2 ordered slots on ${twoDay.booking.slots[0]!.dateUtc} and ${twoDay.booking.slots[1]!.dateUtc}.`;
      });

      await step(23, 'Overlap with a full-day booking returns 409 and its occupied window without identity.', async () => {
        const range = { startUtc: iso(Date.parse(fullDay.startUtc) + 2 * 60 * 60_000), endUtc: iso(Date.parse(fullDay.startUtc) + 3 * 60 * 60_000) };
        const response = await client.request('POST', '/v1/bookings', payload(fullDay.roomId, users[11]!.userId, range));
        expectConflict(response, users, [{ startUtc: fullDay.startUtc, endUtc: fullDay.endUtc }]);
        return `409 application/problem+json; occupied window ${fullDay.startUtc} → ${fullDay.endUtc}; identity absent.`;
      });
      await step(24, 'Overlap with midnight-crossing Day 2 returns that slot window without identity.', async () => {
        const slot = midnight.slots[1]!;
        const range = { startUtc: iso(Date.parse(slot.startUtc) + 30 * 60_000), endUtc: iso(Date.parse(slot.startUtc) + 2 * 60 * 60_000) };
        const response = await client.request('POST', '/v1/bookings', payload(midnight.roomId, users[12]!.userId, range));
        expectConflict(response, users, [{ startUtc: slot.startUtc, endUtc: slot.endUtc }]);
        return `409; occupied Day 2 window ${slot.startUtc} → ${slot.endUtc}; identity absent.`;
      });
      await step(25, 'Fifteen-minute overlap on a multi-day middle day returns the full-day occupied window.', async () => {
        const slot = multiDay.slots[1]!;
        const range = { startUtc: iso(Date.parse(slot.startUtc) + 12 * 60 * 60_000), endUtc: iso(Date.parse(slot.startUtc) + 12 * 60 * 60_000 + QUARTER_HOUR_MS) };
        const response = await client.request('POST', '/v1/bookings', payload(multiDay.roomId, users[13]!.userId, range));
        expectConflict(response, users, [{ startUtc: slot.startUtc, endUtc: slot.endUtc }]);
        return `409; middle-day occupied window ${slot.startUtc} → ${slot.endUtc}; identity absent.`;
      });

      const secondDayRange = {
        startUtc: iso(Date.parse(fullDay.startUtc) + DAY_MS + 5 * 60 * 60_000),
        endUtc: iso(Date.parse(fullDay.startUtc) + DAY_MS + 6 * 60 * 60_000),
      };
      const secondWindow = await createBooking(client, api.tracker, fullDayPlan.rooms[0]!, users[0]!, secondDayRange);
      await step(26, 'Setup POST creates the second occupied window on the following day.', async () => {
        expect(secondWindow.response.status).toBe(201);
        return `201; second window ${secondDayRange.startUtc} → ${secondDayRange.endUtc}; booking ${secondWindow.booking.bookingId}.`;
      });
      await step(27, 'Cross-day overlapping POST returns both occupied windows in order without identity.', async () => {
        const range = {
          startUtc: iso(Date.parse(fullDay.startUtc) + 6 * 60 * 60_000),
          endUtc: iso(Date.parse(secondDayRange.startUtc) + 2 * 60 * 60_000),
        };
        const response = await client.request('POST', '/v1/bookings', payload(fullDay.roomId, users[14]!.userId, range));
        const problem = expectConflict(response, users, [
          { startUtc: fullDay.startUtc, endUtc: fullDay.endUtc },
          secondDayRange,
        ]);
        expect(problem.conflicts).toHaveLength(2);
        return `409; exactly 2 occupied windows returned across both UTC days; identity absent.`;
      });

      await step(28, 'Full cancellation of an InProgress parent is rejected with 400 ProblemDetails.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${fixtures.inProgress.bookingId}`);
        const problem = expectProblem(response, 400, 'Bad Request');
        expect(problem.detail).toContain('cannot be cancelled because it has already started');
        return `400 application/problem+json; ${problem.detail}`;
      });
      await step(29, 'Cancellation of the already-started slot is rejected with 400 ProblemDetails.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${fixtures.inProgress.bookingId}/slots/${fixtures.inProgress.slots[1]!.bookingSlotId}`);
        const problem = expectProblem(response, 400, 'Bad Request');
        expect(problem.detail).toContain('cannot be cancelled because it has already started');
        return `400 application/problem+json; started-slot cancellation rejected.`;
      });
      await step(30, 'Cancellation of an unstarted future slot on an InProgress booking returns empty 204.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${fixtures.inProgress.bookingId}/slots/${fixtures.inProgress.slots[2]!.bookingSlotId}`);
        expect(response.status).toBe(204);
        expect(response.body).toBe('');
        return `204; body length ${response.body.length}.`;
      });
      await step(31, 'Follow-up GET preserves InProgress parent and projects future slot as Cancelled.', async () => {
        const body = readJson<BookingResponse>(await client.request('GET', `/v1/bookings/${fixtures.inProgress.bookingId}`), 200);
        expect(body.status).toBe('InProgress');
        expect(body.slots.map((slot) => slot.status)).toEqual(['Past', 'InProgress', 'Cancelled', 'Upcoming']);
        return '200; parent InProgress; slots [Past, InProgress, Cancelled, Upcoming].';
      });
      await step(32, 'Upcoming full-parent cancellation returns empty 204.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${single.booking.bookingId}`);
        expect(response.status).toBe(204);
        expect(response.body).toBe('');
        return `204; body length ${response.body.length}.`;
      });
      await step(33, 'Repeated full-parent cancellation returns 409 with empty conflicts and no identity.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${single.booking.bookingId}`);
        const problem = expectProblem(response, 409, 'Conflict');
        expect(problem.detail).toContain('has already been cancelled');
        expect(problem.conflicts).toEqual([]);
        expectPrivacy(response.body, users);
        return `409; already-cancelled detail; conflicts=[]; identity absent.`;
      });
      await step(34, 'First of two slots cancels with empty 204 while one active slot remains.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${twoDay.booking.bookingId}/slots/${twoDay.booking.slots[0]!.bookingSlotId}`);
        expect(response.status).toBe(204);
        expect(response.body).toBe('');
        const parent = await api.booking(twoDay.booking.bookingId);
        expect(parent.status).toBe('Upcoming');
        expect(parent.slots.map((slot) => slot.status)).toEqual(['Cancelled', 'Upcoming']);
        return '204; 1 active slot remains; parent stays Upcoming.';
      });
      await step(35, 'Last remaining slot cancellation returns empty 204 and auto-cancels the parent.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${twoDay.booking.bookingId}/slots/${twoDay.booking.slots[1]!.bookingSlotId}`);
        expect(response.status).toBe(204);
        expect(response.body).toBe('');
        expect((await api.booking(twoDay.booking.bookingId)).status).toBe('Cancelled');
        return '204; 0 active slots remain; parent auto-cancelled.';
      });
      await step(36, 'Follow-up GET confirms Cancelled parent and both Cancelled slots.', async () => {
        const body = readJson<BookingResponse>(await client.request('GET', `/v1/bookings/${twoDay.booking.bookingId}`), 200);
        expect(body.status).toBe('Cancelled');
        expect(body.slots.map((slot) => slot.status)).toEqual(['Cancelled', 'Cancelled']);
        return '200; parent Cancelled; both slots Cancelled.';
      });
      await step(37, 'Deleting the rolled-up parent returns 409 without identity.', async () => {
        const response = await client.request('DELETE', `/v1/bookings/${twoDay.booking.bookingId}`);
        const problem = expectProblem(response, 409, 'Conflict');
        expect(problem.detail).toContain('has already been cancelled');
        expect(problem.conflicts).toEqual([]);
        expectPrivacy(response.body, users);
        return '409; rolled-up parent already cancelled; conflicts=[]; identity absent.';
      });

      const validationSelection = await UtcWindowFinder.isolatedWindow(api, 60);
      const validationRoom = validationSelection.rooms[0]!;
      const validationRange = validationSelection.range;
      await step(38, '+00:00 timestamps are rejected with 400 request validation ProblemDetails.', async () => {
        const response = await client.request('POST', '/v1/bookings', {
          roomId: validationRoom.roomId,
          userId: users[2]!.userId,
          startUtc: validationRange.startUtc.replace('Z', '+00:00'),
          endUtc: validationRange.endUtc.replace('Z', '+00:00'),
        });
        const problem = expectProblem(response, 400, 'Bad Request');
        expect(problem.errors).toBeDefined();
        expect(JSON.stringify(problem.errors)).toContain("Expected a UTC timestamp string ending in 'Z'.");
        return '400; errors.$.startUtc requires a trailing-Z UTC timestamp.';
      });
      await step(39, 'Off-grid :07 timestamps are rejected with the 15-minute-grid 400 detail.', async () => {
        const range = offsetRange(validationRange, 7 * 60_000);
        const response = await client.request('POST', '/v1/bookings', payload(validationRoom.roomId, users[2]!.userId, range));
        const problem = expectProblem(response, 400, 'Bad Request');
        expect(problem.detail).toBe('startUtc and endUtc must use 15-minute clock increments (:00, :15, :30, or :45) with zero seconds and fractional seconds.');
        return `400; ${problem.detail}`;
      });
      await step(40, 'A ten-minute booking is rejected with the minimum-duration 400 detail.', async () => {
        const range = { startUtc: validationRange.startUtc, endUtc: iso(Date.parse(validationRange.startUtc) + 10 * 60_000) };
        const response = await client.request('POST', '/v1/bookings', payload(validationRoom.roomId, users[2]!.userId, range));
        const problem = expectProblem(response, 400, 'Bad Request');
        expect(problem.detail).toBe('A booking must be at least 15 minutes.');
        return `400; ${problem.detail}`;
      });
      await step(41, 'A booking longer than 14 days is rejected with the maximum-duration 400 detail.', async () => {
        const range = { startUtc: validationRange.startUtc, endUtc: iso(Date.parse(validationRange.startUtc) + 14 * DAY_MS + QUARTER_HOUR_MS) };
        const response = await client.request('POST', '/v1/bookings', payload(validationRoom.roomId, users[2]!.userId, range));
        const problem = expectProblem(response, 400, 'Bad Request');
        expect(problem.detail).toBe('A booking cannot exceed 14 days. Create a separate booking for the remaining time.');
        return `400; ${problem.detail}`;
      });
      await step(42, 'A past startUtc is rejected with the strictly-future 400 detail.', async () => {
        const start = Math.floor((Date.now() - 2 * 60 * 60_000) / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
        const range = { startUtc: iso(start), endUtc: iso(start + 60 * 60_000) };
        const response = await client.request('POST', '/v1/bookings', payload(validationRoom.roomId, users[2]!.userId, range));
        const problem = expectProblem(response, 400, 'Bad Request');
        expect(problem.detail).toBe('startUtc must be strictly later than the current UTC time.');
        return `400; ${problem.detail}`;
      });
      await step(43, 'An unknown room returns 404 Not Found ProblemDetails.', async () => {
        const roomId = '10000000-0000-0000-0000-00000000ffff';
        const response = await client.request('POST', '/v1/bookings', payload(roomId, users[2]!.userId, validationRange));
        const problem = expectProblem(response, 404, 'Not Found');
        expect(problem.detail).toBe(`Room '${roomId}' was not found.`);
        return `404; ${problem.detail}`;
      });
      await step(44, 'An unknown active user returns 404 Not Found ProblemDetails.', async () => {
        const userId = '20000000-0000-0000-0000-00000000ffff';
        const response = await client.request('POST', '/v1/bookings', payload(validationRoom.roomId, userId, validationRange));
        const problem = expectProblem(response, 404, 'Not Found');
        expect(problem.detail).toBe(`Active user '${userId}' was not found.`);
        return `404; ${problem.detail}`;
      });
      await step(45, 'An unknown booking ID returns 404 Not Found ProblemDetails.', async () => {
        const bookingId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
        const response = await client.request('GET', `/v1/bookings/${bookingId}`);
        const problem = expectProblem(response, 404, 'Not Found');
        expect(problem.detail).toBe(`Booking '${bookingId}' was not found.`);
        return `404; ${problem.detail}`;
      });

      const burstSelection = await UtcWindowFinder.isolatedWindow(api, 120);
      const burstRoom = burstSelection.rooms[0]!;
      const burstStart = Date.parse(burstSelection.range.startUtc);
      const burstRequests = Array.from({ length: 100 }, (_, index) => {
        const offset = index % 4 * QUARTER_HOUR_MS;
        return {
          requestIndex: index,
          method: 'POST' as const,
          path: '/v1/bookings',
          body: payload(burstRoom.roomId, users[index % users.length]!.userId, {
            startUtc: iso(burstStart + offset),
            endUtc: iso(burstStart + offset + 75 * 60_000),
          }),
        };
      });
      const burstResults = await client.wave(burstRequests);
      trackWinners(burstResults, api.tracker);
      await step(46, '100 overlapping browser POSTs return exactly 1×201 and 99×409 with no faults or identity leaks.', async () => {
        expectComplete(burstResults, 100);
        expectExactStatusTally(burstResults.map((result) => result.status!), { 201: 1, 409: 99 });
        expectNoDeadlockEvidence(burstResults.map((result) => `${result.body}\n${result.error ?? ''}`));
        for (const result of burstResults.filter((candidate) => candidate.status === 409)) {
          expectConflict(result, users);
        }
        const active = (await api.activeBookings()).filter((booking) => booking.roomId === burstRoom.roomId && booking.status !== 'Cancelled');
        const winners = burstResults.filter((result) => result.status === 201).map((result) => JSON.parse(result.body) as BookingResponse);
        for (const winner of winners) {
          expect(active.some((booking) => booking.bookingId === winner.bookingId)).toBe(true);
        }
        return '{201: 1, 409: 99}; 500=0; transport faults=0; all 99 conflicts non-empty and privacy-safe.';
      });

      const differentRooms = await UtcWindowFinder.isolatedWindow(api, 60, 2);
      const differentResults = await client.wave(differentRooms.rooms.map((room, index) => ({
        requestIndex: index,
        method: 'POST' as const,
        path: '/v1/bookings',
        body: payload(room.roomId, users[index + 1]!.userId, differentRooms.range),
      })));
      trackWinners(differentResults, api.tracker);
      await step(47, 'Different rooms accept two simultaneous POSTs for the identical window.', async () => {
        expectComplete(differentResults, 2);
        expectExactStatusTally(differentResults.map((result) => result.status!), { 201: 2 });
        return '{201: 2}; 409=0; 500=0; room-scoped isolation preserved.';
      });

      const adjacent = await UtcWindowFinder.isolatedWindow(api, 120);
      const adjacentStart = Date.parse(adjacent.range.startUtc);
      const adjacentRanges = [
        { startUtc: iso(adjacentStart), endUtc: iso(adjacentStart + 60 * 60_000) },
        { startUtc: iso(adjacentStart + 60 * 60_000), endUtc: iso(adjacentStart + 120 * 60_000) },
      ];
      const adjacentResults = await client.wave(adjacentRanges.map((range, index) => ({
        requestIndex: index,
        method: 'POST' as const,
        path: '/v1/bookings',
        body: payload(adjacent.rooms[0]!.roomId, users[index + 3]!.userId, range),
      })));
      trackWinners(adjacentResults, api.tracker);
      await step(48, 'Adjacent same-room half-open windows both return 201 without a boundary conflict.', async () => {
        expectComplete(adjacentResults, 2);
        expectExactStatusTally(adjacentResults.map((result) => result.status!), { 201: 2 });
        return '{201: 2}; 409=0; 500=0; adjacent half-open windows both persisted.';
      });

      const duplicateSelection = await UtcWindowFinder.isolatedWindow(api, 60);
      const duplicate = await createBooking(client, api.tracker, duplicateSelection.rooms[0]!, users[5]!, duplicateSelection.range);
      await step(49, 'Setup POST for duplicate parent DELETE returns 201 and a Location.', async () => {
        expect(duplicate.response.status).toBe(201);
        expect(duplicate.response.headers['location']).toBe(`/v1/bookings/${duplicate.booking.bookingId}`);
        return `201; duplicate-DELETE target ${duplicate.booking.bookingId} created.`;
      });
      const duplicateDeletes = await client.wave(Array.from({ length: 2 }, (_, index) => ({
        requestIndex: index,
        method: 'DELETE' as const,
        path: `/v1/bookings/${duplicate.booking.bookingId}`,
      })));
      await step(50, 'Two simultaneous duplicate parent DELETEs return exactly 1×204 and 1×409.', async () => {
        expectComplete(duplicateDeletes, 2);
        expectExactStatusTally(duplicateDeletes.map((result) => result.status!), { 204: 1, 409: 1 });
        expect(duplicateDeletes.find((result) => result.status === 204)?.body).toBe('');
        const conflict = duplicateDeletes.find((result) => result.status === 409)!;
        const problem = expectProblem(conflict, 409, 'Conflict');
        expect(problem.conflicts).toEqual([]);
        expectPrivacy(conflict.body, users);
        return '{204: 1, 409: 1}; 500=0; transport faults=0; 204 body empty; 409 conflicts=[] and identity absent.';
      });

      expect(observations).toHaveLength(50);
      await test.info().attach('frontend-verification-observations.json', {
        contentType: 'application/json',
        body: JSON.stringify(observations, null, 2),
      });
    } finally {
      fixtures.cleanup();
    }
  });
});

/** Parses an expected JSON response after checking transport and status. Inputs: browser response and status. Output: parsed body. */
function readJson<T>(response: BrowserVerificationResponse, status: number): T {
  expect(response.error).toBeNull();
  expect(response.status, `HTTP ${response.status}: ${response.body}`).toBe(status);
  return JSON.parse(response.body) as T;
}

/** Creates and immediately tracks a browser booking fixture. Inputs: client, tracker, room, user, range. Output: response and booking. */
async function createBooking(
  client: BrowserVerificationClient,
  tracker: BookingTracker,
  room: RoomResponse,
  user: UserResponse,
  range: UtcInterval,
): Promise<{ response: BrowserVerificationResponse; booking: BookingResponse }> {
  const response = await client.request('POST', '/v1/bookings', payload(room.roomId, user.userId, range));
  const booking = readJson<BookingResponse>(response, 201);
  tracker.track(booking.bookingId);
  return { response, booking };
}

/** Selects an isolated room/range and binds a user for fixture creation. Inputs: API, user, duration, optional start time. Output: createBooking arguments. */
async function fixtureArguments(
  api: Parameters<typeof UtcWindowFinder.isolatedWindow>[0],
  user: UserResponse,
  durationMinutes: number,
  startTimeUtc: string,
): Promise<[RoomResponse, UserResponse, UtcInterval]> {
  const selection = await UtcWindowFinder.isolatedWindow(api, durationMinutes, 1, startTimeUtc);
  return [selection.rooms[0]!, user, selection.range];
}

/** Builds a create-booking JSON contract. Inputs: room ID, user ID, UTC range. Output: API request object. */
function payload(roomId: string, userId: string, range: UtcInterval): { roomId: string; userId: string; startUtc: string; endUtc: string } {
  return { roomId, userId, startUtc: range.startUtc, endUtc: range.endUtc };
}

/** Asserts a privacy-safe non-empty occupancy conflict and optional exact windows. Inputs: response, users, windows. Output: parsed ProblemDetails. */
function expectConflict(
  response: BrowserVerificationResponse,
  users: readonly UserResponse[],
  expectedWindows?: readonly UtcInterval[],
): ProblemDetails {
  expect(response.headers['content-type'] ?? '').toContain('application/problem+json');
  const problem = readJson<ProblemDetails>(response, 409);
  expect(problem.title).toBe('Conflict');
  expect(problem.detail).toBe('The requested booking overlaps one or more occupied time windows.');
  expect(problem.conflicts?.length).toBeGreaterThan(0);
  for (const conflict of problem.conflicts ?? []) {
    expect(Object.keys(conflict).sort()).toEqual(['endUtc', 'startUtc']);
  }
  for (const expected of expectedWindows ?? []) {
    expect(problem.conflicts).toContainEqual(expected);
  }
  expectPrivacy(response.body, users);
  return problem;
}

/** Asserts the common RFC 7807 status and title. Inputs: response, expected status/title. Output: parsed ProblemDetails. */
function expectProblem(response: BrowserVerificationResponse, status: number, title: string): ProblemDetails {
  const problem = readJson<ProblemDetails>(response, status);
  expect(problem.status).toBe(status);
  expect(problem.title).toBe(title);
  expect(problem.detail).toBeTruthy();
  return problem;
}

/** Scans response text for all participant identity fields and values. Inputs: raw text and users. Output: assertions only. */
function expectPrivacy(text: string, users: readonly UserResponse[]): void {
  for (const forbidden of ['bookedByUserId', 'bookedByUserName', ...users.flatMap((user) => [user.userId, user.name])]) {
    expect(text).not.toContain(forbidden);
  }
}

/** Requires all indexed browser requests to complete without transport errors. Inputs: results and exact count. Output: assertions only. */
function expectComplete(results: readonly BrowserVerificationResponse[], count: number): void {
  expect(results).toHaveLength(count);
  expect(results.map((result) => result.requestIndex)).toEqual(Array.from({ length: count }, (_, index) => index));
  expect(results.filter((result) => result.status === null || result.error !== null)).toEqual([]);
  expect(results.filter((result) => result.status === 500)).toEqual([]);
}

/** Tracks every successful wave creation before subsequent assertions. Inputs: browser results and tracker. Output: registered winner IDs. */
function trackWinners(results: readonly BrowserVerificationResponse[], tracker: BookingTracker): void {
  for (const result of results.filter((candidate) => candidate.status === 201)) {
    tracker.track((JSON.parse(result.body) as BookingResponse).bookingId);
  }
}

/** Asserts parent booking startUtc ordering. Inputs: bookings and direction. Output: assertions only. */
function expectSorted(bookings: readonly BookingResponse[], direction: 'ascending' | 'descending'): void {
  const starts = bookings.map((booking) => Date.parse(booking.startUtc));
  const sorted = [...starts].sort((left, right) => direction === 'ascending' ? left - right : right - left);
  expect(starts).toEqual(sorted);
}

/** Formats an epoch with minute precision and trailing Z. Inputs: milliseconds. Output: API-compatible UTC string. */
function iso(value: number): string {
  return new Date(value).toISOString().replace(/:\d{2}\.\d{3}Z$/, ':00Z');
}

/** Offsets both UTC bounds while preserving their duration. Inputs: range and milliseconds. Output: shifted interval. */
function offsetRange(range: UtcInterval, offsetMs: number): UtcInterval {
  return { startUtc: iso(Date.parse(range.startUtc) + offsetMs), endUtc: iso(Date.parse(range.endUtc) + offsetMs) };
}

/** Adds whole UTC days to a YYYY-MM-DD date. Inputs: date and day count. Output: shifted YYYY-MM-DD date. */
function addDays(dateUtc: string, days: number): string {
  return new Date(Date.parse(`${dateUtc}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
