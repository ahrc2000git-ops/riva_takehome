// Scenario A: both Angular shells boot from the same real five-room/fifteen-user API responses without hardcoded extras.
import { expect, test } from '../support/fixtures';
import type { RoomResponse } from '../support/contracts/room-response';
import type { UserResponse } from '../support/contracts/user-response';

/** Asserts exact native Active User options. Inputs: page locator API URL and users. Output: exact ID/value/name arrays. */
async function expectUsers(page: import('@playwright/test').Page, users: UserResponse[]): Promise<void> {
  const select = page.getByRole('combobox', { name: 'Active User', exact: true });
  await expect(select.locator('option')).toHaveCount(users.length);
  const options = await select.locator('option').evaluateAll((elements) => elements.map((element) => ({
    value: (element as HTMLOptionElement).value,
    name: element.textContent?.trim(),
  })));
  expect(options).toEqual(users.map((user) => ({ value: user.userId, name: user.name })));
}

test.describe.serial('A. API-driven application boot', () => {
  test('Timeline and Stays render only the live API rooms and users', async ({ page, api }) => {
    const roomPage = await api.rooms();
    const users = await api.users();
    const rooms = roomPage.items;

    expect(roomPage.page).toBe(1);
    expect(roomPage.pageSize).toBe(50);
    expect(rooms).toHaveLength(5);
    expect(new Set(rooms.map((room) => room.roomId)).size).toBe(5);
    expect(new Set(rooms.map((room) => room.roomName)).size).toBe(5);
    expect(users).toHaveLength(15);
    expect(new Set(users.map((user) => user.userId)).size).toBe(15);
    expect(new Set(users.map((user) => user.name)).size).toBe(15);

    for (const baseUrl of [
      process.env['TIMELINE_BASE_URL'] ?? 'http://localhost:4200',
      process.env['STAYS_BASE_URL'] ?? 'http://localhost:4201',
    ]) {
      const roomsResponsePromise = page.waitForResponse((response) =>
        response.request().method() === 'GET' &&
        response.url() === `${process.env['API_BASE_URL'] ?? 'http://localhost:5050'}/v1/rooms?page=1&pageSize=50`);
      const usersResponsePromise = page.waitForResponse((response) =>
        response.request().method() === 'GET' &&
        response.url() === `${process.env['API_BASE_URL'] ?? 'http://localhost:5050'}/v1/users`);
      await page.goto(baseUrl);
      const roomsResponse = await roomsResponsePromise;
      const usersResponse = await usersResponsePromise;
      expect(roomsResponse.status()).toBe(200);
      expect(usersResponse.status()).toBe(200);
      expect(await roomsResponse.json()).toEqual(roomPage);
      expect(await usersResponse.json()).toEqual(users);
      await expectUsers(page, users);

      if (baseUrl === (process.env['TIMELINE_BASE_URL'] ?? 'http://localhost:4200')) {
        const rows = page.getByTestId('room-row');
        await expect(rows).toHaveCount(5);
        const rendered = await rows.evaluateAll((elements) => elements.map((element) => ({
          id: (element as HTMLElement).dataset['roomId'],
          name: element.textContent?.trim(),
        })));
        expect(rendered).toEqual(rooms.map((room: RoomResponse) => ({ id: room.roomId, name: room.roomName })));
      } else {
        for (const name of ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime']) {
          await expect(page.locator(`main [name="${name}"]`)).toHaveValue('');
        }
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const cards = await page.getByTestId('suite-card').evaluateAll((elements) => elements.map((element) => ({
          id: (element as HTMLElement).dataset['roomId'] ?? '',
          content: element.textContent ?? '',
        })));
        expect(new Set(cards.map((card) => card.id)).size).toBe(cards.length);
        for (const card of cards) {
          const room = rooms.find((candidate) => candidate.roomId === card.id);
          expect(room, `Suite card ${card.id} must come from the API rooms`).toBeDefined();
          expect(card.content).toContain(`The ${room!.roomName} Suite`);
          expect(card.content).toContain(`room: ${room!.roomName}`);
        }
      }
    }
  });
});
