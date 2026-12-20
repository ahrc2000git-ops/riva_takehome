// Scenario D: Stays UI creation blocks Timeline, a raw privacy-safe 409 rejects overlap, and Timeline cancellation plus Stays Refresh reopens the suite.
import { expect, test } from '../support/fixtures';
import { expectCreationConflict, expectCreationConflictAlert } from '../support/concurrency-assertions';
import { StaysPage } from '../support/stays-page';
import { TimelinePage } from '../support/timeline-page';
import { UtcWindowFinder } from '../support/utc-window-finder';

test.describe.serial('D. Cross-app consistency and privacy-safe conflicts', () => {
  test('Stays booking blocks Timeline, overlapping POST exposes only occupied UTC windows, and explicit refresh restores availability', async ({ page, api }) => {
    const [staysCreator, timelineUser] = await api.users();
    const selection = await UtcWindowFinder.isolatedWindow(api, 120);
    const room = selection.rooms[0]!;
    const range = selection.range;
    const stays = new StaysPage(page);

    await stays.goto();
    await stays.selectUser(staysCreator!);
    await stays.setRange(range);
    await expect(stays.suiteCard(room)).toBeVisible();
    await stays.openReserve(room, range);
    const staysCreateResponse = await stays.reserve();
    const staysBooking = await api.captureUiCreation(staysCreateResponse);
    const bookingId = staysBooking.bookingId;
    expect((await api.booking(bookingId)).status).toBe('Upcoming');

    const timelinePage = await page.context().newPage();
    const timeline = new TimelinePage(timelinePage);
    await timeline.goto();
    await timeline.selectUser(staysCreator!);
    await timeline.selectDate(range.startUtc.slice(0, 10));
    await timeline.fit24Hours();
    const owned = timeline.ownedBlock(room, range);
    await expect(owned).toBeVisible();
    const occupiedStyle = await owned.getAttribute('style');
    expect(occupiedStyle).not.toBeNull();

    // Switch ownership without reload, then start a drag only on a separately verified open interval.
    await timeline.selectUser(timelineUser!);
    const anonymous = timeline.track(room).locator(
      `[data-testid="occupancy-block"][style="${occupiedStyle}"]`,
    );
    await expect(anonymous).toBeVisible();
    await expect(anonymous).toHaveText('Occupied');
    const openDragRange = await UtcWindowFinder.openWindowOnDate(
      api, room.roomId, range.startUtc.slice(0, 10), 60,
    );
    await timeline.drag(room, openDragRange);
    await timeline.editDrawer(room, range);

    const conflictResponse = await timeline.submitDrawer();
    expect(conflictResponse.status()).toBe(409);
    const rawProblem = await conflictResponse.text();
    const problem = expectCreationConflict(rawProblem, range, [staysCreator!, timelineUser!]);
    await expectCreationConflictAlert(
      timeline.creationAlert(), 'Conflicting UTC windows', problem, range, [staysCreator!, timelineUser!],
    );

    const rejectedRequest = conflictResponse.request().postDataJSON() as { userId: string };
    expect(rejectedRequest.userId).toBe(timelineUser!.userId);
    const activeAfterConflict = await api.activeBookings();
    expect(activeAfterConflict.some((booking) =>
      booking.bookedByUserId === timelineUser!.userId && booking.roomId === room.roomId &&
      booking.startUtc === range.startUtc && booking.endUtc === range.endUtc)).toBe(false);
    expect(activeAfterConflict.some((booking) => booking.bookingId === bookingId)).toBe(true);

    await timeline.closeDrawer();
    await timeline.selectUser(staysCreator!);
    const deleteResponse = await timeline.cancelOwnedBooking(room, range);
    expect(deleteResponse.status()).toBe(204);
    expect((await api.booking(bookingId)).status).toBe('Cancelled');

    await expect(stays.suiteCard(room)).toHaveCount(0);
    await stays.refresh();
    await expect(stays.suiteCard(room)).toBeVisible();
    await expect(stays.suiteCard(room).getByTestId('open-window')).toHaveText(
      `${range.startUtc} → ${range.endUtc}`,
    );
  });
});
