// RFC 7807 conflict payload shape used to assert raw API content and the matching visible drawer alert.
export interface ProblemDetails {
  title: string;
  detail: string;
  status?: number;
  conflicts?: Array<{ startUtc: string; endUtc: string }>;
  [key: string]: unknown;
}
