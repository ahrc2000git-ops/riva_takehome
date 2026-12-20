// Generic API pagination envelope used for the exact full-room-page request and browser comparison.
export interface PagedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}
