// Serializable browser fetch result with raw Playwright response headers for frontend-origin contract verification.
export interface BrowserVerificationResponse {
  requestIndex: number;
  status: number | null;
  networkStatus: number | null;
  body: string;
  headers: Record<string, string>;
  redirected: boolean;
  url: string;
  error: string | null;
}
