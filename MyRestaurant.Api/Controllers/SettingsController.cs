using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
public class SettingsController(AppDbContext db) : ControllerBase
{
    [HttpGet("api/settings")]
    public async Task<IActionResult> GetSettings()
    {
        var settings = await db.Settings
            .OrderByDescending(s => s.Id)
            .FirstOrDefaultAsync();

        if (settings is null)
        {
            settings = new RestaurantSettings();
            db.Settings.Add(settings);
            await db.SaveChangesAsync();
        }

        return Ok(settings);
    }

    [HttpPut("api/admin/settings")]
    [Authorize]
    public async Task<IActionResult> UpdateSettings([FromBody] RestaurantSettings updated)
    {
        var normalizedCsv = NormalizePosBanksCsv(updated.PosBanksCsv);

        var settings = await db.Settings
            .OrderByDescending(s => s.Id)
            .FirstOrDefaultAsync();

        if (settings is null)
        {
            updated.Id = 0;
            updated.PosBanksCsv = normalizedCsv;
            db.Settings.Add(updated);
            await db.SaveChangesAsync();
            return Ok(updated);
        }

        settings.TaxEnabled = updated.TaxEnabled;
        settings.TaxPercent = updated.TaxPercent;
        settings.ServiceChargeEnabled = updated.ServiceChargeEnabled;
        settings.ServiceChargePercent = updated.ServiceChargePercent;
        settings.DefaultPrepMinutes = updated.DefaultPrepMinutes;
        settings.PosBanksCsv = normalizedCsv;

        await db.SaveChangesAsync();
        return Ok(settings);
    }

    private static string NormalizePosBanksCsv(string? csv)
    {
        if (string.IsNullOrWhiteSpace(csv))
            return string.Empty;

        var parts = csv
            .Split([',', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries)
            .Select(x => x.Trim())
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Distinct(StringComparer.OrdinalIgnoreCase);

        return string.Join(",", parts);
    }
}
