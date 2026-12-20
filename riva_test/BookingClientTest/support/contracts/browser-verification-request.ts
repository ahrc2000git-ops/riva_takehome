// Browser-originated HTTP request contract used by the frontend replica of the backend live verification matrix.
export interface BrowserVerificationRequest {
  requestIndex: number;
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  body?: unknown;
}
