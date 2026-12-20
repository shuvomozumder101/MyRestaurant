using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
[Route("api/admin/coupons")]
[Authorize]
public class AdminCouponsController(AppDbContext db) : ControllerBase
{
    public record CouponInput(
        string Code,
        string Type,              // "Percentage" or "Fixed"
        decimal Value,
        decimal MinOrderAmount,
        int? MaxUses,
        DateTime? StartsAt,
        DateTime? ExpiresAt,
        bool IsActive = true);

    private BadRequestObjectResult Bad(string message) => BadRequest(new { message });

    // GET /api/admin/coupons
    [HttpGet]
    public async Task<IActionResult> GetAll()
    {
        var coupons = await db.DiscountCoupons.AsNoTracking().OrderByDescending(c => c.Id).ToListAsync();
        return Ok(coupons);
    }

    // POST /api/admin/coupons
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CouponInput input)
    {
        var error = Validate(input, out var code, out var type);
        if (error is not null) return Bad(error);

        if (await db.DiscountCoupons.AnyAsync(c => c.Code == code))
            return Bad("A coupon with this code already exists.");

        var coupon = new DiscountCoupon();
        Apply(coupon, input, code, type);
        db.DiscountCoupons.Add(coupon);
        await db.SaveChangesAsync();
        return Ok(coupon);
    }

    // PUT /api/admin/coupons/5
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, [FromBody] CouponInput input)
    {
        var coupon = await db.DiscountCoupons.FirstOrDefaultAsync(c => c.Id == id);
        if (coupon is null) return NotFound();

        var error = Validate(input, out var code, out var type);
        if (error is not null) return Bad(error);

        if (await db.DiscountCoupons.AnyAsync(c => c.Code == code && c.Id != id))
            return Bad("A coupon with this code already exists.");

        Apply(coupon, input, code, type);
        await db.SaveChangesAsync();
        return Ok(coupon);
    }

    // DELETE /api/admin/coupons/5
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var coupon = await db.DiscountCoupons.FirstOrDefaultAsync(c => c.Id == id);
        if (coupon is null) return NotFound();

        db.DiscountCoupons.Remove(coupon);
        await db.SaveChangesAsync();
        return NoContent();
    }

    // ---------- helpers ----------
    private static string? Validate(CouponInput input, out string code, out string type)
    {
        code = (input.Code ?? "").Trim().ToUpperInvariant();
        type = "";

        if (!Regex.IsMatch(code, @"^[A-Z0-9_-]{3,20}$"))
            return "Coupon code must be 3 to 20 letters, numbers, - or _.";

        if (string.Equals(input.Type, DiscountTypes.Percentage, StringComparison.OrdinalIgnoreCase))
            type = DiscountTypes.Percentage;
        else if (string.Equals(input.Type, DiscountTypes.Fixed, StringComparison.OrdinalIgnoreCase))
            type = DiscountTypes.Fixed;
        else
            return "Type must be Percentage or Fixed.";

        if (input.Value <= 0)
            return "Discount value must be more than 0.";
        if (type == DiscountTypes.Percentage && input.Value > 100)
            return "A percentage discount cannot be more than 100.";
        if (input.MinOrderAmount < 0)
            return "Minimum order amount cannot be negative.";
        if (input.MaxUses is < 1)
            return "Maximum uses must be at least 1.";
        if (input.StartsAt.HasValue && input.ExpiresAt.HasValue && input.ExpiresAt < input.StartsAt)
            return "The end date must be after the start date.";

        return null;
    }

    private static void Apply(DiscountCoupon coupon, CouponInput input, string code, string type)
    {
        coupon.Code = code;
        coupon.Type = type;
        coupon.Value = input.Value;
        coupon.MinOrderAmount = input.MinOrderAmount;
        coupon.MaxUses = input.MaxUses;
        coupon.StartsAt = ToUtc(input.StartsAt);
        coupon.ExpiresAt = ToUtc(input.ExpiresAt);
        coupon.IsActive = input.IsActive;
    }

    // PostgreSQL needs UTC times
    private static DateTime? ToUtc(DateTime? value)
    {
        if (value is null) return null;
        var d = value.Value;
        return d.Kind switch
        {
            DateTimeKind.Utc => d,
            DateTimeKind.Local => d.ToUniversalTime(),
            _ => DateTime.SpecifyKind(d, DateTimeKind.Utc)
        };
    }
}