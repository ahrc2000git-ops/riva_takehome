// Active pointer gesture used to render temporary selection feedback without hover tooltips.
export interface TimelineGesture {
  roomId: string;
  anchorUtc: string;
  releaseUtc: string;
  pointerId: number;
}
