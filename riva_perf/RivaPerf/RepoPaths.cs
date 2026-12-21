// File: RepoPaths.cs
// Locates the repository root (the folder holding RivaBooking.sln) so the harness can launch the API project and write reports.
namespace RivaPerf;

public static class RepoPaths
{
    /// <summary>
    /// Walks up from the current directory and the executable's directory until RivaBooking.sln is found.
    /// </summary>
    /// <returns>The absolute repository root; throws InvalidOperationException when it cannot be found.</returns>
    public static string FindRoot()
    {
        foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
        {
            for (var directory = new DirectoryInfo(start); directory is not null; directory = directory.Parent)
            {
                if (File.Exists(Path.Combine(directory.FullName, "RivaBooking.sln")))
                {
                    return directory.FullName;
                }
            }
        }

        throw new InvalidOperationException("Could not find RivaBooking.sln above the current or executable directory.");
    }
}
