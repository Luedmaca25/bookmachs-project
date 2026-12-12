using System;
using System.Collections.Generic;
using System.Linq;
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
public class FlechazosController : ControllerBase
{
    private const int FreeMonthlyQuotaSeconds = 180;      // 3 minutos / mes
    private const int PremiumMonthlyQuotaSeconds = 7200;  // 2 horas / mes (Premium y Premium Pro)
    private const int MaxTickSecondsPerCall = 15;

    private readonly BookmachsDbContext _dbContext;
    private readonly IBookService _bookService;

    public FlechazosController(BookmachsDbContext dbContext, IBookService bookService)
    {
        _dbContext = dbContext;
        _bookService = bookService;
    }

    /// <summary>
    /// Devuelve el siguiente lote lineal de libros para el Carrusel de Flechazos,
    /// respetando preferencias del usuario + fallback a otras categorías (misma lógica de swipes)
    /// y excluyendo los libros ya mostrados en la sesión del carrusel (sin repetir ni reiniciar vuelta).
    /// </summary>
    [AllowAnonymous]
    [HttpPost("feed")]
    public async Task<ActionResult<IEnumerable<BookDto>>> GetFeed(
        [FromBody] FlechazosFeedRequest? request,
        CancellationToken cancellationToken)
    {
        int limit = Math.Clamp(request?.Limit ?? 50, 10, 100);
        var excludeIds = request?.ExcludeBookIds ?? new List<string>();

        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!string.IsNullOrEmpty(userIdClaim) && Guid.TryParse(userIdClaim, out var userId))
        {
            var books = await _bookService.GetRecommendationsAsync(userId, limit, cancellationToken, excludeIds);
            return Ok(books);
        }

        // Usuario invitado: traer lote amplio y excluir los ya pasados por el carrusel
        var excludedSet = new HashSet<string>(excludeIds, StringComparer.OrdinalIgnoreCase);
        var guestBooks = await _bookService.GetGuestBooksAsync(Math.Min(150, limit + excludedSet.Count), null, cancellationToken);
        var filteredGuest = guestBooks
            .Where(b => !excludedSet.Contains(b.Id.ToString("D")))
            .Take(limit)
            .ToList();

        return Ok(filteredGuest);
    }

    [Authorize]
    [HttpGet("status")]
    public async Task<ActionResult<FlechazosStatusDto>> GetStatus(CancellationToken cancellationToken)
    {
        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            return Unauthorized("Usuario no identificado o no autenticado.");
        }

        var now = DateTime.UtcNow;
        bool modified = ApplyCycleChecks(user, now);
        if (modified)
        {
            _dbContext.Users.Update(user);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        var settings = await _dbContext.GlobalSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        return Ok(BuildStatusDto(user, settings));
    }

    [Authorize]
    [HttpPost("tick")]
    public async Task<ActionResult<FlechazosStatusDto>> RecordTick(
        [FromBody] FlechazosTickRequest request,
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
            int monthlyRemaining = Math.Max(0, monthlyQuota - user.FlechazosSecondsConsumed);

            int consumeFromMonthly = Math.Min(elapsed, monthlyRemaining);
            user.FlechazosSecondsConsumed += consumeFromMonthly;

            int remainingToConsume = elapsed - consumeFromMonthly;
            if (remainingToConsume > 0 && user.FlechazosBonusSecondsRemaining > 0)
            {
                int consumeFromBonus = Math.Min(remainingToConsume, user.FlechazosBonusSecondsRemaining);
                user.FlechazosBonusSecondsRemaining -= consumeFromBonus;
            }
        }

        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var settings = await _dbContext.GlobalSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        return Ok(BuildStatusDto(user, settings));
    }

    [Authorize]
    [HttpPost("like/{bookId:guid}")]
    public async Task<ActionResult<SwipeResultDto>> LikeFromFlechazos(Guid bookId, CancellationToken cancellationToken)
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
                ErrorCode = "FlechazosTimeExpired",
                Message = "Se agotó tu tiempo disponible en el Carrusel de Flechazos."
            });
        }

        // Likes en Flechazos son independientes de los 40 swipes mensuales del plan gratuito
        var result = await _bookService.SwipeBookAsync(bookId, user.Id, "like", cancellationToken, bypassSwipeQuota: true);
        return Ok(result);
    }

    /// <summary>
    /// Persiste en UserBookInteractions los libros que ya pasaron por el carrusel sin recibir like
    /// para que no vuelvan a aparecer aunque el usuario recargue la página o inicie una nueva sesión.
    /// </summary>
    [Authorize]
    [HttpPost("seen")]
    public async Task<IActionResult> MarkSeen(
        [FromBody] FlechazosSeenRequest request,
        CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (string.IsNullOrEmpty(userIdClaim) || !Guid.TryParse(userIdClaim, out var userId))
        {
            return Unauthorized();
        }

        if (request?.BookIds == null || request.BookIds.Count == 0)
        {
            return Ok(new { recorded = 0 });
        }

        var normalizedIds = request.BookIds
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => Guid.TryParse(id.Trim(), out var g) ? g.ToString("D") : id.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(100)
            .ToList();

        if (normalizedIds.Count == 0)
        {
            return Ok(new { recorded = 0 });
        }

        var existingIds = await _dbContext.UserBookInteractions
            .AsNoTracking()
            .Where(i => i.UserId == userId && normalizedIds.Contains(i.BookId))
            .Select(i => i.BookId)
            .ToListAsync(cancellationToken);

        var existingSet = new HashSet<string>(existingIds, StringComparer.OrdinalIgnoreCase);
        var now = DateTime.UtcNow;
        var toAdd = normalizedIds
            .Where(id => !existingSet.Contains(id))
            .Select(id => new UserBookInteraction
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                BookId = id,
                Action = "carousel_seen",
                CreatedAt = now
            })
            .ToList();

        if (toAdd.Count > 0)
        {
            await _dbContext.UserBookInteractions.AddRangeAsync(toAdd, cancellationToken);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        return Ok(new { recorded = toAdd.Count });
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

        // Reinicio mensual por mes calendario
        if (user.LastFlechazosResetDate.Year != now.Year || user.LastFlechazosResetDate.Month != now.Month)
        {
            user.FlechazosSecondsConsumed = 0;
            user.LastFlechazosResetDate = now;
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
        int monthlyRemaining = Math.Max(0, monthlyQuota - user.FlechazosSecondsConsumed);
        return monthlyRemaining + Math.Max(0, user.FlechazosBonusSecondsRemaining);
    }

    private static FlechazosStatusDto BuildStatusDto(User user, GlobalSettings? settings)
    {
        int monthlyQuota = GetMonthlyQuotaSeconds(user);
        int monthlyRemaining = Math.Max(0, monthlyQuota - user.FlechazosSecondsConsumed);
        int bonusRemaining = Math.Max(0, user.FlechazosBonusSecondsRemaining);
        int totalRemaining = monthlyRemaining + bonusRemaining;

        return new FlechazosStatusDto
        {
            IsPremium = user.IsPremium,
            SubscriptionPlan = user.SubscriptionPlan,
            MonthlyQuotaSeconds = monthlyQuota,
            MonthlySecondsConsumed = user.FlechazosSecondsConsumed,
            MonthlyRemainingSeconds = monthlyRemaining,
            BonusSecondsRemaining = bonusRemaining,
            TotalRemainingSeconds = totalRemaining,
            TimeExpired = totalRemaining <= 0,
            PriceFlechazos1h = (settings != null && settings.PriceFlechazos1h > 0) ? settings.PriceFlechazos1h : 3990.0m
        };
    }
}

public class FlechazosTickRequest
{
    public int ElapsedSeconds { get; set; }
}

public class FlechazosFeedRequest
{
    public int Limit { get; set; } = 50;
    public List<string> ExcludeBookIds { get; set; } = new();
}

public class FlechazosSeenRequest
{
    public List<string> BookIds { get; set; } = new();
}

public class FlechazosStatusDto
{
    public bool IsPremium { get; set; }
    public string SubscriptionPlan { get; set; } = "Free";
    public int MonthlyQuotaSeconds { get; set; }
    public int MonthlySecondsConsumed { get; set; }
    public int MonthlyRemainingSeconds { get; set; }
    public int BonusSecondsRemaining { get; set; }
    public int TotalRemainingSeconds { get; set; }
    public bool TimeExpired { get; set; }
    public decimal PriceFlechazos1h { get; set; } = 3990.0m;
}
