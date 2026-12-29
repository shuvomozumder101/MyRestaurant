using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
public class FoodItemsController(AppDbContext db, IWebHostEnvironment env) : ControllerBase
{
    private static readonly HashSet<string> AllowedImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp", ".gif"
    };

    private const long MaxImageBytes = 5 * 1024 * 1024; // 5 MB

    public record OptionValueInput(string Label, decimal ExtraPrice);

    public record OptionGroupInput(
        string Name,
        bool Required,
        bool MultiSelect,
        List<OptionValueInput>? Values
    );

    public record FoodItemUpsertInput(
        int CategoryId,
        string Name,
        string? Description,
        string? Image,
        decimal BasePrice,
        decimal? DiscountPrice,
        bool IsVeg,
        bool Available,
        List<OptionGroupInput>? OptionGroups
    );

    [HttpGet("api/items")]
    public async Task<IActionResult> GetAll(
        [FromQuery] int? categoryId,
        [FromQuery] bool? onlyAvailable,
        CancellationToken ct)
    {
        var query = db.FoodItems
            .AsNoTracking()
            .AsQueryable();

        if (categoryId.HasValue && categoryId.Value > 0)
            query = query.Where(i => i.CategoryId == categoryId.Value);

        if (onlyAvailable == true)
            query = query.Where(i => i.Available);

        var items = await query
            .OrderBy(i => i.Id)
            .Select(i => new
            {
                i.Id,
                i.CategoryId,
                CategoryName = i.Category != null ? i.Category.Name : null,
                i.Name,
                i.Description,
                i.Image,
                i.BasePrice,
                i.DiscountPrice,
                i.IsVeg,
                i.Available,
                OptionGroups = i.OptionGroups.Select(g => new
                {
                    g.Id,
                    g.FoodItemId,
                    g.Name,
                    g.Required,
                    g.MultiSelect,
                    Values = g.Values.Select(v => new
                    {
                        v.Id,
                        v.Label,
                        v.ExtraPrice
                    })
                })
            })
            .ToListAsync(ct);

        return Ok(items);
    }

    [HttpGet("api/items/{id:int}")]
    public async Task<IActionResult> GetById(int id, CancellationToken ct)
    {
        var item = await db.FoodItems
            .AsNoTracking()
            .Where(i => i.Id == id)
            .Select(i => new
            {
                i.Id,
                i.CategoryId,
                CategoryName = i.Category != null ? i.Category.Name : null,
                i.Name,
                i.Description,
                i.Image,
                i.BasePrice,
                i.DiscountPrice,
                i.IsVeg,
                i.Available,
                OptionGroups = i.OptionGroups.Select(g => new
                {
                    g.Id,
                    g.FoodItemId,
                    g.Name,
                    g.Required,
                    g.MultiSelect,
                    Values = g.Values.Select(v => new
                    {
                        v.Id,
                        v.Label,
                        v.ExtraPrice
                    })
                })
            })
            .FirstOrDefaultAsync(ct);

        return item is null ? NotFound() : Ok(item);
    }

    [HttpPost("api/admin/items")]
    [Authorize]
    public async Task<IActionResult> Create([FromBody] FoodItemUpsertInput input, CancellationToken ct)
    {
        var validationError = await ValidateInputAsync(input, ct);
        if (validationError is not null)
            return BadRequest(new { message = validationError });

        var entity = MapToEntity(input);
        db.FoodItems.Add(entity);
        await db.SaveChangesAsync(ct);

        return await GetById(entity.Id, ct);
    }

    [HttpPut("api/admin/items/{id:int}")]
    [Authorize]
    public async Task<IActionResult> Update(int id, [FromBody] FoodItemUpsertInput input, CancellationToken ct)
    {
        var existing = await db.FoodItems
            .Include(i => i.OptionGroups)
            .ThenInclude(g => g.Values)
            .FirstOrDefaultAsync(i => i.Id == id, ct);

        if (existing is null)
            return NotFound();

        var validationError = await ValidateInputAsync(input, ct);
        if (validationError is not null)
            return BadRequest(new { message = validationError });

        existing.CategoryId = input.CategoryId;
        existing.Name = input.Name.Trim();
        existing.Description = input.Description?.Trim() ?? string.Empty;
        existing.Image = NormalizeImage(input.Image);
        existing.BasePrice = input.BasePrice;
        existing.DiscountPrice = input.DiscountPrice;
        existing.IsVeg = input.IsVeg;
        existing.Available = input.Available;

        db.OptionGroups.RemoveRange(existing.OptionGroups);
        existing.OptionGroups = BuildOptionGroups(input.OptionGroups);

        await db.SaveChangesAsync(ct);
        return await GetById(existing.Id, ct);
    }

    [HttpPost("api/admin/items/{id:int}/image")]
    [Authorize]
    [RequestSizeLimit(MaxImageBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxImageBytes)]
    public async Task<IActionResult> UploadItemImage(int id, [FromForm] IFormFile? file, CancellationToken ct)
    {
        var item = await db.FoodItems.FirstOrDefaultAsync(i => i.Id == id, ct);
        if (item is null)
            return NotFound();

        if (file is null || file.Length == 0)
            return BadRequest(new { message = "Please choose an image." });

        if (file.Length > MaxImageBytes)
            return BadRequest(new { message = "Image must be 5 MB or smaller." });

        if (string.IsNullOrWhiteSpace(file.ContentType) ||
            !file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { message = "Invalid image content type." });

        var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!AllowedImageExtensions.Contains(extension))
            return BadRequest(new { message = "Only JPG, PNG, WEBP or GIF images are allowed." });

        var webRoot = !string.IsNullOrWhiteSpace(env.WebRootPath)
            ? env.WebRootPath
            : Path.Combine(env.ContentRootPath, "wwwroot");

        var folder = Path.Combine(webRoot, "uploads", "items");
        Directory.CreateDirectory(folder);

        var fileName = $"{Guid.NewGuid():N}{extension}";
        var fullPath = Path.Combine(folder, fileName);

        await using var stream = new FileStream(fullPath, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        await file.CopyToAsync(stream, ct);

        var url = $"/uploads/items/{fileName}";
        item.Image = url;
        await db.SaveChangesAsync(ct);

        return Ok(new { id = item.Id, image = url });
    }

    [HttpDelete("api/admin/items/{id:int}")]
    [Authorize]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var item = await db.FoodItems.FindAsync([id], ct);
        if (item is null)
            return NotFound();

        db.FoodItems.Remove(item);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    private async Task<string?> ValidateInputAsync(FoodItemUpsertInput input, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(input.Name))
            return "Item name is required.";

        if (input.BasePrice < 0)
            return "Base price cannot be negative.";

        if (input.DiscountPrice is < 0)
            return "Offer price cannot be negative.";

        if (input.DiscountPrice.HasValue && input.DiscountPrice.Value > input.BasePrice)
            return "Offer price cannot be higher than base price.";

        var categoryExists = await db.Categories.AnyAsync(c => c.Id == input.CategoryId, ct);
        if (!categoryExists)
            return "Selected category does not exist.";

        return null;
    }

    private static string? NormalizeImage(string? image)
    {
        if (string.IsNullOrWhiteSpace(image))
            return null;

        var trimmed = image.Trim();
        if (trimmed.StartsWith("blob:", StringComparison.OrdinalIgnoreCase))
            return null;

        return trimmed;
    }

    private static FoodItem MapToEntity(FoodItemUpsertInput input) => new()
    {
        CategoryId = input.CategoryId,
        Name = input.Name.Trim(),
        Description = input.Description?.Trim() ?? string.Empty,
        Image = NormalizeImage(input.Image),
        BasePrice = input.BasePrice,
        DiscountPrice = input.DiscountPrice,
        IsVeg = input.IsVeg,
        Available = input.Available,
        OptionGroups = BuildOptionGroups(input.OptionGroups)
    };

    private static List<OptionGroup> BuildOptionGroups(List<OptionGroupInput>? groups)
    {
        if (groups is null || groups.Count == 0)
            return [];

        return groups
            .Where(g => !string.IsNullOrWhiteSpace(g.Name))
            .Select(g => new OptionGroup
            {
                Name = g.Name.Trim(),
                Required = g.Required,
                MultiSelect = g.MultiSelect,
                Values = (g.Values ?? [])
                    .Where(v => !string.IsNullOrWhiteSpace(v.Label))
                    .Select(v => new OptionValue
                    {
                        Label = v.Label.Trim(),
                        ExtraPrice = Math.Max(0, v.ExtraPrice)
                    })
                    .ToList()
            })
            .ToList();
    }
}
