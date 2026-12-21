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
        var settings = await db.Settings.FirstOrDefaultAsync();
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
        var settings = await db.Settings.FirstOrDefaultAsync();
        if (settings is null)
        {
            db.Settings.Add(updated);
            await db.SaveChangesAsync();
            return Ok(updated);
        }

        settings.TaxEnabled = updated.TaxEnabled;
        settings.TaxPercent = updated.TaxPercent;
        settings.ServiceChargeEnabled = updated.ServiceChargeEnabled;
        settings.ServiceChargePercent = updated.ServiceChargePercent;
        settings.DefaultPrepMinutes = updated.DefaultPrepMinutes;

        await db.SaveChangesAsync();
        return Ok(settings);
    }
}
