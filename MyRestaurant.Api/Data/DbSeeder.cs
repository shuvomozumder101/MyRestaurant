using Microsoft.EntityFrameworkCore;
using MyRestaurant.Api.Models;

namespace MyRestaurant.Api.Data;

public static class DbSeeder
{
    public static async Task SeedAsync(AppDbContext db)
    {
        if (!await db.AdminUsers.AnyAsync())
        {
            db.AdminUsers.Add(new AdminUser
            {
                Name = "Admin",
                Email = "admin@gmail.com",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("admin"),
                Role = StaffRole.Admin,
                IsActive = true
            });
        }

        if (!await db.Settings.AnyAsync())
        {
            db.Settings.Add(new RestaurantSettings
            {
                Id = 1,
                TaxEnabled = true,
                TaxPercent = 5m,
                ServiceChargeEnabled = true,
                ServiceChargePercent = 5m,
                DefaultPrepMinutes = 20
            });
        }

        if (!await db.Categories.AnyAsync())
        {
            var burgers = new Category { Name = "Burgers", Order = 1 };
            var pizza = new Category { Name = "Pizza", Order = 2 };
            var drinks = new Category { Name = "Drinks", Order = 3 };

            db.Categories.AddRange(burgers, pizza, drinks);
            await db.SaveChangesAsync();

            db.FoodItems.AddRange(
                new FoodItem
                {
                    CategoryId = burgers.Id,
                    Name = "Smoky Beef Burger",
                    Description = "Juicy beef patty, melted cheddar, house sauce, brioche bun",
                    Image = null,
                    BasePrice = 380m,
                    IsVeg = false,
                    Available = true,
                    OptionGroups =
                    [
                        new OptionGroup
                        {
                            Name = "Size",
                            Required = true,
                            MultiSelect = false,
                            Values =
                            [
                                new OptionValue { Label = "Single", ExtraPrice = 0m },
                                new OptionValue { Label = "Double", ExtraPrice = 140m }
                            ]
                        },
                        new OptionGroup
                        {
                            Name = "Extras",
                            Required = false,
                            MultiSelect = true,
                            Values =
                            [
                                new OptionValue { Label = "Extra Cheese", ExtraPrice = 60m },
                                new OptionValue { Label = "Fried Egg", ExtraPrice = 40m }
                            ]
                        }
                    ]
                },
                new FoodItem
                {
                    CategoryId = pizza.Id,
                    Name = "Peri-Peri Chicken Pizza",
                    Description = "Spicy grilled chicken, mozzarella, bell peppers, herbs",
                    Image = null,
                    BasePrice = 690m,
                    IsVeg = false,
                    Available = true
                },
                new FoodItem
                {
                    CategoryId = drinks.Id,
                    Name = "Mint Lemon Cooler",
                    Description = "Fresh lime, crushed mint, chilled sparkling soda",
                    Image = null,
                    BasePrice = 150m,
                    IsVeg = true,
                    Available = true
                }
            );
        }

        if (!await db.Tables.AnyAsync())
        {
            for (int i = 1; i <= 10; i++)
            {
                db.Tables.Add(new RestaurantTable
                {
                    TableNumber = i,
                    Seats = i % 2 == 0 ? 4 : 2,
                    QrUrl = $"/menu?table={i}",
                    Status = TableStatus.Free
                });
            }
        }

        await db.SaveChangesAsync();
    }
}
