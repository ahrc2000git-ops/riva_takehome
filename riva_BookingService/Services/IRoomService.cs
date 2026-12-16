// File: IRoomService.cs
// Declares validated room pagination and public response mapping for the rooms endpoint.

using RivaBookingService.Models.Dtos;

namespace RivaBookingService.Services;

public interface IRoomService
{
    /// <summary>
    /// Validates pagination input, retrieves the requested room page, and builds its response envelope.
    /// </summary>
    /// <param name="page">One-based requested page number.</param>
    /// <param name="pageSize">Requested number of rooms per page, from 1 through 50.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous work.</param>
    /// <returns>A page of public room responses with accurate pagination metadata.</returns>
    Task<PagedResponse<RoomResponse>> GetRoomsAsync(
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);
}
