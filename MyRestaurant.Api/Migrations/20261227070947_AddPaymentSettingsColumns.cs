using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyRestaurant.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddPaymentSettingsColumns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                ALTER TABLE "Settings"
                    ALTER COLUMN "PosBanksCsv" DROP NOT NULL,
                    ADD COLUMN IF NOT EXISTS "PaymentMethodsJson" text NULL,
                    ADD COLUMN IF NOT EXISTS "WebhookSecretEncrypted" text NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                ALTER TABLE "Settings"
                    DROP COLUMN IF EXISTS "PaymentMethodsJson";
                """);
        }
    }
}
