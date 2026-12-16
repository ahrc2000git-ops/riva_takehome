// File: RoomServiceTests.cs
// Unit tests for RoomService edge cases such as totalPages = 0 when the rooms table is empty.

using Microsoft.Extensions.Logging.Abstractions;
using RivaBookingService.Services;
using Xunit;

namespace BookingServiceTest;

public sealed class RoomServiceTests
{
    /// <summary>
    /// Verifies that when TotalCount is 0, RoomService returns TotalPages = 0 and an empty Items collection.
    /// </summary>
    /// <returns>A task representing the asynchronous unit test.</returns>
    [Fact]
    public async Task GetRoomsAsync_returns_zero_total_pages_when_no_rooms_exist()
    {
        var service = new RoomService(new EmptyRoomRepositoryStub(), NullLogger<RoomService>.Instance);

        var result = await service.GetRoomsAsync(page: 1, pageSize: 2, CancellationToken.None);

        Assert.Empty(result.Items);
        Assert.Equal(1, result.Page);
        Assert.Equal(2, result.PageSize);
        Assert.Equal(0, result.TotalCount);
        Assert.Equal(0, result.TotalPages);
    }
}
