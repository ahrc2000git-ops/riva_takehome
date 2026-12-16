// File: TestTimestamps.cs
// Shared UTC timestamp factory used across BookingServiceTest suites to avoid duplicated test helpers.

namespace BookingServiceTest;

internal static class TestTimestamps
{
    /// <summary>
    /// Creates an unambiguous UTC DateTimeOffset with zero seconds and zero offset.
    /// </summary>
    /// <param name="year">Calendar year.</param>
    /// <param name="month">Calendar month (1-12).</param>
    /// <param name="day">Calendar day of month.</param>
    /// <param name="hour">UTC hour (0-23).</param>
    /// <param name="minute">UTC minute (0-59).</param>
    /// <returns>UTC DateTimeOffset for the specified date and time.</returns>
    public static DateTimeOffset Utc(int year, int month, int day, int hour, int minute) =>
        new(year, month, day, hour, minute, 0, TimeSpan.Zero);
}
