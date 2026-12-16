// File: IRoomRepository.cs
// Declares PostgreSQL room-page retrieval and reusable room-existence lookup operations.

namespace RivaBookingService.Repositories;

public interface IRoomRepository
{
    /// <summary>
    /// Retrieves one name-ordered room page and the total number of room rows.
    /// </summary>
    /// <param name="limit">Maximum number of rows to return.</param>
    /// <param name="offset">Zero-based number of rows to skip.</param>
    /// <param name="cancellationToken">Token used to cancel database operations.</param>
    /// <returns>A domain room page with its independent total count.</returns>
    Task<RoomPage> GetRoomsPageAsync(
        int limit,
        long offset,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Determines whether a room row exists without treating an unknown identifier as an error.
    /// </summary>
    /// <param name="roomId">Room identifier to locate.</param>
    /// <param name="cancellationToken">Token used to cancel the database operation.</param>
    /// <returns>True for an existing room; otherwise false.</returns>
    Task<bool> RoomExistsAsync(Guid roomId, CancellationToken cancellationToken = default);
}
