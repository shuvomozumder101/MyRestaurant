using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
public class SettingsController(
    AppDbContext db,
    IDataProtectionProvider dataProtectionProvider
) : ControllerBase
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly string[] AllowedTypes =
        ["Cash", "PosCard", "BKash", "Nagad", "Rocket", "Card"];

    private static readonly string[] AllowedModes =
        ["Merchant", "Personal", "Agent", "Gateway", "AtTable"];

    private readonly IDataProtector _webhookProtector =
        dataProtectionProvider.CreateProtector("MyRestaurant.WebhookSecret.v1");

    public sealed record PaymentEntryDto(
        string Id,
        string Type,
        string Label,
        string Mode,
        string? AccountInfo,
        bool Enabled
    );

    public sealed record UpdateSettingsRequest(
        bool TaxEnabled,
        decimal TaxPercent,
        bool ServiceChargeEnabled,
        decimal ServiceChargePercent,
        int DefaultPrepMinutes,
        string? PosBanksCsv,
        List<PaymentEntryDto>? PaymentEntries,
        string? RotateWebhookSecret
    );

    public sealed record SettingsResponse(
        int Id,
        bool TaxEnabled,
        decimal TaxPercent,
        bool ServiceChargeEnabled,
        decimal ServiceChargePercent,
        int DefaultPrepMinutes,
        string PosBanksCsv,
        List<PaymentEntryDto> PaymentEntries,
        bool HasWebhookSecret
    );

    [HttpGet("api/settings")]
    public async Task<ActionResult<SettingsResponse>> GetSettings()
    {
        var settings = await GetOrCreateAsync();
        return Ok(ToResponse(settings));
    }

    [HttpPut("api/admin/settings")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<SettingsResponse>> UpdateSettings(
        [FromBody] UpdateSettingsRequest? input)
    {
        if (input is null)
            return BadRequest(new { message = "Request body is required." });

        if (input.TaxPercent is < 0 or > 100)
            return BadRequest(new { message = "TaxPercent must be between 0 and 100." });

        if (input.ServiceChargePercent is < 0 or > 100)
            return BadRequest(new { message = "ServiceChargePercent must be between 0 and 100." });

        if (input.DefaultPrepMinutes is < 1 or > 300)
            return BadRequest(new { message = "DefaultPrepMinutes must be between 1 and 300." });

        var settings = await GetOrCreateAsync();

        settings.TaxEnabled = input.TaxEnabled;
        settings.TaxPercent = decimal.Round(input.TaxPercent, 2);
        settings.ServiceChargeEnabled = input.ServiceChargeEnabled;
        settings.ServiceChargePercent = decimal.Round(input.ServiceChargePercent, 2);
        settings.DefaultPrepMinutes = input.DefaultPrepMinutes;
        settings.PosBanksCsv = NormalizeCsv(input.PosBanksCsv);

        if (input.PaymentEntries is not null)
        {
            var seenIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var cleaned = new List<PaymentEntryDto>();

            foreach (var p in input.PaymentEntries)
            {
                if (p is null) continue;

                var type = NormalizeAllowed(p.Type, AllowedTypes);
                if (type is null)
                    return BadRequest(new { message = $"Unsupported payment type: '{p.Type}'." });

                var mode = NormalizeAllowed(
                    string.IsNullOrWhiteSpace(p.Mode) ? "Merchant" : p.Mode,
                    AllowedModes
                );
                if (mode is null)
                    return BadRequest(new { message = $"Unsupported payment mode: '{p.Mode}'." });

                var baseId = string.IsNullOrWhiteSpace(p.Id)
                    ? Guid.NewGuid().ToString("N")[..8]
                    : p.Id.Trim();

                var uniqueId = baseId;
                while (!seenIds.Add(uniqueId))
                    uniqueId = $"{baseId}-{Guid.NewGuid().ToString("N")[..4]}";

                var label = string.IsNullOrWhiteSpace(p.Label) ? type : p.Label.Trim();
                var accountInfo = string.IsNullOrWhiteSpace(p.AccountInfo) ? null : p.AccountInfo.Trim();

                cleaned.Add(new PaymentEntryDto(uniqueId, type, label, mode, accountInfo, p.Enabled));
            }

            settings.PaymentMethodsJson = JsonSerializer.Serialize(cleaned, JsonOpts);
        }

        if (!string.IsNullOrWhiteSpace(input.RotateWebhookSecret))
        {
            settings.WebhookSecretEncrypted = _webhookProtector.Protect(input.RotateWebhookSecret.Trim());
        }

        settings.UpdatedAtUtc = DateTime.UtcNow;
        await db.SaveChangesAsync();

        return Ok(ToResponse(settings));
    }

    private async Task<RestaurantSettings> GetOrCreateAsync()
    {
        var settings = await db.Settings.OrderBy(s => s.Id).FirstOrDefaultAsync();
        if (settings is not null)
            return settings;

        settings = new RestaurantSettings
        {
            PaymentMethodsJson = "[]"
        };

        db.Settings.Add(settings);
        await db.SaveChangesAsync();
        return settings;
    }

    private SettingsResponse ToResponse(RestaurantSettings s) =>
        new(
            Id: s.Id,
            TaxEnabled: s.TaxEnabled,
            TaxPercent: s.TaxPercent,
            ServiceChargeEnabled: s.ServiceChargeEnabled,
            ServiceChargePercent: s.ServiceChargePercent,
            DefaultPrepMinutes: s.DefaultPrepMinutes,
            PosBanksCsv: s.PosBanksCsv ?? string.Empty,
            PaymentEntries: ReadEntries(s.PaymentMethodsJson),
            HasWebhookSecret: !string.IsNullOrWhiteSpace(s.WebhookSecretEncrypted)
        );

    private static List<PaymentEntryDto> ReadEntries(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return [];

        try
        {
            return JsonSerializer.Deserialize<List<PaymentEntryDto>>(json, JsonOpts) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static string? NormalizeAllowed(string? value, string[] allowed)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed)) return null;
        return allowed.FirstOrDefault(x => string.Equals(x, trimmed, StringComparison.OrdinalIgnoreCase));
    }

    private static string NormalizeCsv(string? csv)
    {
        if (string.IsNullOrWhiteSpace(csv)) return string.Empty;
        return string.Join(",",
            csv.Split([',', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries)
               .Select(x => x.Trim())
               .Where(x => x.Length > 0)
               .Distinct(StringComparer.OrdinalIgnoreCase));
    }
}
