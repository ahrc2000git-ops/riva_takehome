// Structural UTC-only projection of one nonempty slice within a calendar day.

export interface UtcDaySlotProjection {
  dateUtc: string;
  startUtc: string;
  endUtc: string;
}
