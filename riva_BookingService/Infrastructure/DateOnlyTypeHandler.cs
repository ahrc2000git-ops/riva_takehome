// File: DateOnlyTypeHandler.cs
// Adds explicit PostgreSQL date parameter/result handling for Dapper's mapping of UTC booking-slot dates.

using System.Data;
using Dapper;
using Npgsql;
using NpgsqlTypes;

namespace RivaBookingService.Infrastructure;

public sealed class DateOnlyTypeHandler : SqlMapper.TypeHandler<DateOnly>
{
    private static int _registered;

    /// <summary>
    /// Registers this Dapper type handler once per process so DateOnly parameters and results map to PostgreSQL DATE.
    /// </summary>
    public static void EnsureRegistered()
    {
        if (Interlocked.Exchange(ref _registered, 1) == 0)
        {
            SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
        }
    }

    /// <summary>
    /// Assigns a DateOnly value as a PostgreSQL DATE parameter on Npgsql commands.
    /// </summary>
    /// <param name="parameter">ADO.NET parameter receiving the slot date.</param>
    /// <param name="value">UTC calendar date to persist.</param>
    public override void SetValue(IDbDataParameter parameter, DateOnly value)
    {
        ArgumentNullException.ThrowIfNull(parameter);

        if (parameter is not NpgsqlParameter npgsqlParameter)
        {
            throw new NotSupportedException(
                $"DateOnlyTypeHandler requires an {nameof(NpgsqlParameter)}, got '{parameter.GetType().FullName}'.");
        }

        npgsqlParameter.NpgsqlDbType = NpgsqlDbType.Date;
        npgsqlParameter.Value = value;
    }

    /// <summary>
    /// Converts PostgreSQL DATE results to the domain model's DateOnly representation.
    /// </summary>
    /// <param name="value">Database value returned for a DATE column.</param>
    /// <returns>The equivalent DateOnly value.</returns>
    public override DateOnly Parse(object value)
    {
        return value switch
        {
            DateOnly date => date,
            DateTime dateTime => DateOnly.FromDateTime(dateTime),
            _ => throw new DataException($"Cannot convert '{value?.GetType().FullName}' to DateOnly.")
        };
    }
}
