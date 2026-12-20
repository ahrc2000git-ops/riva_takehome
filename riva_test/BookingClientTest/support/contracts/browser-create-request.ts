// Index-preserving browser POST request used by real-origin booking concurrency waves.
export interface BrowserCreateRequest {
  requestIndex: number;
  roomId: string;
  userId: string;
  startUtc: string;
  endUtc: string;
}
