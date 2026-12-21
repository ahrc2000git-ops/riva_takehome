// File: BookingRepositoryForeignKeyTests.cs
// Real-PostgreSQL regression coverage for SQLSTATE 23503 translation and atomic booking-creation rollback.

using Dapper;
using RivaBookingService.Exceptions;
using RivaBookingService.Models;
using RivaBookingService.Repositories;
using Xunit;
using static BookingServiceTest.TestTimestamps;

namespace BookingServiceTest;

[Collection(PostgresCollection.Name)]
public sealed class BookingRepositoryForeignKeyTests
{
    private readonly BookingApiFixture _fixture;

    /// <summary>
    /// Creates repository regression tests bound to the shared real-PostgreSQL fixture.
    /// </summary>
    /// <param name="fixture">Collection-owned API factory and initialized PostgreSQL database.</param>
    public BookingRepositoryForeignKeyTests(BookingApiFixture fixture)
    {
        _fixture = fixture;
    }

    /// <summary>
    /// Verifies a missing room or user raises EntityNotFoundException naming the missing reference instead of
    /// escaping as PostgresException, and leaves neither the parent booking nor any of its child slots persisted.
    /// </summary>
    /// <param name="roomIsMissing">True to use an unknown room and seeded user; false to use a seeded room and unknown user.</param>
    /// <returns>A task representing the asynchronous missing-reference and no-partial-write test.</returns>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task CreateBookingAsync_with_missing_reference_throws_not_found_and_writes_nothing(
        bool roomIsMissing)
    {
        var bookingId = Guid.NewGuid();
        var roomId = roomIsMissing ? Guid.NewGuid() : SeedTestData.IronManId;
        var userId = roomIsMissing ? SeedTestData.AliceId : Guid.NewGuid();
        var startUtc = Utc(2026, 12, 16, 10, 0);
        var endUtc = Utc(2026, 12, 16, 11, 0);
        var booking = new Booking
        {
            BookingId = bookingId,
            RoomId = roomId,
            BookedByUserId = userId,
            BookingStartUtc = startUtc,
            BookingEndUtc = endUtc,
            CreatedAtUtc = _fixture.Factory.FakeTime.GetUtcNow(),
            CancelledAtUtc = null
        };
        BookingSlot[] slots =
        [
            new()
            {
                BookingSlotId = Guid.NewGuid(),
                BookingId = bookingId,
                RoomId = roomId,
                SlotDateUtc = DateOnly.FromDateTime(startUtc.UtcDateTime),
                SlotStartUtc = startUtc,
                SlotEndUtc = endUtc,
                CancelledAtUtc = null
            }
        ];
        IBookingRepository repository = new BookingRepository(_fixture.Postgres.DataSource);

        var before = await GetScopedRowCountsAsync(bookingId);
        Assert.Equal((0L, 0L), before);

        var exception = await Assert.ThrowsAsync<EntityNotFoundException>(
            () => repository.CreateBookingAsync(booking, slots));

        Assert.Equal(
            roomIsMissing ? $"Room '{roomId}' was not found." : $"Active user '{userId}' was not found.",
            exception.Message);
        var after = await GetScopedRowCountsAsync(bookingId);
        Assert.Equal(before, after);
        Assert.Equal((0L, 0L), after);
    }

    /// <summary>
    /// Counts only rows belonging to the supplied unique parent ID, avoiding assumptions about other shared-database tests.
    /// </summary>
    /// <param name="bookingId">Unique parent booking identifier used to scope both counts.</param>
    /// <returns>The numbers of matching parent bookings and child booking slots.</returns>
    private async Task<(long Parents, long Slots)> GetScopedRowCountsAsync(Guid bookingId)
    {
        await using var connection = await _fixture.Postgres.DataSource.OpenConnectionAsync();
        var parents = await connection.ExecuteScalarAsync<long>(
            "SELECT COUNT(*) FROM bookings WHERE booking_id = @BookingId;",
            new { BookingId = bookingId });
        var slots = await connection.ExecuteScalarAsync<long>(
            "SELECT COUNT(*) FROM booking_slots WHERE booking_id = @BookingId;",
            new { BookingId = bookingId });

        return (parents, slots);
    }
}
