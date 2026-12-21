using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Dtos;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
public class OrdersController(AppDbContext db) : ControllerBase
{
    public record AdminOrderItemDto(
        int Id,
        int FoodItemId,
        string Name,
        int Quantity,
        decimal UnitPrice,
        List<string> ChosenOptions,
        string Note,
        bool IsAddon);

    public record AdminOrderDto(
    int Id,
    string Source, // "customer" | "pos"
    string OrderNumber,
    int TableNumber,
    string CustomerName,
    string CustomerPhone,
    string Status,
    string PaymentMethod,
    string PaymentStatus,
    decimal Subtotal,
    decimal Discount,
    decimal ServiceCharge,
    decimal Tax,
    decimal Total,
    DateTime CreatedAt,
    List<AdminOrderItemDto> Items,
    int? EstimatedPrepMinutes = null,
    DateTime? PrepStartedAt = null);

    public record SetPrepTimeRequest(int Minutes);

    // ---------- POS endpoints ----------
    [HttpGet("api/pos/orders/{id:int}")]
    public async Task<IActionResult> GetOrder(int id)
    {
        var order = await db.Orders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
        return order is null ? NotFound() : Ok(order);
    }

    [HttpPost("api/pos/orders")]
    public async Task<IActionResult> PlaceOrder([FromBody] PlaceOrderRequest req)
    {
        if (req.Items.Count == 0)
            return BadRequest(new { message = "Order must contain at least one item." });

        var settings = await db.Settings.FirstOrDefaultAsync() ?? new RestaurantSettings();
        var foodLookup = await db.FoodItems.ToDictionaryAsync(f => f.Id);

        var newItems = req.Items.Select(i =>
        {
            var baseItem = foodLookup.GetValueOrDefault(i.FoodItemId);
            return new OrderItem
            {
                FoodItemId = i.FoodItemId,
                Name = baseItem?.Name ?? $"Item #{i.FoodItemId}",
                Quantity = Math.Max(1, i.Quantity),
                ChosenOptions = i.ChosenOptions ?? [],
                Note = i.Note ?? string.Empty,
                UnitPrice = i.UnitPrice > 0 ? i.UnitPrice : (baseItem?.BasePrice ?? 0m),
                IsAddon = req.ExistingOrderId.HasValue
            };
        }).ToList();

        if (req.ExistingOrderId.HasValue)
        {
            var existingOrder = await db.Orders.Include(o => o.Items)
                .FirstOrDefaultAsync(o => o.Id == req.ExistingOrderId.Value);
            if (existingOrder is not null)
            {
                existingOrder.Items.AddRange(newItems);
                RecalculateTotals(existingOrder, settings, 0m);
                await db.SaveChangesAsync();
                return Ok(new { order = existingOrder });
            }
        }

        decimal discount = 0m;
        if (!string.IsNullOrWhiteSpace(req.CouponCode))
        {
            var code = req.CouponCode.Trim().ToUpperInvariant();
            var coupon = await db.Coupons.FirstOrDefaultAsync(c => c.Code == code && c.Active);
            var rawSub = newItems.Sum(x => x.UnitPrice * x.Quantity);
            if (coupon is not null)
            {
                discount = coupon.Type == DiscountType.Percentage
                    ? Math.Round(rawSub * coupon.Value / 100m, 2)
                    : Math.Min(rawSub, coupon.Value);
            }
        }

        var parsedMethod = Enum.TryParse<PaymentMethod>(req.PaymentMethod, true, out var pm)
            ? pm
            : PaymentMethod.Cash;

        var order = new Order
        {
            OrderNumber = $"ORD-{DateTime.UtcNow:yyMMdd}-{Random.Shared.Next(1000, 9999)}",
            TableNumber = req.TableNumber,
            CustomerName = req.CustomerName.Trim(),
            CustomerPhone = req.CustomerPhone.Trim(),
            PaymentMethod = parsedMethod,
            PaymentStatus = parsedMethod == PaymentMethod.Cash ? PaymentStatus.Pending : PaymentStatus.Paid,
            Status = OrderStatus.Confirmed,
            PrepMinutes = settings.DefaultPrepMinutes,
            Items = newItems
        };

        RecalculateTotals(order, settings, discount);
        db.Orders.Add(order);

        var table = await db.Tables.FirstOrDefaultAsync(t => t.TableNumber == req.TableNumber);
        if (table is not null) table.Status = TableStatus.Occupied;

        await db.SaveChangesAsync();
        return Ok(new { order });
    }

    [HttpPost("api/pos/orders/{id:int}/items")]
    public async Task<IActionResult> AddItems(int id, [FromBody] AddOrderItemsRequest req)
    {
        var order = await db.Orders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
        if (order is null) return NotFound();

        var settings = await db.Settings.FirstOrDefaultAsync() ?? new RestaurantSettings();
        foreach (var i in req.Items)
        {
            order.Items.Add(new OrderItem
            {
                FoodItemId = i.FoodItemId,
                Name = $"Item #{i.FoodItemId}",
                Quantity = Math.Max(1, i.Quantity),
                ChosenOptions = i.ChosenOptions ?? [],
                Note = i.Note ?? string.Empty,
                UnitPrice = i.UnitPrice,
                IsAddon = true
            });
        }

        RecalculateTotals(order, settings, order.Discount);
        await db.SaveChangesAsync();
        return Ok(order);
    }

    // ---------- Admin endpoints (CustomerOrders + POS Orders) ----------
    [HttpGet("api/admin/orders")]
    [Authorize]
    public async Task<IActionResult> GetAllOrders()
    {
        var customerOrders = await db.CustomerOrders
            .AsNoTracking()
            .Include(o => o.Items)
            .OrderByDescending(o => o.CreatedAt)
            .ToListAsync();

        var posOrders = await db.Orders
            .AsNoTracking()
            .Include(o => o.Items)
            .OrderByDescending(o => o.CreatedAt)
            .ToListAsync();

        var mappedCustomer = customerOrders.Select(o => new AdminOrderDto(
            Id: o.Id,
            Source: "customer",
            OrderNumber: o.OrderNumber,
            TableNumber: o.TableNumber,
            CustomerName: o.CustomerName,
            CustomerPhone: o.CustomerPhone,
            Status: NormalizeAdminStatus(o.Status),
            PaymentMethod: o.PaymentMethod,
            PaymentStatus: o.PaymentStatus,
            Subtotal: o.Subtotal,
            Discount: o.DiscountAmount,
            ServiceCharge: o.ServiceChargeAmount,
            Tax: o.TaxAmount,
            Total: o.Total,
            CreatedAt: o.CreatedAt,
            Items: o.Items.Select(i => new AdminOrderItemDto(
                Id: i.Id,
                FoodItemId: i.FoodItemId,
                Name: i.FoodName,
                Quantity: i.Quantity,
                UnitPrice: i.UnitPrice,
                ChosenOptions: string.IsNullOrWhiteSpace(i.OptionsText)
                    ? []
                    : i.OptionsText.Split(" · ", StringSplitOptions.RemoveEmptyEntries).ToList(),
                Note: i.Note ?? string.Empty,
                IsAddon: false
            )).ToList(),
            EstimatedPrepMinutes: o.EstimatedPrepMinutes,
            PrepStartedAt: o.PrepStartedAt
        ));

        var mappedPos = posOrders.Select(o => new AdminOrderDto(
            Id: o.Id,
            Source: "pos",
            OrderNumber: o.OrderNumber,
            TableNumber: o.TableNumber,
            CustomerName: o.CustomerName,
            CustomerPhone: o.CustomerPhone,
            Status: o.Status.ToString(),
            PaymentMethod: o.PaymentMethod.ToString(),
            PaymentStatus: o.PaymentStatus.ToString(),
            Subtotal: o.Subtotal,
            Discount: o.Discount,
            ServiceCharge: o.ServiceCharge,
            Tax: o.Tax,
            Total: o.Total,
            CreatedAt: o.CreatedAt,
            Items: o.Items.Select(i => new AdminOrderItemDto(
                Id: i.Id,
                FoodItemId: i.FoodItemId,
                Name: i.Name,
                Quantity: i.Quantity,
                UnitPrice: i.UnitPrice,
                ChosenOptions: i.ChosenOptions ?? [],
                Note: i.Note ?? string.Empty,
                IsAddon: i.IsAddon
            )).ToList(),
            EstimatedPrepMinutes: o.PrepMinutes,
            PrepStartedAt: null
        ));

        var combined = mappedCustomer
            .Concat(mappedPos)
            .OrderByDescending(o => o.CreatedAt)
            .ToList();

        return Ok(combined);
    }

    [HttpPatch("api/admin/orders/{id:int}/status")]
    [Authorize]
    public async Task<IActionResult> UpdateStatus(int id, [FromBody] UpdateOrderStatusRequest req, [FromQuery] string? source = null)
    {
        var normalized = req.Status.Replace(" ", "");
        if (!Enum.TryParse<OrderStatus>(normalized, true, out var parsed))
            return BadRequest(new { message = "Invalid order status." });

        // আগে CustomerOrders চেক করুন (যদি source="pos" না হয়)
        if (!string.Equals(source, "pos", StringComparison.OrdinalIgnoreCase))
        {
            var customerOrder = await db.CustomerOrders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
            if (customerOrder is not null)
            {
                customerOrder.Status = parsed.ToString();
                if (parsed == OrderStatus.Preparing)
                    customerOrder.PrepStartedAt ??= DateTime.UtcNow;

                await SyncTableAvailabilityAsync(customerOrder.TableNumber, parsed);
                await db.SaveChangesAsync();
                return Ok(customerOrder);
            }
        }

        var posOrder = await db.Orders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
        if (posOrder is null) return NotFound();

        posOrder.Status = parsed;
        await SyncTableAvailabilityAsync(posOrder.TableNumber, parsed);
        await db.SaveChangesAsync();
        return Ok(posOrder);
    }

    [HttpPost("api/admin/orders/{id:int}/mark-paid")]
    [Authorize]
    public async Task<IActionResult> MarkPaid(int id, [FromQuery] string? source = null)
    {
        if (!string.Equals(source, "pos", StringComparison.OrdinalIgnoreCase))
        {
            var customerOrder = await db.CustomerOrders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
            if (customerOrder is not null)
            {
                customerOrder.PaymentStatus = PaymentStatuses.Paid;
                customerOrder.PaidAt ??= DateTime.UtcNow;
                await db.SaveChangesAsync();
                return Ok(customerOrder);
            }
        }

        var posOrder = await db.Orders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
        if (posOrder is null) return NotFound();

        posOrder.PaymentStatus = PaymentStatus.Paid;
        await db.SaveChangesAsync();
        return Ok(posOrder);
    }

    [HttpPatch("api/admin/orders/{id:int}/prep-time")]
    [Authorize]
    public async Task<IActionResult> SetPrepTime(int id, [FromBody] SetPrepTimeRequest req, [FromQuery] string? source = null)
    {
        var minutes = Math.Clamp(req.Minutes, 1, 240);

        if (!string.Equals(source, "pos", StringComparison.OrdinalIgnoreCase))
        {
            var customerOrder = await db.CustomerOrders.FirstOrDefaultAsync(o => o.Id == id);
            if (customerOrder is not null)
            {
                customerOrder.EstimatedPrepMinutes = minutes;
                customerOrder.PrepStartedAt = DateTime.UtcNow;
                if (customerOrder.Status == OrderStatuses.Confirmed)
                    customerOrder.Status = OrderStatuses.Preparing;

                await SyncTableAvailabilityAsync(customerOrder.TableNumber, OrderStatus.Preparing);
                await db.SaveChangesAsync();
                return Ok(new { id = customerOrder.Id, estimatedPrepMinutes = minutes, status = customerOrder.Status });
            }
        }

        var posOrder = await db.Orders.FirstOrDefaultAsync(o => o.Id == id);
        if (posOrder is null) return NotFound();

        posOrder.PrepMinutes = minutes;
        if (posOrder.Status == OrderStatus.Confirmed)
            posOrder.Status = OrderStatus.Preparing;

        await SyncTableAvailabilityAsync(posOrder.TableNumber, OrderStatus.Preparing);
        await db.SaveChangesAsync();
        return Ok(new { id = posOrder.Id, estimatedPrepMinutes = minutes, status = posOrder.Status.ToString() });
    }

    private async Task SyncTableAvailabilityAsync(int tableNumber, OrderStatus updatedStatus)
    {
        var hasActiveCustomer = await db.CustomerOrders.AnyAsync(o =>
            o.TableNumber == tableNumber &&
            o.Status != "Completed" &&
            o.Status != "Cancelled");

        var hasActivePos = await db.Orders.AnyAsync(o =>
            o.TableNumber == tableNumber &&
            o.Status != OrderStatus.Completed &&
            o.Status != OrderStatus.Cancelled);

        var table = await db.Tables.FirstOrDefaultAsync(t => t.TableNumber == tableNumber);
        if (table is null) return;

        if (updatedStatus is OrderStatus.Completed or OrderStatus.Cancelled)
        {
            table.Status = (!hasActiveCustomer && !hasActivePos)
                ? TableStatus.Free
                : TableStatus.Occupied;
        }
        else
        {
            table.Status = TableStatus.Occupied;
        }
    }

    private static string NormalizeAdminStatus(string status) =>
        status switch
        {
            "PendingPayment" => "Confirmed",
            _ => status
        };

    private static void RecalculateTotals(Order order, RestaurantSettings settings, decimal discount)
    {
        order.Subtotal = order.Items.Sum(i => i.UnitPrice * i.Quantity);
        order.Tax = settings.TaxEnabled ? Math.Round(order.Subtotal * settings.TaxPercent / 100m, 2) : 0m;
        order.ServiceCharge = settings.ServiceChargeEnabled
            ? Math.Round(order.Subtotal * settings.ServiceChargePercent / 100m, 2)
            : 0m;
        order.Discount = discount;
        order.Total = Math.Max(0m, order.Subtotal + order.Tax + order.ServiceCharge - order.Discount);
    }
}
