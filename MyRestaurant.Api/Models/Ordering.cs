namespace MyRestaurant.Api.Models;

// ---------- Fixed text values (stored as plain text in the database) ----------
public static class OrderStatuses
{
    public const string PendingPayment = "PendingPayment";
    public const string Confirmed = "Confirmed";
    public const string Preparing = "Preparing";
    public const string Ready = "Ready";
    public const string Served = "Served";
    public const string Completed = "Completed";
    public const string Cancelled = "Cancelled";
}

public static class PaymentStatuses
{
    public const string Pending = "Pending";
    public const string Paid = "Paid";
    public const string Failed = "Failed";
    public const string Refunded = "Refunded";
}

public static class PaymentMethods
{
    public const string Cash = "Cash";
    public static readonly string[] All = ["Cash", "BKash", "Nagad", "Rocket", "Card"];

    // returns the correct spelling or null when the method is not supported
    public static string? Normalize(string? value) =>
        All.FirstOrDefault(m => string.Equals(m, value?.Trim(), StringComparison.OrdinalIgnoreCase));
}

public static class DiscountTypes
{
    public const string Percentage = "Percentage";
    public const string Fixed = "Fixed";
}

// ---------- Tables ----------
public class CustomerOrder
{
    public int Id { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public int TableNumber { get; set; }

    public string CustomerName { get; set; } = string.Empty;
    public string CustomerPhone { get; set; } = string.Empty;

    public string Status { get; set; } = OrderStatuses.PendingPayment;
    public string PaymentMethod { get; set; } = PaymentMethods.Cash;
    public string PaymentStatus { get; set; } = PaymentStatuses.Pending;

    public decimal Subtotal { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal ServiceChargeAmount { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal Total { get; set; }

    public string? CouponCode { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? PaidAt { get; set; }
    public int? EstimatedPrepMinutes { get; set; }
    public DateTime? PrepStartedAt { get; set; }

    public List<CustomerOrderItem> Items { get; set; } = new();
}

public class CustomerOrderItem
{
    public int Id { get; set; }
    public int CustomerOrderId { get; set; }

    public int FoodItemId { get; set; }
    public string FoodName { get; set; } = string.Empty;   // name at the time of ordering
    public int Quantity { get; set; } = 1;
    public decimal UnitPrice { get; set; }                  // base price + chosen options
    public decimal LineTotal { get; set; }
    public string? OptionsText { get; set; }                // e.g. "Large · Hot · Extra cheese"
    public string? Note { get; set; }
}

public class DiscountCoupon
{
    public int Id { get; set; }
    public string Code { get; set; } = string.Empty;        // always upper case
    public string Type { get; set; } = DiscountTypes.Percentage;
    public decimal Value { get; set; }                      // 10 = 10% or ৳10
    public decimal MinOrderAmount { get; set; }
    public int? MaxUses { get; set; }
    public int UsedCount { get; set; }
    public DateTime? StartsAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public bool IsActive { get; set; } = true;
}