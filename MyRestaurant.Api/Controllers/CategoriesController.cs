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
    public async Task<IActionResult> GetCategories()
    {
        var list = await db.Categories
            .AsNoTracking()
            .OrderBy(c => c.Order)
            .ThenBy(c => c.Id)
            .ToListAsync();

        return Ok(list);
    }

    [HttpPost("api/admin/categories")]
    [Authorize]
    public async Task<IActionResult> CreateCategory([FromBody] CategoryUpsertRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Name))
            return BadRequest(new { message = "Category name is required." });

        var cat = new Category
        {
            Name = req.Name.Trim(),
            Image = string.IsNullOrWhiteSpace(req.Image) ? null : req.Image.Trim(),
            Order = req.Order
        };

        db.Categories.Add(cat);
        await db.SaveChangesAsync();
        return Ok(cat);
    }

    [HttpPut("api/admin/categories/{id:int}")]
    [Authorize]
    public async Task<IActionResult> UpdateCategory(int id, [FromBody] CategoryUpsertRequest req)
    {
        var cat = await db.Categories.FindAsync(id);
        if (cat is null) return NotFound();

        if (string.IsNullOrWhiteSpace(req.Name))
            return BadRequest(new { message = "Category name is required." });

        cat.Name = req.Name.Trim();
        cat.Image = string.IsNullOrWhiteSpace(req.Image) ? null : req.Image.Trim();
        cat.Order = req.Order;

        await db.SaveChangesAsync();
        return Ok(cat);
    }

    [HttpDelete("api/admin/categories/{id:int}")]
    [Authorize]
    public async Task<IActionResult> DeleteCategory(int id)
    {
        var cat = await db.Categories.FindAsync(id);
        if (cat is null) return NotFound();

        db.Categories.Remove(cat);
        await db.SaveChangesAsync();
        return NoContent();
    }
}
