using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Dtos;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
public class CatalogController(AppDbContext db) : ControllerBase
{
    [HttpGet("api/categories")]
    public async Task<IActionResult> GetCategories(CancellationToken ct)
    {
        var list = await db.Categories
            .AsNoTracking()
            .OrderBy(c => c.Order)
            .ThenBy(c => c.Id)
            .ToListAsync(ct);

        return Ok(list);
    }

    [HttpGet("api/admin/categories/{id:int}")]
    [Authorize]
    public async Task<IActionResult> GetCategoryById(int id, CancellationToken ct)
    {
        var cat = await db.Categories
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == id, ct);

        return cat is null ? NotFound() : Ok(cat);
    }

    [HttpPost("api/admin/categories")]
    [Authorize]
    public async Task<IActionResult> CreateCategory(
        [FromBody] CategoryUpsertRequest req,
        CancellationToken ct)
    {
        var name = req.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name))
            return BadRequest(new { message = "Category name is required." });

        var cat = new Category
        {
            Name = name,
            Image = NormalizeImage(req.Image),
            Order = req.Order
        };

        db.Categories.Add(cat);
        await db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetCategoryById), new { id = cat.Id }, cat);
    }

    [HttpPut("api/admin/categories/{id:int}")]
    [Authorize]
    public async Task<IActionResult> UpdateCategory(
        int id,
        [FromBody] CategoryUpsertRequest req,
        CancellationToken ct)
    {
        var cat = await db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (cat is null) return NotFound();

        var name = req.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name))
            return BadRequest(new { message = "Category name is required." });

        cat.Name = name;
        cat.Image = NormalizeImage(req.Image);
        cat.Order = req.Order;

        await db.SaveChangesAsync(ct);
        return Ok(cat);
    }

    [HttpDelete("api/admin/categories/{id:int}")]
    [Authorize]
    public async Task<IActionResult> DeleteCategory(int id, CancellationToken ct)
    {
        var cat = await db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (cat is null) return NotFound();

        var hasItems = await db.FoodItems.AnyAsync(f => f.CategoryId == id, ct);
        if (hasItems)
        {
            return Conflict(new
            {
                message = "Cannot delete a category that still has food items. Move or delete those items first."
            });
        }

        db.Categories.Remove(cat);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    private static string? NormalizeImage(string? image)
    {
        if (string.IsNullOrWhiteSpace(image))
            return null;

        var trimmed = image.Trim();
        // Blob/data URLs should not be persisted as category image URLs
        if (trimmed.StartsWith("blob:", StringComparison.OrdinalIgnoreCase))
            return null;

        return trimmed;
    }
}
