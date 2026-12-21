// File: Sample.cs
// One measured request: elapsed time, status code (or exception type), and response body size.
namespace RivaPerf;

public readonly record struct Sample(double Milliseconds, string Status, int Bytes);
