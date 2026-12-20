// Reusable Riva Stays finder, native Reserve dialog, Refresh, My Stays, and two-level cancellation operations.
import { expect, type Locator, type Page, type Response } from '@playwright/test';
import type { BookingResponse } from './contracts/booking-response';
import type { BookingSlotResponse } from './contracts/booking-slot-response';
import type { RoomResponse } from './contracts/room-response';
import type { UserResponse } from './contracts/user-response';
import type { UtcInterval } from './contracts/utc-interval';
import { prepareResponseCapture } from './response-body-cache';

export class StaysPage {
  /** Creates a Stays page facade. Inputs: real Chromium page. Output: centralized live UI operations. */
  constructor(readonly page: Page) {}

  /** Navigates to the manually running Stays app. Inputs: none. Output: API-backed shell with all four blank finder controls. */
  async goto(): Promise<void> {
    await this.page.goto(process.env['STAYS_BASE_URL'] ?? 'http://localhost:4201');
    await expect(this.activeUser().locator('option')).toHaveCount(15);
    for (const name of ['checkInDate', 'checkInTime', 'checkOutDate', 'checkOutTime']) {
      await expect(this.page.locator(`main [name="${name}"]`)).toHaveValue('');
    }
  }

  /** Selects an API user without reload. Inputs: API user DTO. Output: completed scoped My Stays GET. */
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

  /** Enters a complete range through all four native finder controls. Inputs: exact dynamic UTC interval. Output: recalculated live suite cards. */
  async setRange(range: UtcInterval): Promise<void> {
    await this.setFinderControl('checkInDate', range.startUtc.slice(0, 10));
    await this.setFinderControl('checkInTime', range.startUtc.slice(11, 16));
    await this.setFinderControl('checkOutDate', range.endUtc.slice(0, 10));
    await this.setFinderControl('checkOutTime', range.endUtc.slice(11, 16));
  }

  /** Activates explicit Refresh and waits for new real occupancy. Inputs: none. Output: retained finder values with refreshed rooms/bookings. */
  async refresh(): Promise<void> {
    const occupancy = this.page.waitForResponse((response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/v1/bookings');
    await this.page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await occupancy;
  }

  /** Returns one live suite card by API room ID. Inputs: API room DTO. Output: stable card locator. */
  suiteCard(room: RoomResponse): Locator {
    return this.page.locator(`[data-testid="suite-card"][data-room-id="${room.roomId}"]`);
  }

  /** Opens Book Stay and proves exact explicit-range prefill. Inputs: API room/range. Output: visible populated native dialog. */
  async openReserve(room: RoomResponse, range: UtcInterval): Promise<void> {
    await this.suiteCard(room).getByRole('button', { name: 'Book Stay', exact: true }).click();
    const dialog = this.reserveDialog();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[name="checkInDate"]')).toHaveValue(range.startUtc.slice(0, 10));
    await expect(dialog.locator('[name="checkInTime"]')).toHaveValue(range.startUtc.slice(11, 16));
    await expect(dialog.locator('[name="checkOutDate"]')).toHaveValue(range.endUtc.slice(0, 10));
    await expect(dialog.locator('[name="checkOutTime"]')).toHaveValue(range.endUtc.slice(11, 16));
  }

  /** Reserves through the native dialog and captures real POST with its observed network body. Inputs: none. Output: unmodified creation response. */
  async reserve(): Promise<Response> {
    const completed = await prepareResponseCapture(this.page, 'POST', '/v1/bookings');
    await this.reserveDialog().getByRole('button', { name: 'Reserve Suite', exact: true }).click();
    return completed();
  }

  /** Opens My Stays without reload. Inputs: none. Output: selected Active My Stays view. */
  async openMyStays(): Promise<void> {
    await this.page.getByRole('button', { name: 'My Stays', exact: true }).click();
    await expect(this.page.getByRole('heading', { name: 'My Stays', exact: true })).toBeVisible();
  }

  /** Returns a stay card by captured API ID. Inputs: booking GUID. Output: stable stay-card locator. */
  stayCard(bookingId: string): Locator {
    return this.page.locator(`[data-testid="stay-card"][data-booking-id="${bookingId}"]`);
  }

  /** Drops one unstarted night through the shared native dialog. Inputs: parent booking and selected API slot. Output: real slot DELETE response. */
  async dropNight(booking: BookingResponse, slot: BookingSlotResponse): Promise<Response> {
    const card = this.stayCard(booking.bookingId);
    await card.getByRole('button', { name: `Drop This Night · ${slot.dateUtc}`, exact: true }).click();
    const dialog = this.page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    const deleted = this.page.waitForResponse((response) =>
      response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname === `/v1/bookings/${booking.bookingId}/slots/${slot.bookingSlotId}`);
    await dialog.getByRole('button', { name: 'Cancel Only Selected Day', exact: true }).click();
    return deleted;
  }

  /**
   * Opens Cancel Entire Stay without submitting, allowing many dialogs to be prepared before a race.
   * Inputs: captured parent booking. Output: visible native cancellation dialog.
   */
  async openCancelEntireStay(booking: BookingResponse): Promise<void> {
    await this.stayCard(booking.bookingId).getByRole('button', { name: 'Cancel Entire Stay', exact: true }).click();
    await expect(this.cancelDialog()).toBeVisible();
  }

  /**
   * Installs the parent DELETE waiter and confirms an already-open cancellation dialog.
   * Inputs: captured parent booking and existing single-day or multi-day confirmation label. Output: real parent DELETE response with a stable body.
   */
  async confirmCancelEntireStay(
    booking: BookingResponse,
    confirmationLabel: 'Cancel Booking' | 'Cancel Entire Booking' = 'Cancel Entire Booking',
  ): Promise<Response> {
    const completed = await prepareResponseCapture(
      this.page, 'DELETE', `/v1/bookings/${booking.bookingId}`,
    );
    await this.cancelDialog().getByRole('button', { name: confirmationLabel, exact: true }).click();
    return completed();
  }

  /**
   * Cancels all remaining nights by composing the reusable open and confirm operations.
   * Inputs: captured multi-day parent booking. Output: real parent DELETE response.
   */
  async cancelEntireStay(booking: BookingResponse): Promise<Response> {
    await this.openCancelEntireStay(booking);
    return this.confirmCancelEntireStay(booking);
  }

  /** Dismisses a conflicted Reserve dialog without another POST. Inputs: none. Output: closed native dialog. */
  async dismissReserve(): Promise<void> {
    await this.reserveDialog().getByRole('button', { name: 'Keep Searching', exact: true }).click();
    await expect(this.reserveDialog()).toHaveCount(0);
  }

  /** Locates the open cancellation dialog. Inputs: none. Output: open native dialog locator. */
  cancelDialog(): Locator {
    return this.page.locator('dialog[open]');
  }

  /** Locates a cancellation ProblemDetails alert inside the open dialog. Inputs: none. Output: visible role=alert locator. */
  cancellationAlert(): Locator {
    return this.cancelDialog().getByRole('alert');
  }

  /** Locates a creation ProblemDetails alert inside the Reserve dialog. Inputs: none. Output: Stays dialog-error locator. */
  creationAlert(): Locator {
    return this.reserveDialog().locator('.dialog-error[role="alert"]');
  }

  /** Sets one outer finder input/select through native events. Inputs: control name and value. Output: synchronized control value. */
  private async setFinderControl(name: string, value: string): Promise<void> {
    const control = this.page.locator(`main [name="${name}"]`);
    if (await control.evaluate((element) => element.tagName === 'SELECT')) {
      await control.selectOption(value);
    } else {
      await control.fill(value);
      await control.dispatchEvent('change');
    }
    await expect(control).toHaveValue(value);
  }

  /** Locates the shared Active User select. Inputs: none. Output: native select locator. */
  private activeUser(): Locator {
    return this.page.getByRole('combobox', { name: 'Active User', exact: true });
  }

  /** Locates the open native Reserve dialog. Inputs: none. Output: open dialog locator. */
  reserveDialog(): Locator {
    return this.page.locator('dialog[open]');
  }
}
