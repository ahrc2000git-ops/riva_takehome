// Half-open UTC interval shared by availability, reservation prefill, and next-window search.
export interface UtcInterval {
  startUtc: string;
  endUtc: string;
}
