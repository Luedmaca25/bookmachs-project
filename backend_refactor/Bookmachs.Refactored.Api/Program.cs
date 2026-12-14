using System;
using System.Text;
using Hangfire;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using Bookmachs.Refactored.Api.Infrastructure.Persistence;
using Bookmachs.Refactored.Api.Infrastructure.Services;
using Bookmachs.Refactored.Api.Domain.Services;
using Bookmachs.Refactored.Api.Infrastructure.Payments;
using Bookmachs.Refactored.Api.Services;
using Bookmachs.Refactored.Api.Security;
using Bookmachs.Refactored.Api.Jobs;

var builder = WebApplication.CreateBuilder(args);

// Add DbContext using SQL Server
builder.Services.AddDbContext<BookmachsDbContext>(options =>
    options.UseSqlServer(
        builder.Configuration.GetConnectionString("DefaultConnection"),
        b => b.MigrationsAssembly(typeof(BookmachsDbContext).Assembly.FullName)));

// Add Ecolectura DbContext using SQL Server
builder.Services.AddDbContext<EcolecturaDbContext>(options =>
    options.UseSqlServer(
        builder.Configuration.GetConnectionString("EcolecturaConnection")));

// Add Memory Cache
builder.Services.AddMemoryCache();

// Register Security & Core Infrastructure Services
builder.Services.AddScoped<ICacheService, MemoryCacheService>();
builder.Services.AddScoped<IJwtTokenGenerator, JwtTokenGenerator>();
builder.Services.AddScoped<IPasswordHasher, PasswordHasher>();
builder.Services.AddScoped<IFileStorageService, LocalFileStorageService>();
builder.Services.AddScoped<IPaymentGatewayService, PaymentGatewayService>();

// Register Simplified Domain Services
builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddScoped<IBookService, BookService>();
builder.Services.AddScoped<ITransactionService, TransactionService>();
builder.Services.AddScoped<ISocialService, SocialService>();
builder.Services.AddScoped<ISettingsService, SettingsService>();
builder.Services.AddScoped<ICategoryHomologationService, CategoryHomologationService>();
builder.Services.AddScoped<ISendGridEmailService, SendGridEmailService>();
builder.Services.AddHttpClient<ITwilioVerifyService, TwilioVerifyService>();
builder.Services.AddScoped<IExchangeFulfillmentJob, ExchangeFulfillmentJob>();
builder.Services.AddScoped<Bookmachs.Refactored.Api.Jobs.CleanupBooksJob>();

// Configure JwtBearer Authentication
var jwtSettings = builder.Configuration.GetSection("Jwt");
var key = Encoding.UTF8.GetBytes(jwtSettings["Secret"]!);

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtSettings["Issuer"],
        ValidAudience = jwtSettings["Audience"],
        IssuerSigningKey = new SymmetricSecurityKey(key),
        ClockSkew = TimeSpan.Zero
    };
});

// Configure CORS to allow frontend requests
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy.WithOrigins("http://localhost:5173")
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials();
    });
});

builder.Services.AddControllers();

// Configure Swagger/OpenAPI with Bearer token security definition
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "Bookmachs Refactored API",
        Version = "v1",
        Description = "API Simplificada del backend para Bookmachs - Arquitectura Consolidada"
    });

    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = SecuritySchemeType.ApiKey,
        Scheme = "Bearer",
        BearerFormat = "JWT",
        In = ParameterLocation.Header,
        Description = "Ingrese 'Bearer' [espacio] y luego su token JWT en el cuadro de texto.\r\n\r\nEjemplo: \"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...\""
    });

    options.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});

// Register Hangfire with SQL Server Storage
builder.Services.AddHangfire(config => config
    .SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
    .UseSimpleAssemblyNameTypeSerializer()
    .UseRecommendedSerializerSettings()
    .UseSqlServerStorage(
        builder.Configuration.GetConnectionString("DefaultConnection"),
        new Hangfire.SqlServer.SqlServerStorageOptions
        {
            CommandBatchMaxTimeout = TimeSpan.FromMinutes(5),
            SlidingInvisibilityTimeout = TimeSpan.FromMinutes(5),
            QueuePollInterval = TimeSpan.FromSeconds(15),
            UseRecommendedIsolationLevel = true,
            DisableGlobalLocks = true
        }));

builder.Services.AddHangfireServer();

var app = builder.Build();

// Exception handling middleware
app.UseMiddleware<ExceptionHandlingMiddleware>();

//if (app.Environment.IsDevelopment())
//{
app.UseSwagger();
app.UseSwaggerUI();
//}

app.UseCors("AllowFrontend");

//if (!app.Environment.IsDevelopment())
//{
//    app.UseHttpsRedirection();
//}

app.UseStaticFiles();

app.UseAuthentication();
app.UseAuthorization();

// Hangfire Dashboard configuration
if (app.Environment.IsDevelopment())
{
    app.UseHangfireDashboard();
}
else
{
    app.UseHangfireDashboard("/hangfire", new DashboardOptions
    {
        Authorization = new[] { new HangfireAuthorizationFilter() }
    });
}

// Apply database migrations and schedule recurrent jobs (CRON)
using (var scope = app.Services.CreateScope())
{
    // Aplicar migraciones pendientes automáticamente al iniciar la app
    var dbContext = scope.ServiceProvider.GetRequiredService<BookmachsDbContext>();
    try
    {
        dbContext.Database.Migrate();

        // Asegurar que los precios de complementos en GlobalSettings no queden en 0
        var globalSettings = dbContext.GlobalSettings.FirstOrDefault();
        if (globalSettings != null)
        {
            bool modified = false;
            if (globalSettings.PricePremium24h <= 0) { globalSettings.PricePremium24h = 2990m; modified = true; }
            if (globalSettings.PriceUnlimitedLikes24h <= 0) { globalSettings.PriceUnlimitedLikes24h = 1990m; modified = true; }
            if (globalSettings.PriceAuthorSearches10 <= 0) { globalSettings.PriceAuthorSearches10 = 990m; modified = true; }
            if (globalSettings.PriceBookBoost48h <= 0) { globalSettings.PriceBookBoost48h = 490m; modified = true; }
            if (globalSettings.PriceMatchPassWeek <= 0) { globalSettings.PriceMatchPassWeek = 2990m; modified = true; }
            if (globalSettings.PriceMatchPassDayPromo <= 0) { globalSettings.PriceMatchPassDayPromo = 990m; modified = true; }
            if (globalSettings.PriceFlechazos1h <= 0) { globalSettings.PriceFlechazos1h = 3990m; modified = true; }
            if (globalSettings.PriceLluviaLibros1h <= 0) { globalSettings.PriceLluviaLibros1h = 3990m; modified = true; }
            if (globalSettings.MatchPassPromoSwipesThreshold <= 0) { globalSettings.MatchPassPromoSwipesThreshold = 200; modified = true; }
            if (globalSettings.MatchPassPromoMinInterestedThreshold <= 0) { globalSettings.MatchPassPromoMinInterestedThreshold = 2; modified = true; }
            if (modified)
            {
                dbContext.SaveChanges();
            }
        }
    }
    catch (Exception ex)
    {
        Console.WriteLine($"[DbContext] Nota de migración al iniciar: {ex.Message}");
    }

    var recurringJobManager = scope.ServiceProvider.GetRequiredService<IRecurringJobManager>();
    recurringJobManager.AddOrUpdate<Bookmachs.Refactored.Api.Jobs.CleanupBooksJob>(
        "cleanup-expired-reservations-and-transactions-refactored",
        job => job.ExecuteAsync(),
        "*/15 * * * *");
}

app.MapControllers();

app.MapGet("/", () => Results.Ok(new
{
    status = "ok",
    application = "Bookmachs API"
}));

app.Run();
