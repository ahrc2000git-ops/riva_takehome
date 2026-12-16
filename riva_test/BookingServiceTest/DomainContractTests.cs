// Checks the contractual model/DTO shapes and safe defaults without requiring a database.
using System.Reflection;
using System.Runtime.CompilerServices;
using RivaBookingService.Models;
using RivaBookingService.Models.Dtos;
using Xunit;

namespace BookingServiceTest;

public sealed class DomainContractTests
{
    // Domain models must be sealed and expose only the locked PascalCase, init-only properties.
    [Fact]
    public void Domain_models_have_the_required_shape()
    {
        AssertProperties<Room>(("RoomId", typeof(Guid)), ("RoomName", typeof(string)));
        AssertProperties<User>(
            ("UserId", typeof(Guid)),
            ("Name", typeof(string)),
            ("Active", typeof(bool)));
        AssertProperties<Booking>(
            ("BookingId", typeof(Guid)),
            ("RoomId", typeof(Guid)),
            ("BookedByUserId", typeof(Guid)),
            ("BookingStartUtc", typeof(DateTimeOffset)),
            ("BookingEndUtc", typeof(DateTimeOffset)),
            ("CreatedAtUtc", typeof(DateTimeOffset)),
            ("CancelledAtUtc", typeof(DateTimeOffset?)));
        AssertProperties<BookingSlot>(
            ("BookingSlotId", typeof(Guid)),
            ("BookingId", typeof(Guid)),
            ("RoomId", typeof(Guid)),
            ("SlotDateUtc", typeof(DateOnly)),
            ("SlotStartUtc", typeof(DateTimeOffset)),
            ("SlotEndUtc", typeof(DateTimeOffset)),
            ("CancelledAtUtc", typeof(DateTimeOffset?)));

        Assert.Null(typeof(Booking).GetProperty("Status"));
        Assert.Null(typeof(BookingSlot).GetProperty("Status"));
        Assert.Equal(
            new[] { "Upcoming", "InProgress", "Past", "Cancelled" }.Order(),
            Enum.GetNames<BookingStatus>().Order());
    }

    // DTO classes must expose the locked init-only property types without extra contract fields.
    [Fact]
    public void Dtos_have_the_required_shape()
    {
        AssertProperties<CreateBookingRequest>(
            ("RoomId", typeof(Guid)),
            ("UserId", typeof(Guid)),
            ("StartUtc", typeof(DateTimeOffset)),
            ("EndUtc", typeof(DateTimeOffset)));
        AssertProperties<BookingResponse>(
            ("BookingId", typeof(Guid)),
            ("RoomId", typeof(Guid)),
            ("RoomName", typeof(string)),
            ("BookedByUserId", typeof(Guid)),
            ("BookedByUserName", typeof(string)),
            ("StartUtc", typeof(DateTimeOffset)),
            ("EndUtc", typeof(DateTimeOffset)),
            ("CreatedAtUtc", typeof(DateTimeOffset)),
            ("Status", typeof(BookingStatus)),
            ("Slots", typeof(IReadOnlyList<BookingSlotResponse>)));
        AssertProperties<BookingSlotResponse>(
            ("BookingSlotId", typeof(Guid)),
            ("DateUtc", typeof(DateOnly)),
            ("StartUtc", typeof(DateTimeOffset)),
            ("EndUtc", typeof(DateTimeOffset)),
            ("Status", typeof(BookingStatus)));
        AssertProperties<RoomResponse>(("RoomId", typeof(Guid)), ("RoomName", typeof(string)));
        AssertProperties<UserResponse>(("UserId", typeof(Guid)), ("Name", typeof(string)));
        AssertProperties<ConflictWindowDto>(
            ("StartUtc", typeof(DateTimeOffset)),
            ("EndUtc", typeof(DateTimeOffset)));
    }

    // Default-constructed DTOs must not contain nullable string or slot-list traps.
    [Fact]
    public void Dto_defaults_are_non_null_and_cancelled_defaults_to_null()
    {
        var bookingResponse = new BookingResponse();
        var roomResponse = new RoomResponse();
        var userResponse = new UserResponse();
        var booking = new Booking();
        var slot = new BookingSlot();
        var room = new Room();
        var user = new User();

        Assert.Equal(string.Empty, bookingResponse.RoomName);
        Assert.Equal(string.Empty, bookingResponse.BookedByUserName);
        Assert.NotNull(bookingResponse.Slots);
        Assert.Empty(bookingResponse.Slots);
        Assert.Equal(string.Empty, roomResponse.RoomName);
        Assert.Equal(string.Empty, userResponse.Name);
        Assert.Equal(string.Empty, room.RoomName);
        Assert.Equal(string.Empty, user.Name);
        Assert.Null(booking.CancelledAtUtc);
        Assert.Null(slot.CancelledAtUtc);
    }

    // Conflict windows are deliberately limited to timestamps and expose no booker identity.
    [Fact]
    public void Conflict_window_contains_only_start_and_end()
    {
        AssertProperties<ConflictWindowDto>(
            ("StartUtc", typeof(DateTimeOffset)),
            ("EndUtc", typeof(DateTimeOffset)));
    }

    // Assert exact public instance properties, sealed classes, public getters, and init-only setters.
    private static void AssertProperties<T>(params (string Name, Type Type)[] expected)
    {
        var type = typeof(T);
        Assert.True(type.IsSealed, $"{type.Name} must be sealed.");

        var properties = type.GetProperties(BindingFlags.Public | BindingFlags.Instance);
        Assert.Equal(expected.Select(item => item.Name).Order(), properties.Select(property => property.Name).Order());

        foreach (var (name, propertyType) in expected)
        {
            var property = type.GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
            Assert.NotNull(property);
            Assert.Equal(propertyType, property.PropertyType);
            Assert.NotNull(property.GetMethod);
            Assert.True(property.GetMethod.IsPublic);
            Assert.NotNull(property.SetMethod);
            Assert.True(property.SetMethod.IsPublic);
            Assert.Contains(
                typeof(IsExternalInit),
                property.SetMethod.ReturnParameter.GetRequiredCustomModifiers());
        }
    }
}
