using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyRestaurant.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddPosBanksToSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "PosBanksCsv",
                table: "Settings",
                type: "text",
                nullable: false,
                defaultValue: "");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PosBanksCsv",
                table: "Settings");
        }
    }
}
