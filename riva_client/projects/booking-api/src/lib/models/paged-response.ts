// Generic JSON envelope returned by paginated Riva Booking API endpoints.

export interface PagedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}
