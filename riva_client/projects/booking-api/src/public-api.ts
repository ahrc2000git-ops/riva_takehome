// Sole public entry point for Riva API configuration, contracts, RxJS services, helpers, and cancellation UI.

export { API_BASE_URL } from './lib/api-base-url.token';

export type { RoomResponse } from './lib/models/room-response';
export type { PagedResponse } from './lib/models/paged-response';
export type { UserResponse } from './lib/models/user-response';
export type { BookingStatus } from './lib/models/booking-status';
export type { BookingSlotResponse } from './lib/models/booking-slot-response';
export type { BookingResponse } from './lib/models/booking-response';
export type { CreateBookingRequest } from './lib/models/create-booking-request';
export type { BookingConflictWindow } from './lib/models/booking-conflict-window';
export type { ApiProblemError } from './lib/models/api-problem-error';
export type { BookingCancellationResult } from './lib/models/booking-cancellation-result';
export type { UtcDaySlotProjection } from './lib/models/utc-day-slot-projection';

export { RoomsApiService } from './lib/services/rooms-api.service';
export { UsersApiService } from './lib/services/users-api.service';
export { BookingsApiService } from './lib/services/bookings-api.service';
export { ActiveUserStoreService } from './lib/services/active-user-store.service';

export { UtcTimeHelper } from './lib/helpers/utc-time-helper';
export { BookingValidationHelper } from './lib/helpers/booking-validation-helper';
export { ProblemDetailsErrorParser } from './lib/helpers/problem-details-error-parser';

export { CancelBookingDialogComponent } from './lib/components/cancel-booking-dialog.component';
