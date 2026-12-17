// File: BookingAuditAssertions.cs
// Shared direct-PostgreSQL parent/child retention, immutable-field, cancellation-timestamp, and unchanged-state assertions.

using RivaBookingService.Models;
using Xunit;

namespace BookingServiceTest;

/// <summary>
/// Centralizes cancellation audit comparisons used by both sequential endpoint tests and timestamp-sensitive races.
/// </summary>
internal static class BookingAuditAssertions
{
    /// <summary>
    /// Loads a required parent through the shared scope so physical deletion fails rather than becoming a null false positive.
    /// </summary>
    /// <param name="scope">Direct-SQL fixture scope connected to real PostgreSQL.</param>
    /// <param name="bookingId">Expected retained parent identifier.</param>
    /// <returns>The complete persisted parent row.</returns>
    internal static async Task<Booking> GetRequiredParentAsync(ListReadTestScope scope, Guid bookingId)
    {
        var parent = await scope.GetParentAsync(bookingId);
        Assert.NotNull(parent);
        return parent;
    }

    /// <summary>
    /// Verifies a rejected operation changed no parent identity, ownership, range, creation, cancellation, or child fields.
    /// </summary>
    /// <param name="scope">Direct-SQL fixture scope connected to real PostgreSQL.</param>
    /// <param name="beforeParent">Parent snapshot captured before the rejected operation.</param>
    /// <param name="beforeSlots">Ordered child snapshots captured before the rejected operation.</param>
    /// <returns>A task representing asynchronous direct-PostgreSQL comparisons.</returns>
    internal static async Task AssertUnchangedAsync(
        ListReadTestScope scope,
        Booking beforeParent,
        IReadOnlyList<BookingSlot> beforeSlots)
    {
        var afterParent = await GetRequiredParentAsync(scope, beforeParent.BookingId);
        AssertParentEqual(beforeParent, afterParent);
        var afterSlots = await scope.GetPersistedSlotDetailsAsync(beforeParent.BookingId);
        Assert.Equal(beforeSlots.Count, afterSlots.Length);
        for (var index = 0; index < beforeSlots.Count; index++)
        {
            AssertSlotEqual(beforeSlots[index], afterSlots[index]);
        }
    }

    /// <summary>
    /// Compares every retained audit field and requires exact final parent/child cancellation timestamps.
    /// </summary>
    /// <param name="scope">Direct-SQL fixture scope connected to real PostgreSQL.</param>
    /// <param name="beforeParent">Parent snapshot captured before the operation.</param>
    /// <param name="beforeSlots">Ordered child snapshots captured before the operation.</param>
    /// <param name="parentCancellation">Expected final parent cancellation timestamp.</param>
    /// <param name="slotCancellations">Expected final child timestamps in ascending slot order.</param>
    /// <returns>A task representing complete asynchronous audit assertions.</returns>
    internal static async Task AssertAuditAsync(
        ListReadTestScope scope,
        Booking beforeParent,
        IReadOnlyList<BookingSlot> beforeSlots,
        DateTimeOffset? parentCancellation,
        IReadOnlyList<DateTimeOffset?> slotCancellations)
    {
        var afterParent = await GetRequiredParentAsync(scope, beforeParent.BookingId);
        AssertParentAudit(beforeParent, afterParent, parentCancellation);

        var afterSlots = await scope.GetPersistedSlotDetailsAsync(beforeParent.BookingId);
        Assert.Equal(beforeSlots.Count, afterSlots.Length);
        Assert.Equal(beforeSlots.Count, slotCancellations.Count);
        for (var index = 0; index < beforeSlots.Count; index++)
        {
            AssertSlotAudit(beforeSlots[index], afterSlots[index], slotCancellations[index]);
        }
    }

    /// <summary>
    /// Compares all immutable parent fields while requiring the expected post-operation cancellation timestamp.
    /// </summary>
    /// <param name="before">Parent snapshot before the operation.</param>
    /// <param name="after">Retained parent after the operation.</param>
    /// <param name="expectedCancellation">Expected parent cancellation value.</param>
    internal static void AssertParentAudit(
        Booking before,
        Booking after,
        DateTimeOffset? expectedCancellation)
    {
        Assert.Equal(before.BookingId, after.BookingId);
        Assert.Equal(before.RoomId, after.RoomId);
        Assert.Equal(before.BookedByUserId, after.BookedByUserId);
        Assert.Equal(before.BookingStartUtc, after.BookingStartUtc);
        Assert.Equal(before.BookingEndUtc, after.BookingEndUtc);
        Assert.Equal(before.CreatedAtUtc, after.CreatedAtUtc);
        Assert.Equal(expectedCancellation, after.CancelledAtUtc);
    }

    /// <summary>
    /// Compares every persisted parent field, including cancellation when validating failed-write atomicity.
    /// </summary>
    /// <param name="expected">Expected parent snapshot.</param>
    /// <param name="actual">Actual retained parent.</param>
    internal static void AssertParentEqual(Booking expected, Booking actual) =>
        AssertParentAudit(expected, actual, expected.CancelledAtUtc);

    /// <summary>
    /// Compares all immutable child fields while requiring the expected post-operation cancellation timestamp.
    /// </summary>
    /// <param name="before">Child snapshot before the operation.</param>
    /// <param name="after">Retained child after the operation.</param>
    /// <param name="expectedCancellation">Expected child cancellation value.</param>
    internal static void AssertSlotAudit(
        BookingSlot before,
        BookingSlot after,
        DateTimeOffset? expectedCancellation)
    {
        Assert.Equal(before.BookingSlotId, after.BookingSlotId);
        Assert.Equal(before.BookingId, after.BookingId);
        Assert.Equal(before.RoomId, after.RoomId);
        Assert.Equal(before.SlotDateUtc, after.SlotDateUtc);
        Assert.Equal(before.SlotStartUtc, after.SlotStartUtc);
        Assert.Equal(before.SlotEndUtc, after.SlotEndUtc);
        Assert.Equal(expectedCancellation, after.CancelledAtUtc);
    }

    /// <summary>
    /// Compares every persisted child field, including cancellation when validating failed-write atomicity.
    /// </summary>
    /// <param name="expected">Expected child snapshot.</param>
    /// <param name="actual">Actual retained child.</param>
    internal static void AssertSlotEqual(BookingSlot expected, BookingSlot actual) =>
        AssertSlotAudit(expected, actual, expected.CancelledAtUtc);
}
