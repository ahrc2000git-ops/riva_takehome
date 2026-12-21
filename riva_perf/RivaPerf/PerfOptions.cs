// File: PerfOptions.cs
// Parses the few command-line knobs of the performance harness (load duration, concurrency, dataset size).
namespace RivaPerf;

public sealed class PerfOptions
{
    public int DurationSeconds { get; private init; } = 15;

    public int WarmupSeconds { get; private init; } = 3;

    public int Concurrency { get; private init; } = 16;

    public int Rooms { get; private init; } = 200;

    public int BookingsPerRoom { get; private init; } = 500;

    public int Users { get; private init; } = 1000;

    public int ApiPort { get; private init; } = 5199;

    /// <summary>
    /// Builds options from "--name value" pairs, keeping defaults for anything not supplied.
    /// </summary>
    /// <param name="args">Raw command-line arguments.</param>
    /// <returns>Validated options; throws ArgumentException for unknown names or non-positive values.</returns>
    public static PerfOptions Parse(string[] args)
    {
        var values = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        for (var index = 0; index < args.Length; index += 2)
        {
            if (!args[index].StartsWith("--", StringComparison.Ordinal) || index + 1 >= args.Length
                || !int.TryParse(args[index + 1], out var value) || value <= 0)
            {
                throw new ArgumentException($"Expected '--name <positive integer>' but got '{string.Join(' ', args.Skip(index))}'.");
            }

            values[args[index][2..]] = value;
        }

        var defaults = new PerfOptions();
        var options = new PerfOptions
        {
            DurationSeconds = Take(values, "duration", defaults.DurationSeconds),
            WarmupSeconds = Take(values, "warmup", defaults.WarmupSeconds),
            Concurrency = Take(values, "concurrency", defaults.Concurrency),
            Rooms = Take(values, "rooms", defaults.Rooms),
            BookingsPerRoom = Take(values, "bookings-per-room", defaults.BookingsPerRoom),
            Users = Take(values, "users", defaults.Users),
            ApiPort = Take(values, "port", defaults.ApiPort)
        };

        if (values.Count > 0)
        {
            throw new ArgumentException($"Unknown option(s): {string.Join(", ", values.Keys.Select(key => "--" + key))}.");
        }

        return options;
    }

    /// <summary>
    /// Removes and returns one named value, or the default when it was not supplied.
    /// </summary>
    /// <param name="values">Remaining parsed values; consumed entries are removed so leftovers can be reported.</param>
    /// <param name="name">Option name without the leading dashes.</param>
    /// <param name="fallback">Default value.</param>
    /// <returns>The supplied or default value.</returns>
    private static int Take(Dictionary<string, int> values, string name, int fallback) =>
        values.Remove(name, out var value) ? value : fallback;
}
