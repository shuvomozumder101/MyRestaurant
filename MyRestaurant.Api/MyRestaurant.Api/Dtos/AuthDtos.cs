namespace MyRestaurant.Api.Dtos;
public record LoginRequest(string Email, string Password);
public record LoginResponse(string Token, string Name, string Role, DateTime ExpiresAt);

public record CategoryUpsertRequest(string Name, string? Image, int Order);
public record GenerateTablesRequest(int Count, int Seats);

public record PlaceOrderItemDto(
    int FoodItemId,
    int Quantity,
    List<string>? ChosenOptions,
    string? Note,
    decimal UnitPrice
);

public record PlaceOrderRequest(
    int TableNumber,
    int? ExistingOrderId,
    string CustomerName,
    string CustomerPhone,
    string PaymentMethod,
    string? CouponCode,
    List<PlaceOrderItemDto> Items
);

public record AddOrderItemsRequest(List<PlaceOrderItemDto> Items);
public record UpdateOrderStatusRequest(string Status);

public record CouponUpsertRequest(
    string Code,
    string Type,
    decimal Value,
    string StartDate,
    string EndDate,
    bool Active
);

public record SettingsUpsertRequest(
    bool TaxEnabled,
    decimal TaxPercent,
    bool ServiceChargeEnabled,
    decimal ServiceChargePercent,
    int DefaultPrepMinutes
);
