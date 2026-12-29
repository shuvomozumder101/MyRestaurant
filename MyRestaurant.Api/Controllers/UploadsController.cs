using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MyRestaurant.Api.Controllers;

[ApiController]
[Authorize]
public class UploadsController(IWebHostEnvironment env, ILogger<UploadsController> logger) : ControllerBase
{
    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp", ".gif"
    };

    private const long MaxBytes = 5 * 1024 * 1024; // 5 MB

    // POST /api/admin/uploads   (form field name: file)
    [HttpPost("api/admin/uploads")]
    [RequestSizeLimit(MaxBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxBytes)]
    public async Task<IActionResult> Upload([FromForm] IFormFile? file, CancellationToken ct)
    {
        if (file is null || file.Length == 0)
            return BadRequest(new { message = "Please choose an image." });

        if (file.Length > MaxBytes)
            return BadRequest(new { message = "Image must be 5 MB or smaller." });

        if (string.IsNullOrWhiteSpace(file.ContentType) ||
            !file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { message = "Invalid image content type." });

        var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!AllowedExtensions.Contains(extension))
            return BadRequest(new { message = "Only JPG, PNG, WEBP or GIF images are allowed." });

        var webRoot = !string.IsNullOrWhiteSpace(env.WebRootPath)
            ? env.WebRootPath
            : Path.Combine(env.ContentRootPath, "wwwroot");

        var folder = Path.Combine(webRoot, "uploads");
        Directory.CreateDirectory(folder);

        var fileName = $"{Guid.NewGuid():N}{extension}";
        var fullPath = Path.Combine(folder, fileName);

        try
        {
            await using var stream = new FileStream(
                fullPath,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None);

            await file.CopyToAsync(stream, ct);
        }
        catch
        {
            if (System.IO.File.Exists(fullPath))
            {
                try { System.IO.File.Delete(fullPath); } catch { /* ignore cleanup error */ }
            }
            throw;
        }

        logger.LogInformation("Uploaded image to {FullPath}", fullPath);

        return Ok(new { url = $"/uploads/{fileName}" });
    }
}
