// Input values for one direct timeline click or drag proposal.
export interface TimelineSelectionInput {
  roomId: string;
  dateUtc: string;
  nowUtc: string;
  anchorUtc: string;
  releaseUtc: string;
  occupied: Array<{ startUtc: string; endUtc: string }>;
}
