using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
public class FoodItemsController(AppDbContext db) : ControllerBase
{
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
    public async Task<IActionResult> GetAll([FromQuery] int? categoryId, [FromQuery] bool? onlyAvailable)
    {
        var query = db.FoodItems
            .AsNoTracking()
            .Include(i => i.Category)
            .Include(i => i.OptionGroups)
            .ThenInclude(g => g.Values)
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
            .ToListAsync();

        return Ok(items);
    }

    [HttpGet("api/items/{id:int}")]
    public async Task<IActionResult> GetById(int id)
    {
        var item = await db.FoodItems
            .AsNoTracking()
            .Include(i => i.Category)
            .Include(i => i.OptionGroups)
            .ThenInclude(g => g.Values)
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
            .FirstOrDefaultAsync();

        return item is null ? NotFound() : Ok(item);
    }

    [HttpPost("api/admin/items")]
    [Authorize]
    public async Task<IActionResult> Create([FromBody] FoodItemUpsertInput input)
    {
        if (string.IsNullOrWhiteSpace(input.Name))
            return BadRequest(new { message = "Item name is required." });

        if (input.BasePrice < 0)
            return BadRequest(new { message = "Base price cannot be negative." });

        if (input.DiscountPrice is < 0)
            return BadRequest(new { message = "Offer price cannot be negative." });

        var categoryExists = await db.Categories.AnyAsync(c => c.Id == input.CategoryId);
        if (!categoryExists)
            return BadRequest(new { message = "Selected category does not exist." });

        var entity = MapToEntity(input);
        db.FoodItems.Add(entity);
        await db.SaveChangesAsync();

        return await GetById(entity.Id);
    }

    [HttpPut("api/admin/items/{id:int}")]
    [Authorize]
    public async Task<IActionResult> Update(int id, [FromBody] FoodItemUpsertInput input)
    {
        var existing = await db.FoodItems
            .Include(i => i.OptionGroups)
            .ThenInclude(g => g.Values)
            .FirstOrDefaultAsync(i => i.Id == id);

        if (existing is null)
            return NotFound();

        if (string.IsNullOrWhiteSpace(input.Name))
            return BadRequest(new { message = "Item name is required." });

        if (input.BasePrice < 0)
            return BadRequest(new { message = "Base price cannot be negative." });

        if (input.DiscountPrice is < 0)
            return BadRequest(new { message = "Offer price cannot be negative." });

        var categoryExists = await db.Categories.AnyAsync(c => c.Id == input.CategoryId);
        if (!categoryExists)
            return BadRequest(new { message = "Selected category does not exist." });

        existing.CategoryId = input.CategoryId;
        existing.Name = input.Name.Trim();
        existing.Description = input.Description?.Trim() ?? string.Empty;
        existing.Image = string.IsNullOrWhiteSpace(input.Image) ? null : input.Image.Trim();
        existing.BasePrice = input.BasePrice;
        existing.DiscountPrice = input.DiscountPrice;
        existing.IsVeg = input.IsVeg;
        existing.Available = input.Available;

        db.OptionGroups.RemoveRange(existing.OptionGroups);
        existing.OptionGroups = BuildOptionGroups(input.OptionGroups);

        await db.SaveChangesAsync();
        return await GetById(existing.Id);
    }

    [HttpDelete("api/admin/items/{id:int}")]
    [Authorize]
    public async Task<IActionResult> Delete(int id)
    {
        var item = await db.FoodItems.FindAsync(id);
        if (item is null)
            return NotFound();

        db.FoodItems.Remove(item);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private static FoodItem MapToEntity(FoodItemUpsertInput input) => new()
    {
        CategoryId = input.CategoryId,
        Name = input.Name.Trim(),
        Description = input.Description?.Trim() ?? string.Empty,
        Image = string.IsNullOrWhiteSpace(input.Image) ? null : input.Image.Trim(),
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
