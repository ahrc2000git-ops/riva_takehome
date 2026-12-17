// File: BookingListFilter.cs
// Carries validated slot-view, room, user, and occupied-UTC-date predicates to the booking list repository.
namespace RivaBookingService.Repositories;

public sealed class BookingListFilter
{
    public BookingListView View { get; init; }

    public Guid? RoomId { get; init; }

    public Guid? UserId { get; init; }

    public DateOnly? DateUtc { get; init; }
}
