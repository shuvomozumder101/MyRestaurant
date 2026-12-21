namespace MyRestaurant.Api.Dtos;

public record CategoryRequest(string Name, string? ImageUrl, int SortOrder, bool IsActive = true);
public record CategoryResponse(int Id, string Name, string? ImageUrl, int SortOrder, bool IsActive);
public record OptionValueDto(string Label, decimal ExtraPrice);
public record OptionGroupDto(string Name, bool IsRequired, bool AllowMultiple, List<OptionValueDto> Values);
public record OptionValueResponse(int Id, string Label, decimal ExtraPrice);
public record OptionGroupResponse(int Id, string Name, bool IsRequired, bool AllowMultiple, List<OptionValueResponse> Values);

// ---------- Food item ----------
public record FoodItemRequest(
    int CategoryId,
    string Name,
    string? Description,
    string? ImageUrl,
    decimal BasePrice,
    bool IsVeg,
    bool IsAvailable,
    List<OptionGroupDto>? OptionGroups);

public record FoodItemResponse(
    int Id,
    int CategoryId,
    string Name,
    string? Description,
    string? ImageUrl,
    decimal BasePrice,
    bool IsVeg,
    bool IsAvailable,
    List<OptionGroupResponse> OptionGroups);

public record AvailabilityRequest(bool IsAvailable);