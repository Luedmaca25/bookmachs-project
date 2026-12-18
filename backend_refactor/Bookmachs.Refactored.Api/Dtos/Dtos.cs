using System;

namespace Bookmachs.Refactored.Api.Dtos;

public class AuthResponseDto
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? LastName { get; set; }
    public string? ProfileName { get; set; }
    public string? Username { get; set; }
    public string? Bio { get; set; }
    public DateTime? BirthDate { get; set; }
    public string? Gender { get; set; }
    public bool IsPhoneVerified { get; set; }
    public string? DocumentoIdentidad { get; set; }
    public string? Pais { get; set; }
    public string? Telefono { get; set; }
    public string? ProfileImageUrl { get; set; }
    public string Role { get; set; } = string.Empty;
    public bool IsPremium { get; set; }
    public string SubscriptionPlan { get; set; } = "Free";
    public DateTime? SubscriptionEndDate { get; set; }
    public bool IsSubscriptionCancelled { get; set; }
    public string Token { get; set; } = string.Empty;
}

public class UserProfileDto
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? LastName { get; set; }
    public string? ProfileName { get; set; }
    public string? Username { get; set; }
    public string? Bio { get; set; }
    public DateTime? BirthDate { get; set; }
    public string? Gender { get; set; }
    public bool IsPhoneVerified { get; set; }
    public string? DocumentoIdentidad { get; set; }
    public string? Pais { get; set; }
    public string? Telefono { get; set; }
    public string? ProfileImageUrl { get; set; }
    public bool IsPremium { get; set; }
    public string SubscriptionPlan { get; set; } = "Free";
    public DateTime? SubscriptionEndDate { get; set; }
    public bool IsSubscriptionCancelled { get; set; }
    public string Role { get; set; } = "User";
    public System.Collections.Generic.List<string> Preferences { get; set; } = new System.Collections.Generic.List<string>();
    public int DailySwipesConsumed { get; set; }
    public int DailySwipeLimit { get; set; }
    public DateTime? UnlimitedLikesUntil { get; set; }
    public bool HasUnlimitedLikes => UnlimitedLikesUntil.HasValue && UnlimitedLikesUntil.Value > DateTime.UtcNow;
    public DateTime? BooksBoostedUntil { get; set; }
    public bool HasBooksBoosted => BooksBoostedUntil.HasValue && BooksBoostedUntil.Value > DateTime.UtcNow;
    public DateTime? MatchPassUntil { get; set; }
    public bool HasMatchPass => IsPremium || (MatchPassUntil.HasValue && MatchPassUntil.Value > DateTime.UtcNow);
    public int ExtraCatalogSearchesGranted { get; set; }
    public int TotalSwipesLifetime { get; set; }
}

public class AdminUserDetailDto
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string DocumentoIdentidad { get; set; } = string.Empty;
    public string Pais { get; set; } = string.Empty;
    public string Telefono { get; set; } = string.Empty;
    public string? ProfileImageUrl { get; set; }
    public bool IsPremium { get; set; }
    public string SubscriptionPlan { get; set; } = "Free";
    public DateTime? SubscriptionEndDate { get; set; }
    public bool IsSubscriptionCancelled { get; set; }
    public string Role { get; set; } = "User";
    public bool IsBlocked { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? LastAccessAt { get; set; }
    public int TotalSessionsCount { get; set; }
    public double AverageSessionDurationSeconds { get; set; }
    public int TotalTimeSpentSeconds { get; set; }
    public int BooksCount { get; set; }
    public System.Collections.Generic.List<string> Preferences { get; set; } = new System.Collections.Generic.List<string>();
}

public class SubscriptionCancelResultDto
{
    public bool Success { get; set; }
    public string Message { get; set; } = string.Empty;
    public DateTime? EndDate { get; set; }
}

public class SwipeStatusDto
{
    public int SwipesConsumed { get; set; }
    public int SwipeLimit { get; set; }
    public bool LimitReached { get; set; }
}

public class BookDto
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Author { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string? PublicationDescription { get; set; }
    public string Condition { get; set; } = string.Empty;
    public string? Category { get; set; }
    public string? ImageUrl { get; set; }
    public decimal BaseValue { get; set; }
    public bool IsInternalStock { get; set; }
    public bool IsAvailable { get; set; }
    public bool IsFallbackCategory { get; set; }
    public Guid? OwnerId { get; set; }
    public string? OwnerProfileName { get; set; }
    public string? OwnerUsername { get; set; }
    public string ExchangeStatus { get; set; } = "Available";
    public bool IsDoubleExchangeCommitment { get; set; }
    public DateTime? DoubleExchangeCommitmentUntil { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class GlobalSettingsDto
{
    public int Id { get; set; }
    public int DailySwipeLimitFree { get; set; }
    public int DailySwipeLimitPremium { get; set; }
    public int MonthlyMatchLimitFree { get; set; } = 2;
    public int MonthlyMatchLimitPremium { get; set; } = 5;
    public decimal BasicPlanPriceUsd { get; set; }
    public decimal PremiumPlanPriceUsd { get; set; }
    public decimal PremiumProPlanPriceUsd { get; set; } = 14990.0m;
    public int SearchKeywordsLimitPremium { get; set; } = 10;
    public int CatalogSearchLimitPremium { get; set; } = 10;
    public decimal FeePercentage { get; set; }
    public decimal MinFeeAmount { get; set; }
    public decimal MaxFeeAmount { get; set; }
    public bool EnableDoubleExchange { get; set; } = true;

    // Precios de Complementos y Pases Especiales (CLP)
    public decimal PricePremium24h { get; set; } = 2990.0m;
    public decimal PriceUnlimitedLikes24h { get; set; } = 1990.0m;
    public decimal PriceAuthorSearches10 { get; set; } = 990.0m;
    public decimal PriceBookBoost48h { get; set; } = 490.0m;
    public decimal PriceMatchPassWeek { get; set; } = 2990.0m;
    public decimal PriceMatchPassDayPromo { get; set; } = 990.0m;
    public decimal PriceFlechazos1h { get; set; } = 3990.0m;
    public decimal PriceLluviaLibros1h { get; set; } = 3990.0m;
    public int MatchPassPromoSwipesThreshold { get; set; } = 200;
    public int MatchPassPromoMinInterestedThreshold { get; set; } = 2;

    public DateTime LastUpdatedAt { get; set; }
}

public class CatalogSearchStatusDto
{
    public int SearchesConsumed { get; set; }
    public int SearchLimit { get; set; }
    public int SearchesRemaining => Math.Max(0, SearchLimit - SearchesConsumed);
    public bool LimitReached => SearchesConsumed >= SearchLimit;
}

public class PreferenceCategoryMappingDto
{
    public int Id { get; set; }
    public int CategoryId { get; set; }
    public string CategoryName { get; set; } = string.Empty;
    public int? SubcategoryId { get; set; }
    public string? SubcategoryName { get; set; }
}

public class CreatePreferenceMappingRequest
{
    public int CategoryId { get; set; }
    public string CategoryName { get; set; } = string.Empty;
    public int? SubcategoryId { get; set; }
    public string? SubcategoryName { get; set; }
}

public class MasterPreferenceTagDto
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public List<PreferenceCategoryMappingDto> MappedCategories { get; set; } = new();
}

public class CreatePreferenceTagRequest
{
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public List<CreatePreferenceMappingRequest> MappedCategories { get; set; } = new();
}

public class UpdatePreferenceTagRequest
{
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public List<CreatePreferenceMappingRequest> MappedCategories { get; set; } = new();
}

public class EcolecturaSubcategoryDto
{
    public int SubcategoryId { get; set; }
    public string SubcategoryName { get; set; } = string.Empty;
    public bool Activo { get; set; }
}

public class EcolecturaCategoryTreeDto
{
    public int CategoryId { get; set; }
    public string CategoryName { get; set; } = string.Empty;
    public bool Activo { get; set; }
    public List<EcolecturaSubcategoryDto> Subcategories { get; set; } = new();
}

public class GlobalExchangeHistoryDto
{
    public Guid Id { get; set; }
    public string RequesterName { get; set; } = string.Empty;
    public string OwnerName { get; set; } = string.Empty;
    public string BookTitle { get; set; } = string.Empty;
    public string BookAuthor { get; set; } = string.Empty;
    public string BookImageUrl { get; set; } = string.Empty;
    public string LogisticsMethod { get; set; } = string.Empty;
    public string? ReviewComment { get; set; }
    public int? ReviewRating { get; set; }
    public DateTime CompletedAt { get; set; }
}

public class UserImpactMetricsDto
{
    public int UserBooksExchanged { get; set; }
    public int UserBooksDonated { get; set; }
    public int UserTotalBooks { get; set; } // Exchanged + Donated
    public double UserCo2AvoidedKg { get; set; }
    public double UserEquivalentTrees { get; set; }

    public int CommunityTotalBooks { get; set; }
    public double CommunityCo2AvoidedKg { get; set; }
    public double CommunityEquivalentTrees { get; set; }
}

public class SwipeResultDto
{
    public bool Success { get; set; }
    public int SwipesConsumed { get; set; }
    public int SwipeLimit { get; set; }
    public string? ErrorCode { get; set; }
    public string? Message { get; set; }
    public bool IsMatch { get; set; }
    public Guid? MatchTransactionId { get; set; }
}

public class ReservationResultDto
{
    public Guid BookId { get; set; }
    public string BookTitle { get; set; } = string.Empty;
    public Guid ReservedByUserId { get; set; }
    public DateTime ReservedUntil { get; set; }
    public bool Success { get; set; }
    public string Message { get; set; } = string.Empty;
}

public class CheckoutResultDto
{
    public bool Success { get; set; }
    public string? PaymentHoldId { get; set; }
    public string? PaymentStatus { get; set; }
    public string? Message { get; set; }
}

public class WebpayStartResultDto
{
    public bool Success { get; set; }
    public string? Token { get; set; }
    public string? RedirectUrl { get; set; }
    public string? Message { get; set; }
    public bool FeeCoveredByPlan { get; set; } = false;
}

public class WebpayConfirmResultDto
{
    public bool Success { get; set; }
    public string? MatchTransactionId { get; set; }
    public string? PaymentStatus { get; set; }
    public string? Message { get; set; }
}

public class LogisticsResultDto
{
    public bool Success { get; set; }
    public string? LogisticsStatus { get; set; }
    public string? LogisticsMethod { get; set; }
    public string? Message { get; set; }
}

public class FeeEstimationDto
{
    public Guid BookId { get; set; }
    public string BookTitle { get; set; } = string.Empty;
    public decimal BaseValue { get; set; }
    public decimal FeePercentage { get; set; }
    public decimal RawFee { get; set; }
    public decimal MinFeeAmount { get; set; }
    public decimal MaxFeeAmount { get; set; }
    public decimal FinalFee { get; set; }
    public bool IsCrossBorder { get; set; }
    public string RequesterCountry { get; set; } = string.Empty;
    public string OwnerCountry { get; set; } = string.Empty;
}

public class MatchTransactionDto
{
    public Guid Id { get; set; }
    public Guid RequesterUserId { get; set; }
    public string RequesterName { get; set; } = string.Empty;
    public Guid BookId { get; set; }
    public string BookTitle { get; set; } = string.Empty;
    public string BookAuthor { get; set; } = string.Empty;
    public string BookImageUrl { get; set; } = string.Empty;
    public string BookCondition { get; set; } = string.Empty;
    public string? BookDescription { get; set; }
    public string? BookPublicationDescription { get; set; }
    public Guid? OwnerUserId { get; set; }
    public string OwnerName { get; set; } = string.Empty;
    public string? OwnerProfileName { get; set; }
    public string? OwnerUsername { get; set; }
    public decimal FeeAmount { get; set; }
    public string PaymentStatus { get; set; } = "Pending";
    public string LogisticsStatus { get; set; } = "Pending";
    public string? LogisticsMethod { get; set; }
    public string? ShippingAddress { get; set; }
    public bool IsCrossBorder { get; set; }
    public bool IsAvailable { get; set; } = true;
    public bool IsInternalStock { get; set; } = false;
    public DateTime CreatedAt { get; set; }
}

public class WebhookProcessResultDto
{
    public bool Success { get; set; }
    public string? Message { get; set; }
    public string? UserId { get; set; }
    public string? SubscriptionPlan { get; set; }
}

public class ExchangeQuotaDto
{
    public int ExchangesConsumed { get; set; }
    public int MonthlyLimit { get; set; }
    public bool LimitReached { get; set; }
    public int DonationsConsumed { get; set; }
    public int MonthlyDonationLimit { get; set; } = 2;
    public bool DonationLimitReached { get; set; }
    public int DoubleExchangesConsumed { get; set; }
    public int MonthlyDoubleExchangeLimit { get; set; } = 2;
    public bool DoubleExchangeLimitReached { get; set; }
    public bool EnableDoubleExchange { get; set; } = true;
    public bool IsPremium { get; set; }
    public string PlanName { get; set; } = "Plan Gratuito";
    public string SubscriptionPlan { get; set; } = "Free";
    public int IncludedFeesTotal { get; set; } = 0;
    public int IncludedFeesConsumed { get; set; } = 0;
    public int IncludedFeesRemaining => Math.Max(0, IncludedFeesTotal - IncludedFeesConsumed);
    public bool CurrentExchangeHasFeeIncluded => IncludedFeesRemaining > 0;
    public DateTime CycleStartDate { get; set; }
    public DateTime CycleEndDate { get; set; }
}

public class CreateSupportTicketDto
{
    public string Name { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string Category { get; set; } = "general";
    public string Subject { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public Guid? TransactionId { get; set; }
    public bool IsUrgent { get; set; }
}

public class SupportTicketResponseDto
{
    public bool Success { get; set; }
    public string TicketId { get; set; } = string.Empty;
    public string Priority { get; set; } = "Normal";
    public string EstimatedResponseTime { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public bool HasWhatsAppAccess { get; set; }
    public string? WhatsAppUrl { get; set; }
}

public class AddonWebpayStartRequest
{
    public string AddonType { get; set; } = string.Empty; // Premium24h, UnlimitedLikes24h, AuthorSearches10, BookBoost48h, MatchPassWeek, MatchPassDayPromo
    public string ReturnUrl { get; set; } = string.Empty;
    public Guid? TargetBookId { get; set; }
}

public class AddonWebpayStartResultDto
{
    public bool Success { get; set; }
    public string? Token { get; set; }
    public string? RedirectUrl { get; set; }
    public string? Message { get; set; }
    public string? BuyOrder { get; set; }
}

public class MatchPassItemDto
{
    public Guid BookId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Author { get; set; } = string.Empty;
    public string? ImageUrl { get; set; }
    public string Condition { get; set; } = "Good";
    public string? Category { get; set; }
    public bool IsInternalStock { get; set; }
    public string SourceType { get; set; } = "StockBookmachs"; // "UserLike" or "StockBookmachs"
    public string? LikerUserName { get; set; }
    public string? TargetOfferedBookTitle { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class MatchPassResultDto
{
    public bool HasAccess { get; set; }
    public bool IsBlurred { get; set; }
    public int TotalCount { get; set; }
    public int UserLikesCount { get; set; }
    public int StockBooksCount { get; set; }
    public DateTime? MatchPassExpiresAt { get; set; }
    public System.Collections.Generic.List<MatchPassItemDto> Items { get; set; } = new();
}

public class ProfileStatsDto
{
    public int BooksCount { get; set; }
    public int CompletedExchangesCount { get; set; }
    public int FollowersCount { get; set; }
}

public class PublicProfileDto
{
    public Guid UserId { get; set; }
    public string ProfileName { get; set; } = string.Empty;
    public string? Username { get; set; }
    public string? Bio { get; set; }
    public string? ProfileImageUrl { get; set; }
    public int BooksCount { get; set; }
    public int CompletedExchangesCount { get; set; }
    public int FollowersCount { get; set; }
    public bool IsFollowing { get; set; }
    public bool IsOwnProfile { get; set; }
    public string? AffinityLabel { get; set; }
    public List<string> SharedPreferences { get; set; } = new();
    public List<BookDto> AvailableBooks { get; set; } = new();
}

public class UpdateBookRequest
{
    public string Title { get; set; } = string.Empty;
    public string Author { get; set; } = string.Empty;
    public string Condition { get; set; } = string.Empty;
    public string? Category { get; set; }
    public string? Description { get; set; }
    public string? PublicationDescription { get; set; }
}


