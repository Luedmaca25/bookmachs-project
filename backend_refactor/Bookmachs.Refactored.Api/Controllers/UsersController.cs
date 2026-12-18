using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Bookmachs.Refactored.Api.Domain.Entities;
using Bookmachs.Refactored.Api.Dtos;
using Bookmachs.Refactored.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Bookmachs.Refactored.Api.Controllers;

[ApiController]
[Route("[controller]")]
[Authorize]
public class UsersController : ControllerBase
{
    private readonly BookmachsDbContext _dbContext;
    private static readonly TimeSpan SessionTimeout = TimeSpan.FromMinutes(30);
    private const int MaxActiveHeartbeatDeltaSeconds = 120;

    public UsersController(BookmachsDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpPost("session-heartbeat")]
    public async Task<IActionResult> SessionHeartbeat(CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdClaim, out var userId))
        {
            return Unauthorized();
        }

        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user == null)
        {
            return NotFound();
        }

        var now = DateTime.UtcNow;
        user.LastAccessAt = now;

        var lastSession = await _dbContext.UserSessions
            .Where(s => s.UserId == userId)
            .OrderByDescending(s => s.LastSeenAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (lastSession == null || (now - lastSession.LastSeenAt) > SessionTimeout)
        {
            var newSession = new UserSession
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                StartedAt = now,
                LastSeenAt = now,
                DurationSeconds = 0
            };
            await _dbContext.UserSessions.AddAsync(newSession, cancellationToken);
        }
        else
        {
            var deltaSeconds = (int)Math.Round((now - lastSession.LastSeenAt).TotalSeconds);
            if (deltaSeconds > 0 && deltaSeconds <= MaxActiveHeartbeatDeltaSeconds)
            {
                lastSession.DurationSeconds += deltaSeconds;
            }
            lastSession.LastSeenAt = now;
            _dbContext.UserSessions.Update(lastSession);
        }

        await _dbContext.SaveChangesAsync(cancellationToken);
        return Ok(new { ok = true, lastAccessAt = now });
    }

    [HttpGet("profile/me")]
    public async Task<ActionResult<ProfileStatsDto>> GetMyProfileStats(CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdClaim, out var userId))
        {
            return Unauthorized();
        }

        var booksCount = await _dbContext.Books
            .AsNoTracking()
            .CountAsync(b => b.OwnerId == userId, cancellationToken);

        var completedExchangesCount = await _dbContext.MatchTransactions
            .AsNoTracking()
            .CountAsync(
                t => (t.RequesterUserId == userId || t.OwnerUserId == userId) &&
                     (t.LogisticsStatus == "Delivered" || t.LogisticsStatus == "Completed" || t.PaymentStatus == "Captured"),
                cancellationToken);

        var followersCount = await _dbContext.UserFollows
            .AsNoTracking()
            .CountAsync(f => f.FollowingId == userId, cancellationToken);

        return Ok(new ProfileStatsDto
        {
            BooksCount = booksCount,
            CompletedExchangesCount = completedExchangesCount,
            FollowersCount = followersCount
        });
    }

    [AllowAnonymous]
    [HttpGet("profile/{identifier}")]
    public async Task<ActionResult<PublicProfileDto>> GetPublicProfile(string identifier, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(identifier))
        {
            return BadRequest(new { message = "Identificador de perfil inválido." });
        }

        var cleanIdentifier = identifier.Trim().TrimStart('@');
        User? targetUser = null;

        if (Guid.TryParse(cleanIdentifier, out var parsedId))
        {
            targetUser = await _dbContext.Users
                .Include(u => u.Preferences)
                .AsNoTracking()
                .FirstOrDefaultAsync(u => u.Id == parsedId && !u.IsBlocked, cancellationToken);
        }

        if (targetUser == null)
        {
            var lowered = cleanIdentifier.ToLower();
            targetUser = await _dbContext.Users
                .Include(u => u.Preferences)
                .AsNoTracking()
                .FirstOrDefaultAsync(
                    u => !u.IsBlocked &&
                         ((u.Username != null && u.Username.ToLower() == lowered) ||
                          (u.ProfileName != null && u.ProfileName.ToLower() == lowered)),
                    cancellationToken);
        }

        if (targetUser == null)
        {
            return NotFound(new { message = "Perfil de usuario no encontrado." });
        }

        Guid? viewerId = null;
        var viewerClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (Guid.TryParse(viewerClaim, out var vId))
        {
            viewerId = vId;
        }

        var now = DateTime.UtcNow;
        var userBooks = await _dbContext.Books
            .AsNoTracking()
            .Where(b => b.OwnerId == targetUser.Id)
            .OrderByDescending(b => b.CreatedAt)
            .ToListAsync(cancellationToken);

        var availableBooks = userBooks
            .Where(b => b.IsAvailable && (!b.IsReserved || b.ReservedUntil < now))
            .Select(b => new BookDto
            {
                Id = b.Id,
                Title = b.Title,
                Author = b.Author,
                Description = b.Description,
                PublicationDescription = b.PublicationDescription,
                Condition = b.Condition,
                Category = b.Category,
                ImageUrl = Services.BookService.FormatImageUrl(b.ImageUrl),
                BaseValue = b.BaseValue,
                IsInternalStock = false,
                IsAvailable = b.IsAvailable,
                OwnerId = b.OwnerId,
                OwnerProfileName = targetUser.ProfileName ?? targetUser.Name,
                OwnerUsername = targetUser.Username,
                ExchangeStatus = "Available",
                CreatedAt = b.CreatedAt
            })
            .ToList();

        var completedExchangesCount = await _dbContext.MatchTransactions
            .AsNoTracking()
            .CountAsync(
                t => (t.RequesterUserId == targetUser.Id || t.OwnerUserId == targetUser.Id) &&
                     (t.LogisticsStatus == "Delivered" || t.LogisticsStatus == "Completed" || t.PaymentStatus == "Captured"),
                cancellationToken);

        var followersCount = await _dbContext.UserFollows
            .AsNoTracking()
            .CountAsync(f => f.FollowingId == targetUser.Id, cancellationToken);

        bool isFollowing = false;
        string? affinityLabel = null;
        var sharedPreferences = new List<string>();

        if (viewerId.HasValue && viewerId.Value != targetUser.Id)
        {
            isFollowing = await _dbContext.UserFollows
                .AsNoTracking()
                .AnyAsync(f => f.FollowerId == viewerId.Value && f.FollowingId == targetUser.Id, cancellationToken);

            var viewerPrefs = await _dbContext.UserPreferences
                .AsNoTracking()
                .Where(p => p.UserId == viewerId.Value && !string.IsNullOrEmpty(p.PreferenceTag))
                .Select(p => p.PreferenceTag)
                .ToListAsync(cancellationToken);

            var targetPrefs = targetUser.Preferences
                .Select(p => p.PreferenceTag)
                .Where(t => !string.IsNullOrEmpty(t))
                .ToList();

            var viewerSet = new HashSet<string>(viewerPrefs, StringComparer.OrdinalIgnoreCase);
            sharedPreferences = targetPrefs.Where(t => viewerSet.Contains(t)).Distinct(StringComparer.OrdinalIgnoreCase).Take(3).ToList();

            if (sharedPreferences.Count >= 2)
            {
                affinityLabel = "Afinidad alta";
            }
            else if (sharedPreferences.Count == 1)
            {
                affinityLabel = "Afinidad media";
            }
        }

        return Ok(new PublicProfileDto
        {
            UserId = targetUser.Id,
            ProfileName = string.IsNullOrWhiteSpace(targetUser.ProfileName) ? targetUser.Name : targetUser.ProfileName,
            Username = targetUser.Username,
            Bio = targetUser.Bio,
            ProfileImageUrl = targetUser.ProfileImageUrl,
            BooksCount = userBooks.Count,
            CompletedExchangesCount = completedExchangesCount,
            FollowersCount = followersCount,
            IsFollowing = isFollowing,
            IsOwnProfile = viewerId.HasValue && viewerId.Value == targetUser.Id,
            AffinityLabel = affinityLabel,
            SharedPreferences = sharedPreferences,
            AvailableBooks = availableBooks
        });
    }

    [HttpPost("{targetUserId}/follow")]
    public async Task<IActionResult> FollowUser(Guid targetUserId, CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdClaim, out var viewerId))
        {
            return Unauthorized();
        }

        if (viewerId == targetUserId)
        {
            return BadRequest(new { message = "No puedes seguirte a ti mismo." });
        }

        var targetExists = await _dbContext.Users.AnyAsync(u => u.Id == targetUserId && !u.IsBlocked, cancellationToken);
        if (!targetExists)
        {
            return NotFound(new { message = "Usuario no encontrado." });
        }

        var alreadyFollowing = await _dbContext.UserFollows
            .AnyAsync(f => f.FollowerId == viewerId && f.FollowingId == targetUserId, cancellationToken);

        if (!alreadyFollowing)
        {
            await _dbContext.UserFollows.AddAsync(new UserFollow
            {
                Id = Guid.NewGuid(),
                FollowerId = viewerId,
                FollowingId = targetUserId,
                CreatedAt = DateTime.UtcNow
            }, cancellationToken);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        var followersCount = await _dbContext.UserFollows.CountAsync(f => f.FollowingId == targetUserId, cancellationToken);
        return Ok(new { isFollowing = true, followersCount });
    }

    [HttpDelete("{targetUserId}/follow")]
    public async Task<IActionResult> UnfollowUser(Guid targetUserId, CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdClaim, out var viewerId))
        {
            return Unauthorized();
        }

        var existing = await _dbContext.UserFollows
            .FirstOrDefaultAsync(f => f.FollowerId == viewerId && f.FollowingId == targetUserId, cancellationToken);

        if (existing != null)
        {
            _dbContext.UserFollows.Remove(existing);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        var followersCount = await _dbContext.UserFollows.CountAsync(f => f.FollowingId == targetUserId, cancellationToken);
        return Ok(new { isFollowing = false, followersCount });
    }

    [HttpGet("admin-list")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<IEnumerable<AdminUserDetailDto>>> GetUsersForAdmin(CancellationToken cancellationToken)
    {
        var result = await _dbContext.Users
            .OrderByDescending(u => u.CreatedAt)
            .Select(u => new AdminUserDetailDto
            {
                Id = u.Id,
                Email = u.Email,
                Name = u.Name,
                DocumentoIdentidad = u.DocumentoIdentidad ?? string.Empty,
                Pais = u.Pais ?? string.Empty,
                Telefono = u.Telefono ?? string.Empty,
                ProfileImageUrl = u.ProfileImageUrl,
                IsPremium = u.IsPremium,
                SubscriptionPlan = u.SubscriptionPlan,
                SubscriptionEndDate = u.SubscriptionEndDate,
                IsSubscriptionCancelled = u.IsSubscriptionCancelled,
                Role = u.Role,
                IsBlocked = u.IsBlocked,
                CreatedAt = u.CreatedAt,
                LastAccessAt = u.LastAccessAt,
                TotalSessionsCount = u.Sessions.Count(),
                TotalTimeSpentSeconds = u.Sessions.Sum(s => (int?)s.DurationSeconds) ?? 0,
                AverageSessionDurationSeconds = u.Sessions.Any()
                    ? u.Sessions.Average(s => (double)s.DurationSeconds)
                    : 0,
                BooksCount = u.Books.Count(),
                Preferences = u.Preferences.Select(p => p.PreferenceTag).ToList()
            })
            .ToListAsync(cancellationToken);

        return Ok(result);
    }

    [HttpPost("{id}/toggle-block")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<AdminUserDetailDto>> ToggleBlockUser(Guid id, CancellationToken cancellationToken)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (user == null)
        {
            return NotFound(new { message = "Usuario no encontrado." });
        }

        user.IsBlocked = !user.IsBlocked;
        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var dto = await GetSingleAdminUserDetailAsync(id, cancellationToken);
        return Ok(dto);
    }

    [HttpPost("{id}/toggle-admin")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<AdminUserDetailDto>> ToggleAdminRole(Guid id, CancellationToken cancellationToken)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (user == null)
        {
            return NotFound(new { message = "Usuario no encontrado." });
        }

        user.Role = user.Role == "Admin" ? "User" : "Admin";
        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var dto = await GetSingleAdminUserDetailAsync(id, cancellationToken);
        return Ok(dto);
    }

    private Task<AdminUserDetailDto?> GetSingleAdminUserDetailAsync(Guid id, CancellationToken cancellationToken)
    {
        return _dbContext.Users
            .Where(u => u.Id == id)
            .Select(u => new AdminUserDetailDto
            {
                Id = u.Id,
                Email = u.Email,
                Name = u.Name,
                DocumentoIdentidad = u.DocumentoIdentidad ?? string.Empty,
                Pais = u.Pais ?? string.Empty,
                Telefono = u.Telefono ?? string.Empty,
                ProfileImageUrl = u.ProfileImageUrl,
                IsPremium = u.IsPremium,
                SubscriptionPlan = u.SubscriptionPlan,
                SubscriptionEndDate = u.SubscriptionEndDate,
                IsSubscriptionCancelled = u.IsSubscriptionCancelled,
                Role = u.Role,
                IsBlocked = u.IsBlocked,
                CreatedAt = u.CreatedAt,
                LastAccessAt = u.LastAccessAt,
                TotalSessionsCount = u.Sessions.Count(),
                TotalTimeSpentSeconds = u.Sessions.Sum(s => (int?)s.DurationSeconds) ?? 0,
                AverageSessionDurationSeconds = u.Sessions.Any()
                    ? u.Sessions.Average(s => (double)s.DurationSeconds)
                    : 0,
                BooksCount = u.Books.Count(),
                Preferences = u.Preferences.Select(p => p.PreferenceTag).ToList()
            })
            .FirstOrDefaultAsync(cancellationToken);
    }
}
