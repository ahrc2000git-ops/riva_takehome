// Scenario C: native past restrictions, live availability omission, multi-day UI booking, and slot-then-parent cancellation.
import { expect, test } from '../support/fixtures';
import { StaysPage } from '../support/stays-page';
import { UtcWindowFinder } from '../support/utc-window-finder';

const QUARTER_HOUR_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

test.describe.serial('C. Riva Stays multi-day lifecycle', () => {
  test('blank native controls, live occupied-room omission, Reserve, Drop This Night, and Cancel Entire Stay', async ({ page, api }) => {
    const [creator, fixtureUser] = await api.users();
    const stays = new StaysPage(page);
    await stays.goto();
    await stays.selectUser(creator!);

    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
    for (const name of ['checkInDate', 'checkOutDate']) {
      const input = page.locator(`main [name="${name}"]`);
      await expect(input).toHaveAttribute('min', today);
      await input.fill(yesterday);
      await input.dispatchEvent('change');
      expect(await input.evaluate((element) => {
        const date = element as HTMLInputElement;
        return date.validity.rangeUnderflow && !date.validity.valid;
      })).toBe(true);
    }

    await page.locator('main [name="checkInDate"]').fill(today);
    await page.locator('main [name="checkInDate"]').dispatchEvent('change');
    const elapsed = new Date(Math.floor(now.getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS);
    const nextEligible = new Date(elapsed.getTime() + QUARTER_HOUR_MS);
    const elapsedValue = elapsed.toISOString().slice(11, 16);
    const nextValue = nextEligible.toISOString().slice(11, 16);
    await expect(page.locator(`main [name="checkInTime"] option[value="${elapsedValue}"]`)).toBeDisabled();
    await expect(page.locator(`main [name="checkInTime"] option[value="${nextValue}"]`)).toBeEnabled();

    // Three 24-hour days produce at least three observable API day slots, including after one night is dropped.
    const selection = await UtcWindowFinder.isolatedWindow(api, 3 * 24 * 60, 2);
    const occupiedRoom = selection.rooms[0]!;
    const targetRoom = selection.rooms[1]!;
    const range = selection.range;
    const fixture = await api.createOccupancyFixture(occupiedRoom.roomId, fixtureUser!.userId, range);
    expect(fixture.roomId).toBe(occupiedRoom.roomId);
    await stays.refresh();
    await stays.setRange(range);

    await expect(stays.suiteCard(targetRoom)).toBeVisible();
    await expect(stays.suiteCard(occupiedRoom)).toHaveCount(0);
    await expect(page.getByTestId('suite-card').first()).toBeVisible();
    await expect(stays.suiteCard(targetRoom).getByTestId('open-window')).toHaveText(
      `${range.startUtc} → ${range.endUtc}`,
    );

    await stays.openReserve(targetRoom, range);
    const createResponse = await stays.reserve();
    const created = await api.captureUiCreation(createResponse);
    const bookingId = created.bookingId;
    const persisted = await api.booking(bookingId);
    expect(persisted).toMatchObject({
      bookingId,
      roomId: targetRoom.roomId,
      bookedByUserId: creator!.userId,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
      status: 'Upcoming',
    });
    expect(persisted.slots.length).toBeGreaterThanOrEqual(3);
    expect(persisted.slots.every((slot) => slot.status === 'Upcoming')).toBe(true);

    await stays.openMyStays();
    const stayCard = stays.stayCard(bookingId);
    await expect(stayCard).toBeVisible();
    await expect(stayCard.getByTestId('stay-night')).toHaveCount(persisted.slots.length);
    const droppedSlot = persisted.slots[1]!;
    const dropResponse = await stays.dropNight(persisted, droppedSlot);
    expect(dropResponse.status()).toBe(204);
    await expect(stayCard.locator(`[data-slot-id="${droppedSlot.bookingSlotId}"]`)).toHaveCount(0);
    await expect(stayCard.getByTestId('stay-night')).toHaveCount(persisted.slots.length - 1);
    await expect(stayCard).toContainText('Upcoming');

    const afterDrop = await api.booking(bookingId);
    expect(afterDrop.status).toBe('Upcoming');
    expect(afterDrop.slots.find((slot) => slot.bookingSlotId === droppedSlot.bookingSlotId)?.status).toBe('Cancelled');
    expect(afterDrop.slots.filter((slot) => slot.bookingSlotId !== droppedSlot.bookingSlotId)
      .every((slot) => slot.status === 'Upcoming')).toBe(true);

    const cancelResponse = await stays.cancelEntireStay(persisted);
    expect(cancelResponse.status()).toBe(204);
    await expect(stays.stayCard(bookingId)).toHaveCount(0);
    const cancelled = await api.booking(bookingId);
    expect(cancelled.status).toBe('Cancelled');
    expect(cancelled.slots.every((slot) => slot.status === 'Cancelled')).toBe(true);
  });
});
