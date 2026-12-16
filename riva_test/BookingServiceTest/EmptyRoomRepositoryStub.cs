// File: EmptyRoomRepositoryStub.cs
// Minimal IRoomRepository stub returning zero rooms to test RoomService empty-page totalPages calculation.

using RivaBookingService.Models;
using RivaBookingService.Repositories;

namespace BookingServiceTest;

internal sealed class EmptyRoomRepositoryStub : IRoomRepository
{
    /// <summary>
    /// Returns an empty room page with TotalCount = 0 regardless of limit and offset.
    /// </summary>
    /// <param name="limit">Requested page size.</param>
    /// <param name="offset">Requested zero-based row offset.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>An empty RoomPage with TotalCount equal to zero.</returns>
    public Task<RoomPage> GetRoomsPageAsync(int limit, long offset, CancellationToken cancellationToken = default) =>
        Task.FromResult(new RoomPage { Items = Array.Empty<Room>(), TotalCount = 0 });

    /// <summary>
    /// Always returns false because the stub represents an empty rooms table.
    /// </summary>
    /// <param name="roomId">Room identifier.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>False.</returns>
    public Task<bool> RoomExistsAsync(Guid roomId, CancellationToken cancellationToken = default) =>
        Task.FromResult(false);
}
