using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using Microsoft.Extensions.Configuration;
using Bookmachs.Refactored.Api.Domain.Entities;
using Bookmachs.Refactored.Api.Dtos;
using Bookmachs.Refactored.Api.Infrastructure.Persistence;
using Bookmachs.Refactored.Api.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Bookmachs.Refactored.Api.Services;

public interface IAuthService
{
    Task<AuthResponseDto> RegisterAsync(string email, string password, string name, string documentoIdentidad, string pais, string telefono, CancellationToken cancellationToken = default);
    Task<bool> IsPhoneAvailableAsync(string phone, CancellationToken cancellationToken = default);
    Task<bool> IsEmailAvailableAsync(string email, CancellationToken cancellationToken = default);
    Task<(bool ProfileNameAvailable, bool UsernameAvailable, string? Message)> CheckProfileAvailabilityAsync(
        string? profileName,
        string? username,
        Guid? excludeUserId = null,
        CancellationToken cancellationToken = default);
    Task<AuthResponseDto> RegisterOnboardingAsync(
        string email,
        string password,
        string firstName,
        string? lastName,
        DateTime? birthDate,
        string? gender,
        string phone,
        string? verificationCode,
        string? verificationChannel,
        bool termsAccepted,
        string? documentoIdentidad = null,
        string? pais = null,
        string? profileName = null,
        string? username = null,
        string? bio = null,
        CancellationToken cancellationToken = default);
    Task<AuthResponseDto> CompleteOnboardingAsync(
        Guid userId,
        string phone,
        string? code,
        DateTime? birthDate,
        string? gender,
        string? documentoIdentidad,
        string? pais,
        string? profileName = null,
        string? username = null,
        string? bio = null,
        CancellationToken cancellationToken = default);
    Task<AuthResponseDto> LoginAsync(string email, string password, CancellationToken cancellationToken = default);
    Task<AuthResponseDto> GoogleLoginAsync(string googleSub, string email, string name, CancellationToken cancellationToken = default);
    Task<bool> SavePreferencesAsync(Guid userId, List<string> preferenceTags, CancellationToken cancellationToken = default);
    Task<AuthResponseDto> UpdateProfileAsync(Guid userId, string documentoIdentidad, string pais, string telefono, CancellationToken cancellationToken = default);
    Task<AuthResponseDto> UpdateProfileDetailsAsync(Guid userId, string? profileName, string? username, string? bio, CancellationToken cancellationToken = default);
    Task<AuthResponseDto> UpdateAvatarAsync(Guid userId, string profileImageUrl, CancellationToken cancellationToken = default);
    Task<UserProfileDto> GetProfileAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<(bool Success, string Message)> RequestPasswordResetAsync(string email, CancellationToken cancellationToken = default);
    Task<(bool Success, string Message)> ResetPasswordAsync(string email, string token, string newPassword, CancellationToken cancellationToken = default);
}

public class AuthService : IAuthService
{
    private readonly BookmachsDbContext _dbContext;
    private readonly IPasswordHasher _passwordHasher;
    private readonly IJwtTokenGenerator _jwtTokenGenerator;
    private readonly ITwilioVerifyService _twilioVerifyService;
    private readonly ISendGridEmailService _sendGridEmailService;
    private readonly ICacheService _cacheService;
    private readonly IConfiguration _configuration;
    private readonly ILogger<AuthService> _logger;

    public AuthService(
        BookmachsDbContext dbContext,
        IPasswordHasher passwordHasher,
        IJwtTokenGenerator jwtTokenGenerator,
        ITwilioVerifyService twilioVerifyService,
        ISendGridEmailService sendGridEmailService,
        ICacheService cacheService,
        IConfiguration configuration,
        ILogger<AuthService> logger)
    {
        _dbContext = dbContext;
        _passwordHasher = passwordHasher;
        _jwtTokenGenerator = jwtTokenGenerator;
        _twilioVerifyService = twilioVerifyService;
        _sendGridEmailService = sendGridEmailService;
        _cacheService = cacheService;
        _configuration = configuration;
        _logger = logger;
    }

    public async Task<AuthResponseDto> RegisterAsync(string email, string password, string name, string documentoIdentidad, string pais, string telefono, CancellationToken cancellationToken = default)
    {
        var existingUser = await _dbContext.Users.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
        if (existingUser != null)
        {
            throw new InvalidOperationException("El correo electrónico ya está registrado.");
        }

        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = email,
            Name = name,
            DocumentoIdentidad = documentoIdentidad,
            Pais = pais,
            Telefono = telefono,
            PasswordHash = _passwordHasher.HashPassword(password),
            Role = "User",
            DailySwipesConsumed = 0,
            LastSwipeResetDate = DateTime.UtcNow,
            IsPremium = false,
            SubscriptionPlan = "Free",
            CreatedAt = DateTime.UtcNow
        };

        await _dbContext.Users.AddAsync(user, cancellationToken);
        await _dbContext.SaveChangesAsync(cancellationToken);

        _ = Task.Run(async () =>
        {
            try
            {
                await _sendGridEmailService.SendWelcomeEmailAsync(user.Email, new WelcomeEmailData
                {
                    UserName = user.Name,
                    UploadBookUrl = "https://www.intercambialibros.cl/libreta",
                    DiscoverUrl = "https://www.intercambialibros.cl/"
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error al enviar correo de bienvenida a {Email}", user.Email);
            }
        });

        var token = _jwtTokenGenerator.GenerateToken(user);
        return MapToAuthResponse(user, token);
    }

    public async Task<bool> IsPhoneAvailableAsync(string phone, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(phone))
            return false;

        var normalized = _twilioVerifyService.NormalizePhoneNumber(phone);
        if (string.IsNullOrWhiteSpace(normalized))
            return false;

        var inUse = await _dbContext.Users.AnyAsync(u => u.Telefono == normalized, cancellationToken);
        return !inUse;
    }

    public async Task<bool> IsEmailAvailableAsync(string email, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(email) || !IsValidEmail(email))
            return false;

        var normalizedEmail = email.Trim().ToLowerInvariant();
        var inUse = await _dbContext.Users.AnyAsync(u => u.Email == normalizedEmail, cancellationToken);
        return !inUse;
    }

    private static bool IsValidEmail(string email)
    {
        if (string.IsNullOrWhiteSpace(email))
            return false;

        try
        {
            var trimmed = email.Trim();
            if (!Regex.IsMatch(trimmed, @"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$"))
                return false;

            var addr = new System.Net.Mail.MailAddress(trimmed);
            return addr.Address == trimmed;
        }
        catch
        {
            return false;
        }
    }

    public async Task<AuthResponseDto> RegisterOnboardingAsync(
        string email,
        string password,
        string firstName,
        string? lastName,
        DateTime? birthDate,
        string? gender,
        string phone,
        string? verificationCode,
        string? verificationChannel,
        bool termsAccepted,
        string? documentoIdentidad = null,
        string? pais = null,
        string? profileName = null,
        string? username = null,
        string? bio = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(email))
            throw new ArgumentException("El correo electrónico es requerido.");

        if (!IsValidEmail(email))
            throw new ArgumentException("El formato del correo electrónico no es válido.");

        if (string.IsNullOrWhiteSpace(password) || password.Length < 6)
            throw new ArgumentException("La contraseña debe tener al menos 6 caracteres.");

        if (string.IsNullOrWhiteSpace(firstName))
            throw new ArgumentException("El nombre es requerido.");

        if (string.IsNullOrWhiteSpace(phone))
            throw new ArgumentException("El número de teléfono móvil es requerido.");

        if (!termsAccepted)
            throw new InvalidOperationException("Debes aceptar las condiciones de uso y políticas de privacidad para continuar.");

        var (normalizedProfileName, normalizedUsername, normalizedBio) = await ValidateAndNormalizePublicProfileAsync(
            profileName,
            username,
            bio,
            requireProfileName: true,
            requireUsername: true,
            excludeUserId: null,
            cancellationToken);

        var normalizedEmail = email.Trim().ToLowerInvariant();
        var existingEmail = await _dbContext.Users.AnyAsync(u => u.Email == normalizedEmail, cancellationToken);
        if (existingEmail)
            throw new InvalidOperationException("El correo electrónico ya está registrado.");

        var normalizedPhone = _twilioVerifyService.NormalizePhoneNumber(phone);
        var existingPhone = await _dbContext.Users.AnyAsync(u => u.Telefono == normalizedPhone, cancellationToken);
        if (existingPhone)
            throw new InvalidOperationException("Este número de teléfono ya está registrado en otra cuenta.");

        // Validar código o verificar que el teléfono fue validado previamente en la sesión
        var verifyResult = await _twilioVerifyService.CheckVerificationCodeAsync(normalizedPhone, verificationCode ?? string.Empty, cancellationToken);
        if (!verifyResult.Verified)
        {
            throw new InvalidOperationException(verifyResult.Message);
        }

        var fullName = string.IsNullOrWhiteSpace(lastName) 
            ? firstName.Trim() 
            : $"{firstName.Trim()} {lastName.Trim()}";

        var finalPais = !string.IsNullOrWhiteSpace(pais) ? pais : DetectCountryFromPhone(normalizedPhone);

        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = normalizedEmail,
            Name = fullName,
            LastName = lastName?.Trim(),
            ProfileName = normalizedProfileName,
            Username = normalizedUsername,
            Bio = normalizedBio,
            BirthDate = birthDate,
            Gender = gender?.Trim(),
            Telefono = normalizedPhone,
            IsPhoneVerified = true,
            PhoneVerificationChannel = verificationChannel ?? "whatsapp",
            TermsAccepted = true,
            TermsAcceptedAt = DateTime.UtcNow,
            DocumentoIdentidad = documentoIdentidad?.Trim() ?? string.Empty,
            Pais = finalPais,
            PasswordHash = _passwordHasher.HashPassword(password),
            Role = "User",
            DailySwipesConsumed = 0,
            LastSwipeResetDate = DateTime.UtcNow,
            IsPremium = false,
            SubscriptionPlan = "Free",
            CreatedAt = DateTime.UtcNow
        };

        await _dbContext.Users.AddAsync(user, cancellationToken);
        await _dbContext.SaveChangesAsync(cancellationToken);

        _twilioVerifyService.ClearPhoneVerification(normalizedPhone);

        _ = Task.Run(async () =>
        {
            try
            {
                await _sendGridEmailService.SendWelcomeEmailAsync(user.Email, new WelcomeEmailData
                {
                    UserName = user.Name,
                    UploadBookUrl = "https://www.intercambialibros.cl/libreta",
                    DiscoverUrl = "https://www.intercambialibros.cl/"
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error al enviar correo de bienvenida a {Email}", user.Email);
            }
        });

        var token = _jwtTokenGenerator.GenerateToken(user);
        return MapToAuthResponse(user, token);
    }

    public async Task<AuthResponseDto> CompleteOnboardingAsync(
        Guid userId,
        string phone,
        string? code,
        DateTime? birthDate,
        string? gender,
        string? documentoIdentidad,
        string? pais,
        string? profileName = null,
        string? username = null,
        string? bio = null,
        CancellationToken cancellationToken = default)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user == null)
            throw new KeyNotFoundException("Usuario no encontrado.");

        var normalizedPhone = _twilioVerifyService.NormalizePhoneNumber(phone);
        if (string.IsNullOrWhiteSpace(normalizedPhone))
            throw new ArgumentException("Número de teléfono inválido.");

        var phoneInUse = await _dbContext.Users.AnyAsync(u => u.Id != userId && u.Telefono == normalizedPhone, cancellationToken);
        if (phoneInUse)
            throw new InvalidOperationException("Este número de teléfono ya está registrado en otra cuenta.");

        var verifyResult = await _twilioVerifyService.CheckVerificationCodeAsync(normalizedPhone, code ?? string.Empty, cancellationToken);
        if (!verifyResult.Verified)
            throw new InvalidOperationException(verifyResult.Message);

        var effectiveProfileName = string.IsNullOrWhiteSpace(user.ProfileName) ? profileName : user.ProfileName;
        var (normalizedProfileName, normalizedUsername, normalizedBio) = await ValidateAndNormalizePublicProfileAsync(
            effectiveProfileName,
            username ?? user.Username,
            bio ?? user.Bio,
            requireProfileName: string.IsNullOrWhiteSpace(user.ProfileName) && !string.IsNullOrWhiteSpace(profileName),
            requireUsername: string.IsNullOrWhiteSpace(user.Username) && !string.IsNullOrWhiteSpace(username),
            excludeUserId: userId,
            cancellationToken);

        user.Telefono = normalizedPhone;
        user.IsPhoneVerified = true;
        if (string.IsNullOrWhiteSpace(user.ProfileName) && !string.IsNullOrWhiteSpace(normalizedProfileName))
            user.ProfileName = normalizedProfileName;
        if (!string.IsNullOrWhiteSpace(normalizedUsername))
            user.Username = normalizedUsername;
        if (bio != null)
            user.Bio = normalizedBio;
        if (birthDate.HasValue) user.BirthDate = birthDate;
        if (!string.IsNullOrWhiteSpace(gender)) user.Gender = gender;
        if (!string.IsNullOrWhiteSpace(documentoIdentidad)) user.DocumentoIdentidad = documentoIdentidad;
        if (!string.IsNullOrWhiteSpace(pais)) user.Pais = pais;
        else if (string.IsNullOrWhiteSpace(user.Pais)) user.Pais = DetectCountryFromPhone(normalizedPhone);

        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        _twilioVerifyService.ClearPhoneVerification(normalizedPhone);

        var token = _jwtTokenGenerator.GenerateToken(user);
        return MapToAuthResponse(user, token);
    }

    private static string DetectCountryFromPhone(string phone)
    {
        if (phone.StartsWith("+56")) return "Chile";
        if (phone.StartsWith("+52")) return "México";
        if (phone.StartsWith("+57")) return "Colombia";
        if (phone.StartsWith("+54")) return "Argentina";
        if (phone.StartsWith("+51")) return "Perú";
        if (phone.StartsWith("+34")) return "España";
        if (phone.StartsWith("+1")) return "Estados Unidos";
        return "Chile";
    }

    public async Task<AuthResponseDto> LoginAsync(string email, string password, CancellationToken cancellationToken = default)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
        if (user == null || string.IsNullOrEmpty(user.PasswordHash))
        {
            throw new UnauthorizedAccessException("Credenciales de inicio de sesión incorrectas.");
        }

        if (user.IsBlocked)
        {
            throw new InvalidOperationException("Tu cuenta ha sido bloqueada debido a políticas de uso de la plataforma. Si crees que se trata de un error, por favor ponte en contacto con nuestro equipo de soporte.");
        }

        var isPasswordValid = _passwordHasher.VerifyPassword(password, user.PasswordHash);
        if (!isPasswordValid)
        {
            throw new UnauthorizedAccessException("Credenciales de inicio de sesión incorrectas.");
        }

        user.LastAccessAt = DateTime.UtcNow;
        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var token = _jwtTokenGenerator.GenerateToken(user);

        return MapToAuthResponse(user, token);
    }

    public async Task<AuthResponseDto> GoogleLoginAsync(string googleSub, string email, string name, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(googleSub) || string.IsNullOrWhiteSpace(email))
        {
            throw new ArgumentException("El identificador de Google y el correo electrónico son obligatorios.");
        }

        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.GoogleSub == googleSub, cancellationToken);
        if (user != null && user.IsBlocked)
        {
            throw new InvalidOperationException("Tu cuenta ha sido bloqueada debido a políticas de uso de la plataforma. Si crees que se trata de un error, por favor ponte en contacto con nuestro equipo de soporte.");
        }

        if (user == null)
        {
            user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
            if (user != null && user.IsBlocked)
            {
                throw new InvalidOperationException("Tu cuenta ha sido bloqueada debido a políticas de uso de la plataforma. Si crees que se trata de un error, por favor ponte en contacto con nuestro equipo de soporte.");
            }

            if (user != null)
            {
                user.GoogleSub = googleSub;
                if (string.IsNullOrEmpty(user.Name) && !string.IsNullOrEmpty(name))
                {
                    user.Name = name;
                }

                _dbContext.Users.Update(user);
                await _dbContext.SaveChangesAsync(cancellationToken);
            }
            else
            {
                user = new User
                {
                    Id = Guid.NewGuid(),
                    Email = email,
                    Name = name,
                    DocumentoIdentidad = string.Empty,
                    Pais = string.Empty,
                    GoogleSub = googleSub,
                    PasswordHash = null,
                    Role = "User",
                    DailySwipesConsumed = 0,
                    LastSwipeResetDate = DateTime.UtcNow,
                    IsPremium = false,
                    SubscriptionPlan = "Free",
                    CreatedAt = DateTime.UtcNow
                };

                await _dbContext.Users.AddAsync(user, cancellationToken);
                await _dbContext.SaveChangesAsync(cancellationToken);
            }
        }

        user.LastAccessAt = DateTime.UtcNow;
        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var token = _jwtTokenGenerator.GenerateToken(user);

        return MapToAuthResponse(user, token);
    }

    public async Task<bool> SavePreferencesAsync(Guid userId, List<string> preferenceTags, CancellationToken cancellationToken = default)
    {
        var userExists = await _dbContext.Users.AnyAsync(u => u.Id == userId, cancellationToken);
        if (!userExists)
        {
            throw new KeyNotFoundException("Usuario no encontrado.");
        }

        // 1. Eliminar directamente desde la base de datos las preferencias anteriores de este usuario
        var existingPreferences = await _dbContext.UserPreferences
            .Where(p => p.UserId == userId)
            .ToListAsync(cancellationToken);

        if (existingPreferences.Any())
        {
            _dbContext.UserPreferences.RemoveRange(existingPreferences);
        }

        // 2. Insertar las nuevas preferencias
        var newPreferences = preferenceTags.Distinct().Select(tag => new UserPreference
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            PreferenceTag = tag,
            CreatedAt = DateTime.UtcNow
        });

        await _dbContext.UserPreferences.AddRangeAsync(newPreferences, cancellationToken);

        // 3. Guardar cambios de forma atómica
        await _dbContext.SaveChangesAsync(cancellationToken);

        return true;
    }

    public async Task<(bool ProfileNameAvailable, bool UsernameAvailable, string? Message)> CheckProfileAvailabilityAsync(
        string? profileName,
        string? username,
        Guid? excludeUserId = null,
        CancellationToken cancellationToken = default)
    {
        bool profileNameAvailable = true;
        bool usernameAvailable = true;

        if (!string.IsNullOrWhiteSpace(profileName))
        {
            var trimmedProfileName = profileName.Trim();
            if (trimmedProfileName.Length > 30)
            {
                return (false, true, "El nombre del perfil no puede superar los 30 caracteres.");
            }

            var profileExists = await _dbContext.Users.AnyAsync(
                u => (!excludeUserId.HasValue || u.Id != excludeUserId.Value)
                    && u.ProfileName != null
                    && u.ProfileName.ToLower() == trimmedProfileName.ToLower(),
                cancellationToken);
            if (profileExists)
            {
                profileNameAvailable = false;
            }
        }

        if (!string.IsNullOrWhiteSpace(username))
        {
            var normalizedUsername = NormalizeUsername(username);
            if (string.IsNullOrWhiteSpace(normalizedUsername) || normalizedUsername.Length < 3 || normalizedUsername.Length > 30 || !IsValidUsernameFormat(normalizedUsername))
            {
                return (profileNameAvailable, false, "El usuario (@) debe tener entre 3 y 30 caracteres y solo puede contener letras, números, puntos o guiones bajos.");
            }

            var usernameExists = await _dbContext.Users.AnyAsync(
                u => (!excludeUserId.HasValue || u.Id != excludeUserId.Value)
                    && u.Username != null
                    && u.Username.ToLower() == normalizedUsername,
                cancellationToken);
            if (usernameExists)
            {
                usernameAvailable = false;
            }
        }

        string? message = null;
        if (!profileNameAvailable && !usernameAvailable)
            message = "El nombre del perfil y el usuario (@) ya están en uso.";
        else if (!profileNameAvailable)
            message = "Este nombre del perfil ya está en uso. Por favor elige otro.";
        else if (!usernameAvailable)
            message = "Este usuario (@) ya está en uso. Por favor elige otro.";

        return (profileNameAvailable, usernameAvailable, message);
    }

    public async Task<AuthResponseDto> UpdateProfileDetailsAsync(
        Guid userId,
        string? profileName,
        string? username,
        string? bio,
        CancellationToken cancellationToken = default)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user == null)
        {
            throw new KeyNotFoundException("Usuario no encontrado.");
        }

        // El nombre del perfil es único desde el registro inicial y no debe poder actualizarse una vez definido.
        if (!string.IsNullOrWhiteSpace(user.ProfileName) &&
            !string.IsNullOrWhiteSpace(profileName) &&
            !string.Equals(user.ProfileName.Trim(), profileName.Trim(), StringComparison.Ordinal))
        {
            throw new InvalidOperationException("El nombre del perfil no puede modificarse después del registro inicial.");
        }

        var effectiveProfileName = string.IsNullOrWhiteSpace(user.ProfileName) ? profileName : user.ProfileName;

        var (normalizedProfileName, normalizedUsername, normalizedBio) = await ValidateAndNormalizePublicProfileAsync(
            effectiveProfileName,
            username,
            bio,
            requireProfileName: string.IsNullOrWhiteSpace(user.ProfileName) && !string.IsNullOrWhiteSpace(profileName),
            requireUsername: true,
            excludeUserId: userId,
            cancellationToken);

        if (string.IsNullOrWhiteSpace(user.ProfileName) && !string.IsNullOrWhiteSpace(normalizedProfileName))
        {
            user.ProfileName = normalizedProfileName;
        }

        user.Username = normalizedUsername;
        user.Bio = normalizedBio;

        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var token = _jwtTokenGenerator.GenerateToken(user);
        return MapToAuthResponse(user, token);
    }

    private async Task<(string? ProfileName, string? Username, string? Bio)> ValidateAndNormalizePublicProfileAsync(
        string? profileName,
        string? username,
        string? bio,
        bool requireProfileName,
        bool requireUsername,
        Guid? excludeUserId,
        CancellationToken cancellationToken)
    {
        string? normalizedProfileName = string.IsNullOrWhiteSpace(profileName) ? null : profileName.Trim();
        if (requireProfileName && string.IsNullOrWhiteSpace(normalizedProfileName))
        {
            throw new ArgumentException("El nombre del perfil es obligatorio.");
        }
        if (normalizedProfileName != null && normalizedProfileName.Length > 30)
        {
            throw new ArgumentException("El nombre del perfil no puede superar los 30 caracteres.");
        }

        string? normalizedUsername = string.IsNullOrWhiteSpace(username) ? null : NormalizeUsername(username);
        if (requireUsername && string.IsNullOrWhiteSpace(normalizedUsername))
        {
            throw new ArgumentException("El usuario (@) es obligatorio.");
        }
        if (normalizedUsername != null)
        {
            if (normalizedUsername.Length < 3 || normalizedUsername.Length > 30 || !IsValidUsernameFormat(normalizedUsername))
            {
                throw new ArgumentException("El usuario (@) debe tener entre 3 y 30 caracteres y solo puede contener letras, números, puntos o guiones bajos.");
            }
        }

        string? normalizedBio = string.IsNullOrWhiteSpace(bio) ? null : bio.Trim();
        if (normalizedBio != null && normalizedBio.Length > 150)
        {
            throw new ArgumentException("La presentación no puede superar los 150 caracteres.");
        }

        if (normalizedProfileName != null)
        {
            var profileExists = await _dbContext.Users.AnyAsync(
                u => (!excludeUserId.HasValue || u.Id != excludeUserId.Value)
                    && u.ProfileName != null
                    && u.ProfileName.ToLower() == normalizedProfileName.ToLower(),
                cancellationToken);
            if (profileExists)
            {
                throw new InvalidOperationException("Este nombre del perfil ya está en uso. Por favor elige otro.");
            }
        }

        if (normalizedUsername != null)
        {
            var usernameExists = await _dbContext.Users.AnyAsync(
                u => (!excludeUserId.HasValue || u.Id != excludeUserId.Value)
                    && u.Username != null
                    && u.Username.ToLower() == normalizedUsername,
                cancellationToken);
            if (usernameExists)
            {
                throw new InvalidOperationException("Este usuario (@) ya está en uso. Por favor elige otro.");
            }
        }

        return (normalizedProfileName, normalizedUsername, normalizedBio);
    }

    private static string NormalizeUsername(string username)
    {
        return username.Trim().TrimStart('@').ToLowerInvariant();
    }

    private static bool IsValidUsernameFormat(string normalizedUsername)
    {
        return System.Text.RegularExpressions.Regex.IsMatch(normalizedUsername, "^[a-z0-9._]{3,30}$");
    }

    public async Task<AuthResponseDto> UpdateProfileAsync(Guid userId, string documentoIdentidad, string pais, string telefono, CancellationToken cancellationToken = default)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user == null)
        {
            throw new KeyNotFoundException("Usuario no encontrado.");
        }

        user.DocumentoIdentidad = documentoIdentidad;
        user.Pais = pais;
        if (!string.IsNullOrWhiteSpace(telefono))
        {
            user.Telefono = telefono;
        }

        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var token = _jwtTokenGenerator.GenerateToken(user);

        return MapToAuthResponse(user, token);
    }

    public async Task<AuthResponseDto> UpdateAvatarAsync(Guid userId, string profileImageUrl, CancellationToken cancellationToken = default)
    {
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user == null)
        {
            throw new KeyNotFoundException("Usuario no encontrado.");
        }

        user.ProfileImageUrl = profileImageUrl;

        _dbContext.Users.Update(user);
        await _dbContext.SaveChangesAsync(cancellationToken);

        var token = _jwtTokenGenerator.GenerateToken(user);

        return MapToAuthResponse(user, token);
    }

    public async Task<UserProfileDto> GetProfileAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var user = await _dbContext.Users
            .Include(u => u.Preferences)
            .FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user == null)
        {
            throw new KeyNotFoundException($"El usuario con ID {userId} no existe.");
        }

        var now = DateTime.UtcNow;
        user.LastAccessAt = now;
        bool userModified = true;

        // 1. Validar y aplicar expiración automática de membresía Premium
        if (UserCycleHelper.CheckAndApplySubscriptionExpiration(user, now))
        {
            userModified = true;
        }

        // 2. Control de ciclo mensual de swipes basado en mes corrido desde el registro
        if (UserCycleHelper.CheckAndApplyMonthlySwipeReset(user, now))
        {
            userModified = true;
        }

        var settings = await _dbContext.GlobalSettings.FirstOrDefaultAsync(cancellationToken);
        int baseLimit = user.IsPremium ? (settings?.DailySwipeLimitPremium ?? 1000) : (settings?.DailySwipeLimitFree ?? 40);
        int effectiveLimit = baseLimit;

        if (!user.IsPremium)
        {
            effectiveLimit = baseLimit + user.BonusSwipesGranted;

            if (user.DailySwipesConsumed >= effectiveLimit && user.BonusSwipesGranted < 50)
            {
                if (user.LastBonusGrantedAt.HasValue && (now - user.LastBonusGrantedAt.Value).TotalHours >= 24)
                {
                    user.BonusSwipesGranted = Math.Min(50, user.BonusSwipesGranted + 10);
                    user.LastBonusGrantedAt = now;
                    effectiveLimit = baseLimit + user.BonusSwipesGranted;
                    userModified = true;
                }
            }
        }

        if (userModified)
        {
            _dbContext.Users.Update(user);
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        return new UserProfileDto
        {
            Id = user.Id,
            Email = user.Email,
            Name = user.Name,
            LastName = user.LastName,
            ProfileName = user.ProfileName,
            Username = user.Username,
            Bio = user.Bio,
            BirthDate = user.BirthDate,
            Gender = user.Gender,
            IsPhoneVerified = user.IsPhoneVerified,
            DocumentoIdentidad = user.DocumentoIdentidad,
            Pais = user.Pais,
            Telefono = user.Telefono,
            ProfileImageUrl = user.ProfileImageUrl,
            IsPremium = user.IsPremium,
            SubscriptionPlan = user.SubscriptionPlan,
            SubscriptionEndDate = user.SubscriptionEndDate,
            IsSubscriptionCancelled = user.IsSubscriptionCancelled,
            Role = user.Role,
            Preferences = user.Preferences.Select(p => p.PreferenceTag).ToList(),
            DailySwipesConsumed = user.DailySwipesConsumed,
            DailySwipeLimit = effectiveLimit,
            UnlimitedLikesUntil = user.UnlimitedLikesUntil,
            BooksBoostedUntil = user.BooksBoostedUntil,
            MatchPassUntil = user.MatchPassUntil,
            ExtraCatalogSearchesGranted = user.ExtraCatalogSearchesGranted,
            TotalSwipesLifetime = user.TotalSwipesLifetime
        };
    }

    public async Task<(bool Success, string Message)> RequestPasswordResetAsync(string email, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(email))
        {
            return (false, "Debes ingresar tu correo electrónico.");
        }

        var normalizedEmail = email.Trim().ToLowerInvariant();
        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Email.ToLower() == normalizedEmail, cancellationToken);

        // Por seguridad (prevenir enumeración de cuentas), responder con mensaje neutro exitoso
        if (user == null)
        {
            return (true, "Si el correo está registrado en Intercambialibros, recibirás un enlace para restablecer tu contraseña.");
        }

        // Generar token criptográficamente seguro
        var tokenBytes = RandomNumberGenerator.GetBytes(32);
        var token = Convert.ToHexString(tokenBytes).ToLowerInvariant();

        // Guardar token en caché con validez de 1 hora
        var cacheKey = $"pwd_reset_{token}";
        _cacheService.Set(cacheKey, user.Email, TimeSpan.FromHours(1));

        // Construir link dinámico apuntando al frontend
        var baseUrl = _configuration["Frontend:BaseUrl"] ?? "https://www.intercambialibros.cl";
        baseUrl = baseUrl.TrimEnd('/');
        var resetLink = $"{baseUrl}/recuperar-password?token={token}&email={Uri.EscapeDataString(user.Email)}";

        // Preparar modelo de datos para el correo
        var emailData = new PasswordResetEmailData
        {
            UserName = !string.IsNullOrWhiteSpace(user.Name) ? user.Name : "Lector",
            UserEmail = user.Email,
            ResetLink = resetLink,
            ExpirationMinutes = 60,
            SupportEmail = _configuration["SendGrid:FromEmail"] ?? "soporte@intercambialibros.cl"
        };

        await _sendGridEmailService.SendPasswordResetEmailAsync(user.Email, emailData);

        return (true, "Si el correo está registrado en Intercambialibros, recibirás un enlace para restablecer tu contraseña.");
    }

    public async Task<(bool Success, string Message)> ResetPasswordAsync(string email, string token, string newPassword, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return (false, "El token de recuperación es requerido.");
        }

        if (string.IsNullOrWhiteSpace(newPassword) || newPassword.Length < 6)
        {
            return (false, "La nueva contraseña debe tener al menos 6 caracteres.");
        }

        var cacheKey = $"pwd_reset_{token.Trim().ToLowerInvariant()}";
        var cachedEmail = _cacheService.Get<string>(cacheKey);

        if (string.IsNullOrWhiteSpace(cachedEmail))
        {
            return (false, "El enlace de recuperación es inválido o ha expirado. Por favor solicita uno nuevo.");
        }

        if (!string.IsNullOrWhiteSpace(email) && !string.Equals(cachedEmail.Trim(), email.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            return (false, "El correo electrónico no coincide con el token de recuperación.");
        }

        var user = await _dbContext.Users.FirstOrDefaultAsync(u => u.Email.ToLower() == cachedEmail.ToLower(), cancellationToken);
        if (user == null)
        {
            return (false, "No se encontró el usuario asociado a esta solicitud.");
        }

        user.PasswordHash = _passwordHasher.HashPassword(newPassword);
        await _dbContext.SaveChangesAsync(cancellationToken);

        // Invalidar el token consumido
        _cacheService.Remove(cacheKey);

        return (true, "Tu contraseña ha sido restablecida exitosamente. Ya puedes iniciar sesión con tu nueva contraseña.");
    }

    private static AuthResponseDto MapToAuthResponse(User user, string token)
    {
        return new AuthResponseDto
        {
            Id = user.Id,
            Email = user.Email,
            Name = user.Name,
            LastName = user.LastName,
            ProfileName = user.ProfileName,
            Username = user.Username,
            Bio = user.Bio,
            BirthDate = user.BirthDate,
            Gender = user.Gender,
            IsPhoneVerified = user.IsPhoneVerified,
            DocumentoIdentidad = user.DocumentoIdentidad,
            Pais = user.Pais,
            Telefono = user.Telefono,
            ProfileImageUrl = user.ProfileImageUrl,
            Role = user.Role,
            IsPremium = user.IsPremium,
            SubscriptionPlan = user.SubscriptionPlan,
            SubscriptionEndDate = user.SubscriptionEndDate,
            IsSubscriptionCancelled = user.IsSubscriptionCancelled,
            Token = token
        };
    }
}
