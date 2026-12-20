// Serializable result of one real browser fetch, retaining its participant index and HTTP or transport evidence.
export interface BrowserHttpResult {
  requestIndex: number;
  operation: 'POST' | 'DELETE';
  status: number | null;
  body: string;
  error: string | null;
}
