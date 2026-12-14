using System;
using System.Collections.Generic;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Bookmachs.Refactored.Api.Domain.Entities;
using Bookmachs.Refactored.Api.Dtos;
using Bookmachs.Refactored.Api.Infrastructure.Persistence;
using Bookmachs.Refactored.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Bookmachs.Refactored.Api.Controllers;

[ApiController]
[Route("[controller]")]
[Route("api/[controller]")]
public class LluviaController : ControllerBase
{
    private const int FreeMonthlyQuotaSeconds = 180;      // 3 minutos / mes independientes
    private const int PremiumMonthlyQuotaSeconds = 7200;  // 2 horas / mes independientes (Premium y Premium Pro)
    private const int MaxTickSecondsPerCall = 15;

    private readonly BookmachsDbContext _dbContext;
    private readonly IBookService _bookService;

    public LluviaController(BookmachsDbContext dbContext, IBookService bookService)
    {
        _dbContext = dbContext;
        _bookService = bookService;
    }

    [AllowAnonymous]
    [HttpGet("feed")]
    public async Task<ActionResult<IEnumerable<BookDto>>> GetFeed(
        [FromQuery] string? category = null,
        [FromQuery] int limit = 50,
        CancellationToken cancellationToken = default)
    {
        int clampedLimit = Math.Clamp(limit, 10, 80);
        Guid? userId = null;

        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!string.IsNullOrEmpty(userIdClaim) && Guid.TryParse(userIdClaim, out var parsedId))
        {
            userId = parsedId;
        }

        var books = await _bookService.GetRainFeedAsync(userId, category, clampedLimit, cancellationToken);
        return Ok(books);
    }

    [Authorize]
    [HttpGet("status")]
    public async Task<ActionResult<LluviaStatusDto>> GetStatus(CancellationToken cancellationToken)
    {
        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            return Unauthorized("Usuario no identificado o no autenticado.");
        }

        var now = DateTime.UtcNow;
        if (ApplyCycleChecks(user, now))
        {
            _dbContext.Users.Update(user);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        var settings = await _dbContext.GlobalSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        return Ok(BuildStatusDto(user, settings));
    }

    [Authorize]
    [HttpPost("tick")]
    public async Task<ActionResult<LluviaStatusDto>> RecordTick(
        [FromBody] LluviaTickRequest request,
        CancellationToken cancellationToken)
    {
        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            return Unauthorized("Usuario no identificado o no autenticado.");
        }

        var now = DateTime.UtcNow;
        ApplyCycleChecks(user, now);

        int elapsed = Math.Clamp(request?.ElapsedSeconds ?? 0, 0, MaxTickSecondsPerCall);
        if (elapsed > 0)
        {
            int monthlyQuota = GetMonthlyQuotaSeconds(user);
            int monthlyRemaining = Math.Max(0, monthlyQuota - user.LluviaSecondsConsumed);

            int consumeFromMonthly = Math.Min(elapsed, monthlyRemaining);
            user.LluviaSecondsConsumed += consumeFromMonthly;

            int remainingToConsume = elapsed - consumeFromMonthly;
            if (remainingToConsume > 0 && user.LluviaBonusSecondsRemaining > 0)
            {
                int consumeFromBonus = Math.Min(remainingToConsume, user.LluviaBonusSecondsRemaining);
                user.LluviaBonusSecondsRemaining -= consumeFromBonus;
            }
        }

        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var settings = await _dbContext.GlobalSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        return Ok(BuildStatusDto(user, settings));
    }

    [Authorize]
    [HttpPost("catch/{bookId:guid}")]
    public async Task<ActionResult<SwipeResultDto>> CatchBook(Guid bookId, CancellationToken cancellationToken)
    {
        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            return Unauthorized("Usuario no identificado o no autenticado.");
        }

        var now = DateTime.UtcNow;
        if (ApplyCycleChecks(user, now))
        {
            _dbContext.Users.Update(user);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        int totalRemaining = GetTotalRemainingSeconds(user);
        if (totalRemaining <= 0)
        {
            return StatusCode(403, new SwipeResultDto
            {
                Success = false,
                ErrorCode = "LluviaTimeExpired",
                Message = "Se agotó tu tiempo disponible en Lluvia de Libros."
            });
        }

        // Likes al atrapar libros en Lluvia de Libros son independientes de los 40 swipes mensuales del plan Free
        var result = await _bookService.SwipeBookAsync(bookId, user.Id, "like", cancellationToken, bypassSwipeQuota: true);
        return Ok(result);
    }

    private async Task<User?> GetCurrentUserAsync(CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (string.IsNullOrEmpty(userIdClaim) || !Guid.TryParse(userIdClaim, out var userId))
        {
            return null;
        }
        return await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
    }

    private static bool ApplyCycleChecks(User user, DateTime now)
    {
        bool modified = false;

        if (UserCycleHelper.CheckAndApplySubscriptionExpiration(user, now))
        {
            modified = true;
        }

        if (user.LastLluviaResetDate.Year != now.Year || user.LastLluviaResetDate.Month != now.Month)
        {
            user.LluviaSecondsConsumed = 0;
            user.LastLluviaResetDate = now;
            modified = true;
        }

        return modified;
    }

    private static int GetMonthlyQuotaSeconds(User user)
    {
        return user.IsPremium ? PremiumMonthlyQuotaSeconds : FreeMonthlyQuotaSeconds;
    }

    private static int GetTotalRemainingSeconds(User user)
    {
        int monthlyQuota = GetMonthlyQuotaSeconds(user);
        int monthlyRemaining = Math.Max(0, monthlyQuota - user.LluviaSecondsConsumed);
        return monthlyRemaining + Math.Max(0, user.LluviaBonusSecondsRemaining);
    }

    private static LluviaStatusDto BuildStatusDto(User user, GlobalSettings? settings)
    {
        int monthlyQuota = GetMonthlyQuotaSeconds(user);
        int monthlyRemaining = Math.Max(0, monthlyQuota - user.LluviaSecondsConsumed);
        int bonusRemaining = Math.Max(0, user.LluviaBonusSecondsRemaining);
        int totalRemaining = monthlyRemaining + bonusRemaining;

        return new LluviaStatusDto
        {
            IsPremium = user.IsPremium,
            SubscriptionPlan = user.SubscriptionPlan,
            MonthlyQuotaSeconds = monthlyQuota,
            MonthlySecondsConsumed = user.LluviaSecondsConsumed,
            MonthlyRemainingSeconds = monthlyRemaining,
            BonusSecondsRemaining = bonusRemaining,
            TotalRemainingSeconds = totalRemaining,
            TimeExpired = totalRemaining <= 0,
            PriceLluviaLibros1h = (settings != null && settings.PriceLluviaLibros1h > 0) ? settings.PriceLluviaLibros1h : 3990.0m
        };
    }
}

public class LluviaTickRequest
{
    public int ElapsedSeconds { get; set; }
}

public class LluviaStatusDto
{
    public bool IsPremium { get; set; }
    public string SubscriptionPlan { get; set; } = "Free";
    public int MonthlyQuotaSeconds { get; set; }
    public int MonthlySecondsConsumed { get; set; }
    public int MonthlyRemainingSeconds { get; set; }
    public int BonusSecondsRemaining { get; set; }
    public int TotalRemainingSeconds { get; set; }
    public bool TimeExpired { get; set; }
    public decimal PriceLluviaLibros1h { get; set; } = 3990.0m;
}
