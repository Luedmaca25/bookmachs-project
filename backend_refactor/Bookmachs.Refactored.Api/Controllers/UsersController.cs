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
