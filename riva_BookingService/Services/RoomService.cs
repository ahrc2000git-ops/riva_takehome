// File: RoomService.cs
// Validates room pagination, calculates overflow-safe offsets and metadata, logs failures, and maps rooms to DTOs.

using RivaBookingService.Exceptions;
using RivaBookingService.Models;
using RivaBookingService.Models.Dtos;
using RivaBookingService.Repositories;

namespace RivaBookingService.Services;

public sealed class RoomService : IRoomService
{
    private readonly IRoomRepository _roomRepository;
    private readonly ILogger<RoomService> _logger;

    /// <summary>
    /// Creates a room service backed by the scoped room persistence abstraction and structured logger.
    /// </summary>
    /// <param name="roomRepository">Repository used to retrieve room pages and total counts.</param>
    /// <param name="logger">Structured logger for validation and persistence error diagnostics.</param>
    public RoomService(IRoomRepository roomRepository, ILogger<RoomService> logger)
    {
        _roomRepository = roomRepository ?? throw new ArgumentNullException(nameof(roomRepository));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>
    /// Rejects invalid pagination, retrieves the exact requested page without clamping, and creates its DTO envelope.
    /// </summary>
    /// <param name="page">One-based requested page number; must be at least 1.</param>
    /// <param name="pageSize">Requested page size; must be from 1 through 50 inclusive.</param>
    /// <param name="cancellationToken">Token used to cancel asynchronous repository work.</param>
    /// <returns>A public room page preserving the requested values and accurate total-page metadata.</returns>
    public async Task<PagedResponse<RoomResponse>> GetRoomsAsync(
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        try
        {
            if (page < 1)
            {
                throw new BookingValidationException("page must be at least 1.");
            }

            if (pageSize < 1)
            {
                throw new BookingValidationException("pageSize must be at least 1.");
            }

            if (pageSize > 50)
            {
                throw new BookingValidationException("pageSize must not exceed 50.");
            }

            var offset = (long)(page - 1) * pageSize;
            var roomPage = await _roomRepository.GetRoomsPageAsync(pageSize, offset, cancellationToken);
            var totalPages = roomPage.TotalCount == 0
                ? 0
                : (int)(((long)roomPage.TotalCount + pageSize - 1) / pageSize);

            return new PagedResponse<RoomResponse>
            {
                Items = roomPage.Items.Select(ToResponse).ToArray(),
                Page = page,
                PageSize = pageSize,
                TotalCount = roomPage.TotalCount,
                TotalPages = totalPages
            };
        }
        catch (BookingValidationException ex)
        {
            _logger.LogWarning(
                "Room pagination validation failed (page={Page}, pageSize={PageSize}): {Message}",
                page,
                pageSize,
                ex.Message);
            throw;
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Failed to retrieve room page (page={Page}, pageSize={PageSize}).",
                page,
                pageSize);
            throw;
        }
    }

    /// <summary>
    /// Maps one persistence domain room to its two-field public API representation.
    /// </summary>
    /// <param name="room">Domain room returned by the repository.</param>
    /// <returns>A response containing only the room identifier and display name.</returns>
    private static RoomResponse ToResponse(Room room) => new()
    {
        RoomId = room.RoomId,
        RoomName = room.RoomName
    };
}
