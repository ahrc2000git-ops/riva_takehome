// Scenario B: real Timeline drag/create, persisted ownership, anonymous privacy, scoped lists, native cancellation, and reopening.
import { expect, test } from '../support/fixtures';
import { TimelinePage } from '../support/timeline-page';
import { UtcWindowFinder } from '../support/utc-window-finder';

test.describe.serial('B. Resource Timeline booking lifecycle', () => {
  test('drag creates, other users see only Occupied, and cancellation immediately reopens the track', async ({ page, api }) => {
    const [creator, otherUser] = await api.users();
    const selection = await UtcWindowFinder.isolatedWindow(api, 120);
    const room = selection.rooms[0]!;
    const range = selection.range;
    const timeline = new TimelinePage(page);

    await timeline.goto();
    await timeline.selectUser(creator!);
    await timeline.selectDate(range.startUtc.slice(0, 10));
    await timeline.fit24Hours();
    await timeline.drag(room, range);
    await timeline.editDrawer(room, range);
    const createResponse = await timeline.submitDrawer();
    const created = await api.captureUiCreation(createResponse);
    const bookingId = created.bookingId;

    const persisted = await api.booking(bookingId);
    expect(persisted).toMatchObject({
      bookingId,
      roomId: room.roomId,
      roomName: room.roomName,
      bookedByUserId: creator!.userId,
      bookedByUserName: creator!.name,
      startUtc: range.startUtc,
      endUtc: range.endUtc,
      status: 'Upcoming',
    });
    expect(persisted.slots).toHaveLength(1);
    expect(persisted.slots[0]).toMatchObject({
      startUtc: range.startUtc,
      endUtc: range.endUtc,
      status: 'Upcoming',
    });

    const owned = timeline.ownedBlock(room, range);
    await expect(owned).toBeVisible();
    const blockStyle = await owned.getAttribute('style');
    expect(blockStyle).not.toBeNull();

    await timeline.selectUser(otherUser!);
    const anonymous = timeline.track(room).locator(
      `[data-testid="occupancy-block"][style="${blockStyle}"]`,
    );
    await expect(anonymous).toBeVisible();
    await expect(anonymous).toHaveText('Occupied');
    await expect(anonymous).toHaveAttribute('title', 'Occupied');
    await expect(anonymous).toHaveAttribute('aria-label', 'Occupied');
    const anonymousRepresentation = await anonymous.evaluate((element) =>
      `${element.textContent ?? ''} ${element.getAttribute('title') ?? ''} ${element.getAttribute('aria-label') ?? ''}`);
    expect(anonymousRepresentation).not.toContain(creator!.userId);
    expect(anonymousRepresentation).not.toContain(creator!.name);
    await expect(anonymous.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);

    await timeline.openBookings();
    const otherUsersMatchingCards = page.locator('.booking-card')
      .filter({ hasText: room.roomName })
      .filter({ hasText: `${range.startUtc} → ${range.endUtc}` });
    await expect(otherUsersMatchingCards).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(bookingId);

    await timeline.selectUser(creator!);
    await timeline.openTimeline();
    const deleteResponse = await timeline.cancelOwnedBooking(room, range);
    expect(deleteResponse.status()).toBe(204);
    await expect(timeline.track(room).locator(
      `[data-testid="occupancy-block"][style="${blockStyle}"]`,
    )).toHaveCount(0);

    // A second real drag over the exact range proves the space is actionable again without reloading.
    await timeline.drag(room, range);
    await timeline.editDrawer(room, range);
    await expect(page.locator('output[name="proposedRange"]')).toHaveText(
      `${range.startUtc.slice(11, 16)}–${range.endUtc.slice(11, 16)} UTC`,
    );
    await timeline.closeDrawer();

    const cancelled = await api.booking(bookingId);
    expect(cancelled.status).toBe('Cancelled');
    expect(cancelled.slots.length).toBeGreaterThan(0);
    expect(cancelled.slots.every((slot) => slot.status === 'Cancelled')).toBe(true);
  });
});
