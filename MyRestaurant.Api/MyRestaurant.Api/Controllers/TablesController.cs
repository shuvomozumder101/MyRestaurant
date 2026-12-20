using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Data;
using MyRestaurant.Api.Dtos;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Controllers;

[ApiController]
[Route("api/admin/tables")]
[Authorize]
public class TablesController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll()
    {
        return Ok(await db.Tables.OrderBy(t => t.TableNumber).ToListAsync());
    }

    [HttpPost("generate")]
    public async Task<IActionResult> Generate([FromBody] GenerateTablesRequest req)
    {
        var count = Math.Clamp(req.Count, 1, 200);
        var seats = Math.Clamp(req.Seats, 1, 20);

        var existingNumbers = await db.Tables.Select(t => t.TableNumber).ToHashSetAsync();
        int nextNum = 1;
        int created = 0;

        while (created < count)
        {
            if (!existingNumbers.Contains(nextNum))
            {
                db.Tables.Add(new RestaurantTable
                {
                    TableNumber = nextNum,
                    Seats = seats,
                    QrUrl = $"/menu?table={nextNum}",
                    Status = TableStatus.Free
                });
                created++;
            }
            nextNum++;
        }

        await db.SaveChangesAsync();
        return Ok(await db.Tables.OrderBy(t => t.TableNumber).ToListAsync());
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var table = await db.Tables.FindAsync(id);
        if (table is null) return NotFound();
        db.Tables.Remove(table);
        await db.SaveChangesAsync();
        return NoContent();
    }
}
