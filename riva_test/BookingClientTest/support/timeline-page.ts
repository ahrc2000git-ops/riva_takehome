// Reusable Resource Timeline navigation, real pointer geometry, drawer editing, occupancy, and cancellation operations.
import { expect, type Locator, type Page, type Response } from '@playwright/test';
import type { RoomResponse } from './contracts/room-response';
import type { UserResponse } from './contracts/user-response';
import type { UtcInterval } from './contracts/utc-interval';
import { prepareResponseCapture } from './response-body-cache';

export class TimelinePage {
  /** Creates a Timeline page facade. Inputs: real Chromium page. Output: centralized live UI operations. */
  constructor(readonly page: Page) {}

  /** Navigates to the manually running Timeline. Inputs: none. Output: loaded API room rows and Active User options. */
  async goto(): Promise<void> {
    await this.page.goto(process.env['TIMELINE_BASE_URL'] ?? 'http://localhost:4200');
    await expect(this.page.getByTestId('room-row')).toHaveCount(5);
    await expect(this.activeUser().locator('option')).toHaveCount(15);
  }

  /** Selects an API user without reload. Inputs: API user DTO. Output: changed active scope and completed scoped GET. */
  async selectUser(user: UserResponse): Promise<void> {
    const select = this.activeUser();
    if (await select.inputValue() === user.userId) {
      return;
    }
    const scoped = this.page.waitForResponse((response) =>
      response.request().method() === 'GET' && response.url().endsWith(`/v1/users/${user.userId}/bookings`));
    await select.selectOption(user.userId);
    await scoped;
  }

  /** Selects a dynamic UTC date through the existing native jump control. Inputs: YYYY-MM-DD. Output: refreshed selected day. */
  async selectDate(dateUtc: string): Promise<void> {
    const occupancy = this.page.waitForResponse((response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/bookings');
    await this.page.locator('input[name="selectedDate"]').fill(dateUtc);
    await this.page.locator('input[name="selectedDate"]').dispatchEvent('change');
    await occupancy;
    await expect(this.page.locator('input[name="selectedDate"]')).toHaveValue(dateUtc);
  }

  /** Enables stable full-day geometry. Inputs: none. Output: Fit 24h selected with no transformed scroll offset. */
  async fit24Hours(): Promise<void> {
    await this.page.getByRole('button', { name: 'Fit 24h', exact: true }).click();
    await expect(this.page.getByRole('button', { name: 'Fit 24h', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }

  /** Performs a genuine pointer drag on open track space. Inputs: API room and same-day range. Output: open editable drawer. */
  async drag(room: RoomResponse, range: UtcInterval): Promise<void> {
    const track = this.track(room);
    const bounds = await track.boundingBox();
    expect(bounds, `Expected visible timeline geometry for ${room.roomName}`).not.toBeNull();
    const dayStart = Date.parse(`${range.startUtc.slice(0, 10)}T00:00:00Z`);
    const xFor = (valueUtc: string) => bounds!.x +
      (Date.parse(valueUtc) - dayStart) / (24 * 60 * 60_000) * bounds!.width;
    const y = bounds!.y + bounds!.height / 2;
    await this.page.mouse.move(xFor(range.startUtc), y);
    await this.page.mouse.down();
    await this.page.mouse.move(xFor(range.endUtc), y, { steps: 12 });
    await this.page.mouse.up();
    await expect(this.drawer()).toBeVisible();
  }

  /** Corrects or confirms drawer values only through existing native controls. Inputs: API room and exact range. Output: synchronized drawer controls. */
  async editDrawer(room: RoomResponse, range: UtcInterval): Promise<void> {
    const drawer = this.drawer();
    await drawer.locator('[name="roomId"]').selectOption(room.roomId);
    await drawer.locator('[name="startDate"]').fill(range.startUtc.slice(0, 10));
    await drawer.locator('[name="startTime"]').fill(range.startUtc.slice(11, 16));
    await drawer.locator('[name="endDate"]').fill(range.endUtc.slice(0, 10));
    await drawer.locator('[name="endTime"]').fill(range.endUtc.slice(11, 16));
    await expect(drawer.locator('[name="roomId"]')).toHaveValue(room.roomId);
    await expect(drawer.locator('[name="startTime"]')).toHaveValue(range.startUtc.slice(11, 16));
    await expect(drawer.locator('[name="endTime"]')).toHaveValue(range.endUtc.slice(11, 16));
  }

  /** Submits the drawer and captures its real POST with its observed network body. Inputs: none. Output: unmodified 201 or error response. */
  async submitDrawer(): Promise<Response> {
    const completed = await prepareResponseCapture(this.page, 'POST', '/v1/bookings');
    await this.drawer().getByRole('button', { name: 'Create booking', exact: true }).click();
    return completed();
  }

  /** Returns the exact owned single-day occupancy block. Inputs: API room/range. Output: matching live block locator. */
  ownedBlock(room: RoomResponse, range: UtcInterval): Locator {
    const label = `${range.startUtc.slice(11, 16)}–${range.endUtc.slice(11, 16)} UTC`;
    return this.track(room).getByTestId('occupancy-block').filter({ hasText: label });
  }

  /** Opens Bookings without reloading. Inputs: none. Output: selected user-scoped Bookings view. */
  async openBookings(): Promise<void> {
    await this.page.getByRole('button', { name: 'Bookings', exact: true }).click();
    await expect(this.page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible();
  }

  /** Returns to Timeline Board and waits for fresh occupancy. Inputs: none. Output: selected timeline view. */
  async openTimeline(): Promise<void> {
    const occupancy = this.page.waitForResponse((response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/bookings');
    await this.page.getByRole('button', { name: 'Timeline Board', exact: true }).click();
    await occupancy;
  }

  /** Cancels one owned single-day booking through its block and native dialog. Inputs: API room/range. Output: real DELETE response. */
  async cancelOwnedBooking(room: RoomResponse, range: UtcInterval): Promise<Response> {
    const block = this.ownedBlock(room, range);
    await expect(block).toBeVisible();
    await block.getByRole('button', { name: 'Cancel', exact: true }).click();
    const dialog = this.page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    const deleted = this.page.waitForResponse((response) =>
      response.request().method() === 'DELETE' && /\/v1\/bookings\/[0-9a-f-]+$/i.test(new URL(response.url()).pathname));
    const refreshed = this.page.waitForResponse((response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/bookings');
    await dialog.getByRole('button', { name: 'Cancel Booking', exact: true }).click();
    const response = await deleted;
    await refreshed;
    await expect(dialog).toHaveCount(0);
    return response;
  }

  /** Dismisses the non-modal drawer without another POST. Inputs: none. Output: closed drawer. */
  async closeDrawer(): Promise<void> {
    await this.drawer().getByRole('button', { name: 'Close booking drawer', exact: true }).click();
    await expect(this.drawer()).toHaveCount(0);
  }

  /** Locates one room track by its existing accessible name. Inputs: API room. Output: stable room-specific row locator. */
  track(room: RoomResponse): Locator {
    return this.page.getByRole('row', { name: `${room.roomName} UTC timeline`, exact: true });
  }

  /** Locates the shared Active User select. Inputs: none. Output: native select locator. */
  private activeUser(): Locator {
    return this.page.getByRole('combobox', { name: 'Active User', exact: true });
  }

  /** Locates a creation ProblemDetails alert inside the drawer. Inputs: none. Output: Timeline drawer-alert locator. */
  creationAlert(): Locator {
    return this.drawer().locator('.drawer-alert[role="alert"]');
  }

  /** Locates the existing slide-over. Inputs: none. Output: Create booking aside locator. */
  drawer(): Locator {
    return this.page.getByRole('complementary', { name: 'Create booking', exact: true });
  }
}
