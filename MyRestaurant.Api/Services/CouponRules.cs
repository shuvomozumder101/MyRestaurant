using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Services;

public static class CouponRules
{
    // returns an error message, or null when the coupon can be used
    public static string? Check(DiscountCoupon? coupon, decimal subtotal, DateTime nowUtc)
    {
        if (coupon is null || !coupon.IsActive)
            return "This coupon code is not valid.";
        if (coupon.StartsAt.HasValue && nowUtc < coupon.StartsAt.Value)
            return "This coupon is not active yet.";
        if (coupon.ExpiresAt.HasValue && nowUtc > coupon.ExpiresAt.Value)
            return "This coupon has expired.";
        if (coupon.MaxUses.HasValue && coupon.UsedCount >= coupon.MaxUses.Value)
            return "This coupon has been fully used.";
        if (subtotal < coupon.MinOrderAmount)
            return $"Spend at least ৳{coupon.MinOrderAmount:0.##} to use this coupon.";
        return null;
    }

    public static decimal Discount(DiscountCoupon coupon, decimal subtotal)
    {
        var amount = coupon.Type == DiscountTypes.Percentage
            ? subtotal * coupon.Value / 100m
            : coupon.Value;

        amount = Math.Min(amount, subtotal);
        return Math.Round(amount, 2, MidpointRounding.AwayFromZero);
    }
}