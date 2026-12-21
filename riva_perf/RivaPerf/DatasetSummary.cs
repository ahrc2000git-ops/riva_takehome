// File: DatasetSummary.cs
// Row counts and size of the generated dataset, printed in the report so results can be read in context.
namespace RivaPerf;

public sealed class DatasetSummary
{
    public long Rooms { get; init; }

    public long Users { get; init; }

    public long Bookings { get; init; }

    public long Slots { get; init; }

    public long ActiveSlots { get; init; }

    public long CancelledBookings { get; init; }

    public string DatabaseSize { get; init; } = "";
}
