// File: BookingListView.cs
// Identifies whether a booking list query selects remaining active slots or elapsed past slots.
namespace RivaBookingService.Repositories;

public enum BookingListView
{
    Active,
    Past
}
