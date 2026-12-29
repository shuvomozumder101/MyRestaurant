using System.Text.Json.Serialization;

namespace MyRestaurant.Api.Models;

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum StaffRole
{
    Admin,
    Manager,
    Kitchen,
    Cashier
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum TableStatus
{
    Free,
    Occupied,
    Booked
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum OrderStatus
{
    PendingPayment,
    Confirmed,
    Preparing,
    Ready,
    Served,
    Completed,
    Cancelled
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum PaymentMethod
{
    Cash,
    Card,
    bKash,
    Nagad,
    InternetBanking
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum PaymentStatus
{
    Pending,
    Paid,
    Failed,
    Refunded
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum DiscountType
{
    Percentage,
    Fixed
}

public class AdminUser
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;

    [JsonIgnore]
    public string PasswordHash { get; set; } = string.Empty;

    public StaffRole Role { get; set; } = StaffRole.Admin;
    public bool IsActive { get; set; } = true;
}

public class Category
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Image { get; set; }
    public int Order { get; set; } = 1;

    [JsonIgnore]
    public List<FoodItem> Items { get; set; } = new();
}

public class OptionValue
{
    public int Id { get; set; }
    public string Label { get; set; } = string.Empty;
    public decimal ExtraPrice { get; set; }
}

public class OptionGroup
{
    public int Id { get; set; }
    public int FoodItemId { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool Required { get; set; }
    public bool MultiSelect { get; set; }
    public List<OptionValue> Values { get; set; } = new();
}

public class FoodItem
{
    public int Id { get; set; }
    public int CategoryId { get; set; }

    [JsonIgnore]
    public Category? Category { get; set; }

    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string? Image { get; set; }
    public decimal BasePrice { get; set; }
    public decimal? DiscountPrice { get; set; }
    public bool IsVeg { get; set; }
    public bool Available { get; set; } = true;
    public List<OptionGroup> OptionGroups { get; set; } = new();
}

public class RestaurantTable
{
    public int Id { get; set; }
    public int TableNumber { get; set; }
    public int Seats { get; set; } = 4;
    public string QrUrl { get; set; } = string.Empty;
    public TableStatus Status { get; set; } = TableStatus.Free;
}

public class OrderItem
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public int FoodItemId { get; set; }
    public string Name { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public List<string> ChosenOptions { get; set; } = new();
    public string Note { get; set; } = string.Empty;
    public decimal UnitPrice { get; set; }
    public bool IsAddon { get; set; }
}

public class Order
{
    public int Id { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public int TableNumber { get; set; }
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerPhone { get; set; } = string.Empty;
    public OrderStatus Status { get; set; } = OrderStatus.Confirmed;
    public PaymentMethod PaymentMethod { get; set; } = PaymentMethod.Cash;
    public PaymentStatus PaymentStatus { get; set; } = PaymentStatus.Pending;
    public decimal Subtotal { get; set; }
    public decimal Tax { get; set; }
    public decimal ServiceCharge { get; set; }
    public decimal Discount { get; set; }
    public decimal Total { get; set; }
    public int PrepMinutes { get; set; } = 20;
    public DateTime? PrepStartedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<OrderItem> Items { get; set; } = new();
}

public class Coupon
{
    public int Id { get; set; }
    public string Code { get; set; } = string.Empty;
    public DiscountType Type { get; set; } = DiscountType.Percentage;
    public decimal Value { get; set; }
    public string StartDate { get; set; } = string.Empty;
    public string EndDate { get; set; } = string.Empty;
    public bool Active { get; set; } = true;
}

public class RestaurantSettings
{
    public int Id { get; set; }
    public bool TaxEnabled { get; set; } = true;
    public decimal TaxPercent { get; set; } = 5m;
    public bool ServiceChargeEnabled { get; set; } = false;
    public decimal ServiceChargePercent { get; set; } = 5m;
    public int DefaultPrepMinutes { get; set; } = 20;
    public string PosBanksCsv { get; set; } = "";
    public string? PaymentMethodsJson { get; set; }
    public string? WebhookSecretEncrypted { get; set; }
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}
