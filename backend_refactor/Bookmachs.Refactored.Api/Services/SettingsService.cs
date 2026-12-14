using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bookmachs.Refactored.Api.Domain.Entities;
using Bookmachs.Refactored.Api.Dtos;
using Bookmachs.Refactored.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Bookmachs.Refactored.Api.Services;

public interface ISettingsService
{
    Task<GlobalSettingsDto> GetGlobalSettingsAsync(CancellationToken cancellationToken = default);
    Task<GlobalSettingsDto> UpdateGlobalSettingsAsync(GlobalSettingsDto updateDto, CancellationToken cancellationToken = default);
    Task<IEnumerable<MasterPreferenceTagDto>> GetMasterPreferenceTagsAsync(bool onlyActive, CancellationToken cancellationToken = default);
    Task<MasterPreferenceTagDto> CreateMasterPreferenceTagAsync(CreatePreferenceTagRequest request, CancellationToken cancellationToken = default);
    Task<MasterPreferenceTagDto> UpdateMasterPreferenceTagAsync(int id, UpdatePreferenceTagRequest request, CancellationToken cancellationToken = default);
    Task<bool> DeleteMasterPreferenceTagAsync(int id, CancellationToken cancellationToken = default);
    Task<IEnumerable<EcolecturaCategoryTreeDto>> GetEcolecturaCategoryTreeAsync(CancellationToken cancellationToken = default);
    Task SeedDefaultTagsAndMappingsAsync(CancellationToken cancellationToken = default);
}

public class SettingsService : ISettingsService
{
    private readonly BookmachsDbContext _dbContext;
    private readonly EcolecturaDbContext _ecolecturaDbContext;
    private readonly ICategoryHomologationService _homologationService;

    public SettingsService(BookmachsDbContext dbContext, EcolecturaDbContext ecolecturaDbContext, ICategoryHomologationService homologationService)
    {
        _dbContext = dbContext;
        _ecolecturaDbContext = ecolecturaDbContext;
        _homologationService = homologationService;
    }

    public async Task<GlobalSettingsDto> GetGlobalSettingsAsync(CancellationToken cancellationToken = default)
    {
        var settings = await _dbContext.GlobalSettings.FirstOrDefaultAsync(cancellationToken);
        if (settings == null)
        {
            settings = new GlobalSettings
            {
                DailySwipeLimitFree = 40,
                DailySwipeLimitPremium = 1000,
                MonthlyMatchLimitFree = 2,
                MonthlyMatchLimitPremium = 5,
                BasicPlanPriceUsd = 4.99m,
                PremiumPlanPriceUsd = 9.99m,
                SearchKeywordsLimitPremium = 10,
                CatalogSearchLimitPremium = 10,
                FeePercentage = 0.30m,
                MinFeeAmount = 1000m,
                MaxFeeAmount = 9000m,
                EnableDoubleExchange = true,
                LastUpdatedAt = DateTime.UtcNow
            };
            await _dbContext.GlobalSettings.AddAsync(settings, cancellationToken);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        return MapToGlobalSettingsDto(settings);
    }

    public async Task<GlobalSettingsDto> UpdateGlobalSettingsAsync(GlobalSettingsDto updateDto, CancellationToken cancellationToken = default)
    {
        var settings = await _dbContext.GlobalSettings.FirstOrDefaultAsync(cancellationToken);
        if (settings == null)
        {
            settings = new GlobalSettings();
            await _dbContext.GlobalSettings.AddAsync(settings, cancellationToken);
        }

        settings.DailySwipeLimitFree = updateDto.DailySwipeLimitFree;
        settings.DailySwipeLimitPremium = updateDto.DailySwipeLimitPremium;
        settings.MonthlyMatchLimitFree = updateDto.MonthlyMatchLimitFree;
        settings.MonthlyMatchLimitPremium = updateDto.MonthlyMatchLimitPremium;
        settings.BasicPlanPriceUsd = updateDto.BasicPlanPriceUsd;
        settings.PremiumPlanPriceUsd = updateDto.PremiumPlanPriceUsd;
        settings.PremiumProPlanPriceUsd = updateDto.PremiumProPlanPriceUsd > 0 ? updateDto.PremiumProPlanPriceUsd : 14990.0m;
        settings.SearchKeywordsLimitPremium = updateDto.SearchKeywordsLimitPremium > 0 ? updateDto.SearchKeywordsLimitPremium : 10;
        settings.CatalogSearchLimitPremium = updateDto.CatalogSearchLimitPremium > 0 ? updateDto.CatalogSearchLimitPremium : 10;
        settings.FeePercentage = updateDto.FeePercentage;
        settings.MinFeeAmount = updateDto.MinFeeAmount;
        settings.MaxFeeAmount = updateDto.MaxFeeAmount;
        settings.EnableDoubleExchange = updateDto.EnableDoubleExchange;
        settings.PricePremium24h = updateDto.PricePremium24h > 0 ? updateDto.PricePremium24h : 2990.0m;
        settings.PriceUnlimitedLikes24h = updateDto.PriceUnlimitedLikes24h > 0 ? updateDto.PriceUnlimitedLikes24h : 1990.0m;
        settings.PriceAuthorSearches10 = updateDto.PriceAuthorSearches10 > 0 ? updateDto.PriceAuthorSearches10 : 990.0m;
        settings.PriceBookBoost48h = updateDto.PriceBookBoost48h > 0 ? updateDto.PriceBookBoost48h : 490.0m;
        settings.PriceMatchPassWeek = updateDto.PriceMatchPassWeek > 0 ? updateDto.PriceMatchPassWeek : 2990.0m;
        settings.PriceMatchPassDayPromo = updateDto.PriceMatchPassDayPromo > 0 ? updateDto.PriceMatchPassDayPromo : 990.0m;
        settings.PriceFlechazos1h = updateDto.PriceFlechazos1h > 0 ? updateDto.PriceFlechazos1h : 3990.0m;
        settings.PriceLluviaLibros1h = updateDto.PriceLluviaLibros1h > 0 ? updateDto.PriceLluviaLibros1h : 3990.0m;
        settings.MatchPassPromoSwipesThreshold = updateDto.MatchPassPromoSwipesThreshold > 0 ? updateDto.MatchPassPromoSwipesThreshold : 200;
        settings.MatchPassPromoMinInterestedThreshold = updateDto.MatchPassPromoMinInterestedThreshold > 0 ? updateDto.MatchPassPromoMinInterestedThreshold : 2;
        settings.LastUpdatedAt = DateTime.UtcNow;

        _dbContext.GlobalSettings.Update(settings);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return MapToGlobalSettingsDto(settings);
    }

    public async Task<IEnumerable<MasterPreferenceTagDto>> GetMasterPreferenceTagsAsync(bool onlyActive, CancellationToken cancellationToken = default)
    {
        await SeedDefaultTagsAndMappingsAsync(cancellationToken);

        var query = _dbContext.MasterPreferenceTags
            .Include(t => t.MappedCategories)
            .AsQueryable();

        if (onlyActive)
        {
            query = query.Where(t => t.IsActive);
        }

        var tags = await query.OrderBy(t => t.Id).ToListAsync(cancellationToken);
        return tags.Select(MapToMasterPreferenceTagDto);
    }

    private static bool IsExcludedCategoryName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return false;
        var lower = name.Trim().ToLowerInvariant();
        return lower.Contains("gift card") ||
               lower.Contains("giftcard") ||
               lower.Contains("gift-card") ||
               lower.Contains("pack");
    }

    public async Task<IEnumerable<EcolecturaCategoryTreeDto>> GetEcolecturaCategoryTreeAsync(CancellationToken cancellationToken = default)
    {
        var categories = (await _ecolecturaDbContext.CategoriaProductos
            .Where(c => c.Activo)
            .OrderBy(c => c.NombreCategoria)
            .ToListAsync(cancellationToken))
            .Where(c => !IsExcludedCategoryName(c.NombreCategoria))
            .ToList();

        var subcategories = (await _ecolecturaDbContext.SubcategoriaProductos
            .Where(s => s.Activo)
            .OrderBy(s => s.NombreSubcategoria)
            .ToListAsync(cancellationToken))
            .Where(s => !IsExcludedCategoryName(s.NombreSubcategoria))
            .ToList();

        var result = categories.Select(c => new EcolecturaCategoryTreeDto
        {
            CategoryId = c.IdCategoriaProducto,
            CategoryName = c.NombreCategoria,
            Activo = c.Activo,
            Subcategories = subcategories
                .Where(s => s.IdCategoria == c.IdCategoriaProducto)
                .Select(s => new EcolecturaSubcategoryDto
                {
                    SubcategoryId = s.IdSubcategoria,
                    SubcategoryName = s.NombreSubcategoria,
                    Activo = s.Activo
                }).ToList()
        }).ToList();

        return result;
    }

    public async Task<MasterPreferenceTagDto> CreateMasterPreferenceTagAsync(CreatePreferenceTagRequest request, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.Name))
        {
            throw new ArgumentException("El nombre de la etiqueta es requerido.");
        }

        var tag = new MasterPreferenceTag
        {
            Name = request.Name.Trim(),
            Description = request.Description?.Trim() ?? string.Empty,
            IsActive = request.IsActive,
            CreatedAt = DateTime.UtcNow,
            MappedCategories = request.MappedCategories.Select(m => new PreferenceCategoryMapping
            {
                CategoryId = m.CategoryId,
                CategoryName = m.CategoryName,
                SubcategoryId = m.SubcategoryId,
                SubcategoryName = m.SubcategoryName
            }).ToList()
        };

        await _dbContext.MasterPreferenceTags.AddAsync(tag, cancellationToken);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return MapToMasterPreferenceTagDto(tag);
    }

    public async Task<MasterPreferenceTagDto> UpdateMasterPreferenceTagAsync(int id, UpdatePreferenceTagRequest request, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.Name))
        {
            throw new ArgumentException("El nombre de la etiqueta es requerido.");
        }

        var tag = await _dbContext.MasterPreferenceTags
            .Include(t => t.MappedCategories)
            .FirstOrDefaultAsync(t => t.Id == id, cancellationToken);

        if (tag == null)
        {
            throw new KeyNotFoundException($"No se encontró la etiqueta con Id {id}");
        }

        tag.Name = request.Name.Trim();
        tag.Description = request.Description?.Trim() ?? string.Empty;
        tag.IsActive = request.IsActive;

        // Eliminar mapeos antiguos y agregar los nuevos
        _dbContext.PreferenceCategoryMappings.RemoveRange(tag.MappedCategories);
        tag.MappedCategories = request.MappedCategories.Select(m => new PreferenceCategoryMapping
        {
            MasterPreferenceTagId = id,
            CategoryId = m.CategoryId,
            CategoryName = m.CategoryName,
            SubcategoryId = m.SubcategoryId,
            SubcategoryName = m.SubcategoryName
        }).ToList();

        await _dbContext.SaveChangesAsync(cancellationToken);

        return MapToMasterPreferenceTagDto(tag);
    }

    public async Task<bool> DeleteMasterPreferenceTagAsync(int id, CancellationToken cancellationToken = default)
    {
        var tag = await _dbContext.MasterPreferenceTags
            .FirstOrDefaultAsync(t => t.Id == id, cancellationToken);

        if (tag == null)
        {
            throw new KeyNotFoundException($"No se encontró la etiqueta con Id {id}");
        }

        _dbContext.MasterPreferenceTags.Remove(tag);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return true;
    }

    public async Task SeedDefaultTagsAndMappingsAsync(CancellationToken cancellationToken = default)
    {
        if (await _dbContext.MasterPreferenceTags.AnyAsync(cancellationToken))
        {
            return;
        }

        var defaultConcepts = _homologationService.GetAllConcepts();
        foreach (var c in defaultConcepts)
        {
            var tag = new MasterPreferenceTag
            {
                Name = c.ConceptName,
                Description = c.Description,
                IsActive = true,
                CreatedAt = DateTime.UtcNow,
                MappedCategories = c.MappedItems.Select(m => new PreferenceCategoryMapping
                {
                    CategoryId = m.CategoryId,
                    CategoryName = m.CategoryName,
                    SubcategoryId = m.SubcategoryId,
                    SubcategoryName = m.SubcategoryName
                }).ToList()
            };
            await _dbContext.MasterPreferenceTags.AddAsync(tag, cancellationToken);
        }
        await _dbContext.SaveChangesAsync(cancellationToken);
    }

    private static GlobalSettingsDto MapToGlobalSettingsDto(GlobalSettings g)
    {
        return new GlobalSettingsDto
        {
            Id = g.Id,
            DailySwipeLimitFree = g.DailySwipeLimitFree,
            DailySwipeLimitPremium = g.DailySwipeLimitPremium,
            MonthlyMatchLimitFree = g.MonthlyMatchLimitFree,
            MonthlyMatchLimitPremium = g.MonthlyMatchLimitPremium,
            BasicPlanPriceUsd = g.BasicPlanPriceUsd,
            PremiumPlanPriceUsd = g.PremiumPlanPriceUsd,
            PremiumProPlanPriceUsd = g.PremiumProPlanPriceUsd > 0 ? g.PremiumProPlanPriceUsd : 14990.0m,
            SearchKeywordsLimitPremium = g.SearchKeywordsLimitPremium > 0 ? g.SearchKeywordsLimitPremium : 10,
            CatalogSearchLimitPremium = g.CatalogSearchLimitPremium > 0 ? g.CatalogSearchLimitPremium : 10,
            FeePercentage = g.FeePercentage,
            MinFeeAmount = g.MinFeeAmount,
            MaxFeeAmount = g.MaxFeeAmount,
            EnableDoubleExchange = g.EnableDoubleExchange,
            PricePremium24h = g.PricePremium24h > 0 ? g.PricePremium24h : 2990.0m,
            PriceUnlimitedLikes24h = g.PriceUnlimitedLikes24h > 0 ? g.PriceUnlimitedLikes24h : 1990.0m,
            PriceAuthorSearches10 = g.PriceAuthorSearches10 > 0 ? g.PriceAuthorSearches10 : 990.0m,
            PriceBookBoost48h = g.PriceBookBoost48h > 0 ? g.PriceBookBoost48h : 490.0m,
            PriceMatchPassWeek = g.PriceMatchPassWeek > 0 ? g.PriceMatchPassWeek : 2990.0m,
            PriceMatchPassDayPromo = g.PriceMatchPassDayPromo > 0 ? g.PriceMatchPassDayPromo : 990.0m,
            PriceFlechazos1h = g.PriceFlechazos1h > 0 ? g.PriceFlechazos1h : 3990.0m,
            PriceLluviaLibros1h = g.PriceLluviaLibros1h > 0 ? g.PriceLluviaLibros1h : 3990.0m,
            MatchPassPromoSwipesThreshold = g.MatchPassPromoSwipesThreshold > 0 ? g.MatchPassPromoSwipesThreshold : 200,
            MatchPassPromoMinInterestedThreshold = g.MatchPassPromoMinInterestedThreshold > 0 ? g.MatchPassPromoMinInterestedThreshold : 2,
            LastUpdatedAt = g.LastUpdatedAt
        };
    }

    private static MasterPreferenceTagDto MapToMasterPreferenceTagDto(MasterPreferenceTag t)
    {
        return new MasterPreferenceTagDto
        {
            Id = t.Id,
            Name = t.Name,
            Description = t.Description,
            IsActive = t.IsActive,
            CreatedAt = t.CreatedAt,
            MappedCategories = t.MappedCategories
                .Where(m => !IsExcludedCategoryName(m.CategoryName) && !IsExcludedCategoryName(m.SubcategoryName))
                .Select(m => new PreferenceCategoryMappingDto
                {
                    Id = m.Id,
                    CategoryId = m.CategoryId,
                    CategoryName = m.CategoryName,
                    SubcategoryId = m.SubcategoryId,
                    SubcategoryName = m.SubcategoryName
                }).ToList()
        };
    }
}
