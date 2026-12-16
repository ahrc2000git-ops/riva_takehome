// Defines the lifecycle states derived for bookings and booking slots.
namespace RivaBookingService.Models;

public enum BookingStatus
{
    Upcoming,
    InProgress,
    Past,
    Cancelled
}
