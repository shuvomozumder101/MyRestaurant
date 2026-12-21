using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Models;
using MyRestaurant.Api.Services;

namespace MyRestaurant.Api.Controllers;

[ApiController]
public class CheckoutController(AppDbContext db, IConfiguration config, IWebHostEnvironment env) : ControllerBase
{
    private static readonly string[] DefaultPosBanks =
    [
        "City Bank",
        "BRAC Bank",
        "Dutch-Bangla Bank",
        "EBL",
        "Islami Bank"
    ];

    // ---------- request / response shapes ----------
    public record SelectionInput(string Group, List<string>? Labels);

    public record OrderItemInput(int FoodItemId, int Quantity, string? Note, List<SelectionInput>? Selections);

    public record CreateOrderInput(
        int TableNumber,
        string CustomerName,
        string CustomerPhone,
        string PaymentMethod,
        string? CouponCode,
        List<OrderItemInput>? Items,
        string? PosBank = null);

    public record CouponCheckInput(string? Code, decimal Subtotal);

    public record DemoPayInput(bool Success);

    public record OrderItemView(
        string Name, int Quantity, decimal UnitPrice, decimal LineTotal, string? Options, string? Note);

    public record OrderView(string OrderNumber, int TableNumber, string CustomerName, string Status, string PaymentMethod,
        string PaymentStatus, decimal Subtotal, decimal DiscountAmount, decimal ServiceChargeAmount, decimal TaxAmount, decimal Total, string? CouponCode,
        DateTime CreatedAt, bool RequiresPayment, int EstimatedMinutesMin, int EstimatedMinutesMax, List<OrderItemView> Items);

    // Tax and service charge come from appsettings.json ("Billing" section)
    private decimal TaxPercent => config.GetValue<decimal>("Billing:TaxPercent");
    private decimal ServicePercent => config.GetValue<decimal>("Billing:ServiceChargePercent");

    private BadRequestObjectResult Bad(string message) => BadRequest(new { message });

    private static string CleanPhone(string? phone) =>
        Regex.Replace(phone ?? "", @"[\s\-()]", "");

    private static decimal Round(decimal value) =>
        Math.Round(value, 2, MidpointRounding.AwayFromZero);

    private static bool IsPosPayment(string? paymentMethod) =>
        !string.IsNullOrWhiteSpace(paymentMethod) &&
        (string.Equals(paymentMethod, "PosCard", StringComparison.OrdinalIgnoreCase) ||
         paymentMethod.StartsWith("POS", StringComparison.OrdinalIgnoreCase));

    // ---------- GET /api/checkout/config ----------
    [HttpGet("api/checkout/config")]
    public async Task<IActionResult> GetConfig()
    {
        var posBanks = await GetPosBanksAsync();
        var methods = PaymentMethods.All.ToList();
        if (!methods.Contains("PosCard", StringComparer.OrdinalIgnoreCase))
            methods.Insert(Math.Min(1, methods.Count), "PosCard");

        return Ok(new
        {
            taxPercent = TaxPercent,
            serviceChargePercent = ServicePercent,
            paymentMethods = methods,
            posBanks,
            estimatedMinutesMin = 10,
            estimatedMinutesMax = 30
        });
    }

    private async Task<List<string>> GetPosBanksAsync()
    {
        var settings = await db.Settings
            .AsNoTracking()
            .OrderByDescending(s => s.Id)
            .FirstOrDefaultAsync();

        var rawCsv = settings?.PosBanksCsv ?? string.Empty;

        return rawCsv
            .Split([',', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries)
            .Select(b => b.Trim())
            .Where(b => !string.IsNullOrWhiteSpace(b))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    // ---------- POST /api/coupons/validate ----------
    [HttpPost("api/coupons/validate")]
    public async Task<IActionResult> ValidateCoupon([FromBody] CouponCheckInput input)
    {
        var code = (input.Code ?? "").Trim().ToUpperInvariant();
        if (code.Length == 0)
            return Ok(new { valid = false, message = "Enter a coupon code." });

        var coupon = await db.DiscountCoupons.AsNoTracking().FirstOrDefaultAsync(c => c.Code == code);
        var error = CouponRules.Check(coupon, input.Subtotal, DateTime.UtcNow);
        if (error is not null)
            return Ok(new { valid = false, message = error });

        var discount = CouponRules.Discount(coupon!, input.Subtotal);
        return Ok(new
        {
            valid = true,
            code = coupon!.Code,
            discountAmount = discount,
            message = $"Coupon applied. You save ৳{discount:0.##}."
        });
    }

    // ---------- POST /api/orders ----------
    [HttpPost("api/orders")]
    public async Task<IActionResult> CreateOrder([FromBody] CreateOrderInput input)
    {
        var name = (input.CustomerName ?? "").Trim();
        var phone = CleanPhone(input.CustomerPhone);

        if (input.TableNumber <= 0 || input.TableNumber > 999)
            return Bad("Table number is missing. Please scan the QR code on your table.");
        if (name.Length < 2 || name.Length > 60)
            return Bad("Please enter your name.");
        if (!Regex.IsMatch(phone, @"^\+?\d{10,15}$"))
            return Bad("Please enter a valid phone number.");

        var isPosInput = IsPosPayment(input.PaymentMethod);
        string? method;

        if (isPosInput)
        {
            var bank = (input.PosBank ?? "").Trim();
            if (bank.Length == 0)
                return Bad("Please select your bank for POS machine payment.");
            if (bank.Length > 40)
                bank = bank[..40];

            method = $"POS ({bank})";
        }
        else
        {
            method = PaymentMethods.Normalize(input.PaymentMethod);
            if (method is null)
                return Bad("Please choose a payment method.");
        }

        if (input.Items is null || input.Items.Count == 0 || input.Items.Count > 50)
            return Bad("Your order is empty.");

        // Prices are always calculated here from the database, never taken from the phone
        var ids = input.Items.Select(i => i.FoodItemId).Distinct().ToList();
        var foods = await db.FoodItems
            .Include(f => f.OptionGroups).ThenInclude(g => g.Values)
            .Where(f => ids.Contains(f.Id))
            .ToDictionaryAsync(f => f.Id);

        decimal subtotal = 0;
        var lines = new List<CustomerOrderItem>();

        foreach (var item in input.Items)
        {
            if (item.Quantity < 1 || item.Quantity > 20)
                return Bad("Quantity must be between 1 and 20.");
            if (!foods.TryGetValue(item.FoodItemId, out var food))
                return Bad("An item in your order no longer exists. Please refresh the menu.");
            if (!food.Available)
                return Bad($"{food.Name} is sold out. Please remove it from your order.");

            var (error, unitPrice, optionsText) = PriceLine(food, item.Selections);
            if (error is not null)
                return Bad(error);

            var lineTotal = Round(unitPrice * item.Quantity);
            subtotal += lineTotal;

            var note = (item.Note ?? "").Trim();
            lines.Add(new CustomerOrderItem
            {
                FoodItemId = food.Id,
                FoodName = food.Name,
                Quantity = item.Quantity,
                UnitPrice = Round(unitPrice),
                LineTotal = lineTotal,
                OptionsText = string.IsNullOrEmpty(optionsText) ? null : optionsText,
                Note = note.Length == 0 ? null : (note.Length > 120 ? note[..120] : note)
            });
        }

        // Coupon
        DiscountCoupon? coupon = null;
        decimal discount = 0;
        var couponCode = (input.CouponCode ?? "").Trim().ToUpperInvariant();
        if (couponCode.Length > 0)
        {
            coupon = await db.DiscountCoupons.FirstOrDefaultAsync(c => c.Code == couponCode);
            var couponError = CouponRules.Check(coupon, subtotal, DateTime.UtcNow);
            if (couponError is not null)
                return Bad(couponError);
            discount = CouponRules.Discount(coupon!, subtotal);
        }

        var taxable = subtotal - discount;
        var service = Round(taxable * ServicePercent / 100m);
        var tax = Round(taxable * TaxPercent / 100m);
        var total = Round(taxable + service + tax);

        string orderNumber;
        do
        {
            orderNumber = $"MR-{DateTime.UtcNow:yyMMdd}-{Random.Shared.Next(1000, 10000)}";
        } while (await db.CustomerOrders.AnyAsync(o => o.OrderNumber == orderNumber));

        // Cash & POS at table: order goes straight to the kitchen, staff collects at the table.
        // Online methods: order waits for payment confirmation.
        var isPayAtTable = method == PaymentMethods.Cash || IsPosPayment(method);

        var order = new CustomerOrder
        {
            OrderNumber = orderNumber,
            TableNumber = input.TableNumber,
            CustomerName = name,
            CustomerPhone = phone,
            Status = isPayAtTable ? OrderStatuses.Confirmed : OrderStatuses.PendingPayment,
            PaymentMethod = method,
            PaymentStatus = PaymentStatuses.Pending,
            Subtotal = Round(subtotal),
            DiscountAmount = discount,
            ServiceChargeAmount = service,
            TaxAmount = tax,
            Total = total,
            CouponCode = coupon?.Code,
            CreatedAt = DateTime.UtcNow,
            Items = lines
        };

        db.CustomerOrders.Add(order);
        if (coupon is not null)
            coupon.UsedCount++;

        var table = await db.Tables.FirstOrDefaultAsync(t => t.TableNumber == input.TableNumber);
        if (table is not null)
            table.Status = TableStatus.Occupied;

        await db.SaveChangesAsync();
        return Ok(ToView(order));
    }

    // ---------- GET /api/orders/MR-261217-1234?phone=01700000000 ----------
    [HttpGet("api/orders/{orderNumber}")]
    public async Task<IActionResult> GetOrder(string orderNumber, [FromQuery] string? phone)
    {
        var order = await FindOrder(orderNumber, phone, track: false);
        return order is null ? NotFound(new { message = "Order not found." }) : Ok(ToView(order));
    }

    // ---------- GET /api/tables/{tableNumber}/status ----------
    // ---------- GET /api/tables/{tableNumber}/status ----------
    
    [HttpGet("api/tables/{tableNumber:int}/status")]
    public async Task<IActionResult> GetTableStatus(int tableNumber)
    {
        var now = DateTime.UtcNow;

        var activeCustomerOrder = await db.CustomerOrders.AsNoTracking()
            .Where(o => o.TableNumber == tableNumber
                && o.Status != "Completed"
                && o.Status != "Cancelled")
            .OrderByDescending(o => o.CreatedAt)
            .Select(o => new
            {
                o.OrderNumber,
                o.Status,
                o.PaymentStatus,
                o.CreatedAt,
                o.EstimatedPrepMinutes,
                o.PrepStartedAt
            })
            .FirstOrDefaultAsync();

        var hasActivePosOrder = await db.Orders.AsNoTracking()
            .AnyAsync(o => o.TableNumber == tableNumber
                && o.Status != OrderStatus.Completed
                && o.Status != OrderStatus.Cancelled);

        var isBooked = activeCustomerOrder is not null || hasActivePosOrder;

        // Self-heal stale Occupied flag when no active order remains
        var table = await db.Tables.FirstOrDefaultAsync(t => t.TableNumber == tableNumber);
        if (table is not null)
        {
            var desiredStatus = isBooked ? TableStatus.Occupied : TableStatus.Free;
            if (table.Status != desiredStatus)
            {
                table.Status = desiredStatus;
                await db.SaveChangesAsync();
            }
        }

        int? estimatedPrepMinutes = null;
        if (activeCustomerOrder?.EstimatedPrepMinutes is int est)
        {
            if (activeCustomerOrder.PrepStartedAt is DateTime started)
            {
                var elapsed = (int)Math.Floor((now - started).TotalMinutes);
                estimatedPrepMinutes = Math.Max(0, est - elapsed);
            }
            else
            {
                estimatedPrepMinutes = est;
            }
        }

        var activeOrderPayload = activeCustomerOrder is null
            ? null
            : new
            {
                activeCustomerOrder.OrderNumber,
                activeCustomerOrder.Status,
                activeCustomerOrder.PaymentStatus,
                activeCustomerOrder.CreatedAt,
                estimatedPrepMinutes,
                prepStartedAt = activeCustomerOrder.PrepStartedAt
            };

        return Ok(new
        {
            tableNumber,
            isBooked,
            status = isBooked ? "Booked" : "Available",
            activeOrder = activeOrderPayload
        });
    }

    // ---------- POST /api/payments/demo/MR-261217-1234?phone=... (development only) ----------
    [HttpPost("api/payments/demo/{orderNumber}")]
    public async Task<IActionResult> DemoPay(string orderNumber, [FromQuery] string? phone, [FromBody] DemoPayInput input)
    {
        if (!env.IsDevelopment())
            return NotFound();

        var order = await FindOrder(orderNumber, phone, track: true);
        if (order is null)
            return NotFound(new { message = "Order not found." });
        if (order.PaymentMethod == PaymentMethods.Cash || IsPosPayment(order.PaymentMethod))
            return Bad("This order is paid at the table.");
        if (order.PaymentStatus == PaymentStatuses.Paid)
            return Ok(ToView(order));
        if (order.Status == OrderStatuses.Cancelled)
            return Bad("This order was cancelled.");

        if (input.Success)
        {
            order.PaymentStatus = PaymentStatuses.Paid;
            order.PaidAt = DateTime.UtcNow;
            order.Status = OrderStatuses.Confirmed;
        }
        else
        {
            order.PaymentStatus = PaymentStatuses.Failed;
        }

        await db.SaveChangesAsync();
        return Ok(ToView(order));
    }

    // ---------- helpers ----------
    private async Task<CustomerOrder?> FindOrder(string orderNumber, string? phone, bool track)
    {
        IQueryable<CustomerOrder> query = db.CustomerOrders.Include(o => o.Items);
        if (!track) query = query.AsNoTracking();

        var order = await query.FirstOrDefaultAsync(o => o.OrderNumber == orderNumber);
        // Phone acts as the lookup key so another customer cannot read this order
        return order is not null && order.CustomerPhone == CleanPhone(phone) ? order : null;
    }

    private static (string? Error, decimal UnitPrice, string OptionsText) PriceLine(
        FoodItem food, List<SelectionInput>? selections)
    {
        var chosenGroups = selections ?? new List<SelectionInput>();
        var knownGroups = food.OptionGroups.Select(g => g.Name.Trim().ToLowerInvariant()).ToHashSet();

        foreach (var s in chosenGroups)
        {
            if ((s.Labels?.Count ?? 0) > 0 && !knownGroups.Contains((s.Group ?? "").Trim().ToLowerInvariant()))
                return ($"'{s.Group}' is not an option of {food.Name}.", 0, "");
        }

        decimal unit = food.BasePrice;
        var parts = new List<string>();

        foreach (var group in food.OptionGroups)
        {
            var chosen = chosenGroups
                .Where(s => string.Equals(s.Group?.Trim(), group.Name.Trim(), StringComparison.OrdinalIgnoreCase))
                .SelectMany(s => s.Labels ?? new List<string>())
                .Distinct()
                .ToList();

            if (chosen.Count == 0)
            {
                if (group.Required)
                    return ($"Please choose {group.Name} for {food.Name}.", 0, "");
                continue;
            }

            if (!group.MultiSelect && chosen.Count > 1)
                return ($"Choose only one {group.Name} for {food.Name}.", 0, "");

            foreach (var label in chosen)
            {
                var value = group.Values.FirstOrDefault(v => v.Label == label);
                if (value is null)
                    return ($"'{label}' is not a choice of {group.Name}.", 0, "");
                unit += value.ExtraPrice;
            }

            parts.Add(string.Join(", ", chosen));
        }

        return (null, unit, string.Join(" · ", parts));
    }

    private static OrderView ToView(CustomerOrder o) => new(
        o.OrderNumber,
        o.TableNumber,
        o.CustomerName,
        o.Status,
        o.PaymentMethod,
        o.PaymentStatus,
        o.Subtotal,
        o.DiscountAmount,
        o.ServiceChargeAmount,
        o.TaxAmount,
        o.Total,
        o.CouponCode,
        o.CreatedAt,
        o.PaymentMethod != PaymentMethods.Cash
            && !IsPosPayment(o.PaymentMethod)
            && o.PaymentStatus != PaymentStatuses.Paid
            && o.Status != OrderStatuses.Cancelled,
        10,
        30,
        o.Items.Select(i => new OrderItemView(
            i.FoodName, i.Quantity, i.UnitPrice, i.LineTotal, i.OptionsText, i.Note)).ToList());
}
