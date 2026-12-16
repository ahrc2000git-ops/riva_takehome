// File: PagedResponse.cs
// Defines the reusable JSON envelope for a page of API items and its pagination metadata.

namespace RivaBookingService.Models.Dtos;

public sealed class PagedResponse<T>
{
    public IReadOnlyList<T> Items { get; init; } = Array.Empty<T>();

    public int Page { get; init; }

    public int PageSize { get; init; }

    public int TotalCount { get; init; }

    public int TotalPages { get; init; }
}
