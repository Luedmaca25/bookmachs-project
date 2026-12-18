using Bookmachs.Refactored.Api.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Bookmachs.Refactored.Api.Infrastructure.Persistence;

public class BookmachsDbContext : DbContext
{
    public BookmachsDbContext(DbContextOptions<BookmachsDbContext> options) : base(options)
    {
    }

    public DbSet<User> Users { get; set; } = null!;
    public DbSet<Book> Books { get; set; } = null!;
    public DbSet<MatchTransaction> MatchTransactions { get; set; } = null!;
    public DbSet<Subscription> Subscriptions { get; set; } = null!;
    public DbSet<UserPreference> UserPreferences { get; set; } = null!;
    public DbSet<UserBookInteraction> UserBookInteractions { get; set; } = null!;
    public DbSet<GlobalSettings> GlobalSettings { get; set; } = null!;
    public DbSet<MasterPreferenceTag> MasterPreferenceTags { get; set; } = null!;
    public DbSet<PreferenceCategoryMapping> PreferenceCategoryMappings { get; set; } = null!;
    public DbSet<TimelineEvent> TimelineEvents { get; set; } = null!;
    public DbSet<UserAddonPurchase> UserAddonPurchases { get; set; } = null!;
    public DbSet<UserSession> UserSessions { get; set; } = null!;
    public DbSet<UserFollow> UserFollows { get; set; } = null!;

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // --- Configuración de User ---
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(u => u.Id);
            entity.Property(u => u.Email).IsRequired().HasMaxLength(150);
            entity.HasIndex(u => u.Email).IsUnique();
            entity.Property(u => u.Name).IsRequired().HasMaxLength(100);
            entity.Property(u => u.LastName).HasMaxLength(100);
            entity.Property(u => u.ProfileName).HasMaxLength(30).IsRequired(false);
            entity.HasIndex(u => u.ProfileName)
                .IsUnique()
                .HasFilter("[ProfileName] IS NOT NULL AND [ProfileName] <> ''");
            entity.Property(u => u.Username).HasMaxLength(30).IsRequired(false);
            entity.HasIndex(u => u.Username)
                .IsUnique()
                .HasFilter("[Username] IS NOT NULL AND [Username] <> ''");
            entity.Property(u => u.Bio).HasMaxLength(150).IsRequired(false);
            entity.Property(u => u.DocumentoIdentidad).HasMaxLength(50).IsRequired(false);
            entity.Property(u => u.Pais).HasMaxLength(50).IsRequired(false);
            entity.Property(u => u.Telefono).HasMaxLength(30).IsRequired(false);
            entity.HasIndex(u => u.Telefono)
                .IsUnique()
                .HasFilter("[Telefono] IS NOT NULL AND [Telefono] <> ''");
            entity.Property(u => u.Gender).HasMaxLength(30);
            entity.Property(u => u.PhoneVerificationChannel).HasMaxLength(20);
            entity.Property(u => u.ProfileImageUrl).HasMaxLength(500);
            entity.Property(u => u.SubscriptionPlan).IsRequired().HasMaxLength(20);
            entity.Property(u => u.Role).IsRequired().HasMaxLength(20);
            entity.HasIndex(u => u.GoogleSub).HasFilter("[GoogleSub] IS NOT NULL");
        });

        // --- Configuración de Book ---
        modelBuilder.Entity<Book>(entity =>
        {
            entity.HasKey(b => b.Id);
            entity.Property(b => b.Title).IsRequired().HasMaxLength(200);
            entity.Property(b => b.Author).IsRequired().HasMaxLength(100);
            entity.Property(b => b.PublicationDescription).HasMaxLength(2200).IsRequired(false);
            entity.Property(b => b.Condition).IsRequired().HasMaxLength(20);
            entity.Property(b => b.Category).HasMaxLength(100);
            entity.Property(b => b.BaseValue).HasPrecision(18, 2);

            // Relación del libro con su propietario original
            entity.HasOne(b => b.Owner)
                .WithMany(u => u.Books)
                .HasForeignKey(b => b.OwnerId)
                .OnDelete(DeleteBehavior.Restrict);

            // Relación con el usuario que tiene reservado el libro
            entity.HasOne(b => b.ReservedByUser)
                .WithMany()
                .HasForeignKey(b => b.ReservedByUserId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        // --- Configuración de MatchTransaction ---
        modelBuilder.Entity<MatchTransaction>(entity =>
        {
            entity.HasKey(t => t.Id);
            entity.Property(t => t.FeeAmount).HasPrecision(18, 2);
            entity.Property(t => t.PaymentStatus).IsRequired().HasMaxLength(20);
            entity.Property(t => t.LogisticsStatus).IsRequired().HasMaxLength(20);
            entity.Property(t => t.LogisticsMethod).HasMaxLength(50);
            entity.Property(t => t.PaymentHoldId).HasMaxLength(100);
            entity.Property(t => t.BuyOrder).HasMaxLength(50);
            entity.HasIndex(t => t.BuyOrder).IsUnique().HasFilter("[BuyOrder] IS NOT NULL");
            entity.Property(t => t.ShippingAddress).HasMaxLength(300);
            entity.Property(t => t.ShippingCity).HasMaxLength(100);
            entity.Property(t => t.ShippingRegion).HasMaxLength(100);
            entity.Property(t => t.TrackingNumber).HasMaxLength(100);
            entity.Property(t => t.CourierName).HasMaxLength(100);
            entity.Property(t => t.AdminNotes).HasMaxLength(1000);
            entity.Property(t => t.PostSaleStatus).HasMaxLength(50);
            entity.Property(t => t.PostSaleNotes).HasMaxLength(1000);

            // Relación de Match con el Solicitante (Requester)
            entity.HasOne(t => t.RequesterUser)
                .WithMany()
                .HasForeignKey(t => t.RequesterUserId)
                .OnDelete(DeleteBehavior.Restrict);

            // Relación de Match con el Dueño del Libro
            entity.HasOne(t => t.OwnerUser)
                .WithMany()
                .HasForeignKey(t => t.OwnerUserId)
                .OnDelete(DeleteBehavior.Restrict);

            // Relación de Match con el Libro
            entity.HasOne(t => t.Book)
                .WithMany()
                .HasForeignKey(t => t.BookId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        // --- Configuración de Subscription ---
        modelBuilder.Entity<Subscription>(entity =>
        {
            entity.HasKey(s => s.Id);
            entity.Property(s => s.PlanName).IsRequired().HasMaxLength(20);
            entity.Property(s => s.Price).HasPrecision(18, 2);
            entity.Property(s => s.ExternalSubscriptionId).HasMaxLength(100);

            // Relación de suscripción con usuario
            entity.HasOne(s => s.User)
                .WithMany(u => u.Subscriptions)
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // --- Configuración de UserPreference ---
        modelBuilder.Entity<UserPreference>(entity =>
        {
            entity.HasKey(p => p.Id);
            entity.Property(p => p.PreferenceTag).IsRequired().HasMaxLength(50);

            // Relación de preferencia con usuario
            entity.HasOne(p => p.User)
                .WithMany(u => u.Preferences)
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // --- Configuración de GlobalSettings ---
        modelBuilder.Entity<GlobalSettings>(entity =>
        {
            entity.HasKey(g => g.Id);
            entity.Property(g => g.BasicPlanPriceUsd).HasPrecision(18, 2);
            entity.Property(g => g.PremiumPlanPriceUsd).HasPrecision(18, 2);
            entity.Property(g => g.PremiumProPlanPriceUsd).HasPrecision(18, 2);
            entity.Property(g => g.FeePercentage).HasPrecision(5, 4); // ej: 0.3000
            entity.Property(g => g.MinFeeAmount).HasPrecision(18, 2);
            entity.Property(g => g.MaxFeeAmount).HasPrecision(18, 2);
            entity.Property(g => g.PriceFlechazos1h).HasPrecision(18, 2);
            entity.Property(g => g.PriceLluviaLibros1h).HasPrecision(18, 2);
        });

        // --- Configuración de MasterPreferenceTag ---
        modelBuilder.Entity<MasterPreferenceTag>(entity =>
        {
            entity.HasKey(m => m.Id);
            entity.Property(m => m.Name).IsRequired().HasMaxLength(150);
            entity.Property(m => m.Description).HasMaxLength(500);
            entity.HasIndex(m => m.Name).IsUnique();

            entity.HasMany(m => m.MappedCategories)
                .WithOne(c => c.MasterPreferenceTag)
                .HasForeignKey(c => c.MasterPreferenceTagId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // --- Configuración de PreferenceCategoryMapping ---
        modelBuilder.Entity<PreferenceCategoryMapping>(entity =>
        {
            entity.HasKey(c => c.Id);
            entity.Property(c => c.CategoryName).IsRequired().HasMaxLength(250);
            entity.Property(c => c.SubcategoryName).HasMaxLength(250);
        });

        // --- Configuración de TimelineEvent ---
        modelBuilder.Entity<TimelineEvent>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.Property(e => e.EventType).IsRequired().HasMaxLength(50);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(200);
            entity.Property(e => e.Description).IsRequired().HasMaxLength(500);
            entity.Property(e => e.ReviewComment).HasMaxLength(500);

            entity.HasOne(e => e.MatchTransaction)
                .WithMany()
                .HasForeignKey(e => e.MatchTransactionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // --- Configuración de UserBookInteraction ---
        modelBuilder.Entity<UserBookInteraction>(entity =>
        {
            entity.HasKey(i => i.Id);
            entity.Property(i => i.BookId).IsRequired().HasMaxLength(128);
            entity.Property(i => i.Action).IsRequired().HasMaxLength(20);
            entity.HasIndex(i => new { i.UserId, i.BookId }).IsUnique();

            entity.HasOne(i => i.User)
                .WithMany()
                .HasForeignKey(i => i.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // --- Configuración de UserAddonPurchase ---
        modelBuilder.Entity<UserAddonPurchase>(entity =>
        {
            entity.HasKey(a => a.Id);
            entity.Property(a => a.AddonType).IsRequired().HasMaxLength(50);
            entity.Property(a => a.BuyOrder).IsRequired().HasMaxLength(100);
            entity.Property(a => a.PaymentStatus).IsRequired().HasMaxLength(30);
            entity.Property(a => a.Price).HasPrecision(18, 2);
            entity.HasIndex(a => a.BuyOrder);
            entity.HasIndex(a => new { a.UserId, a.AddonType });

            entity.HasOne(a => a.User)
                .WithMany()
                .HasForeignKey(a => a.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // --- Configuración de UserSession ---
        modelBuilder.Entity<UserSession>(entity =>
        {
            entity.HasKey(s => s.Id);
            entity.HasIndex(s => new { s.UserId, s.LastSeenAt });

            entity.HasOne(s => s.User)
                .WithMany(u => u.Sessions)
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // --- Configuración de UserFollow ---
        modelBuilder.Entity<UserFollow>(entity =>
        {
            entity.HasKey(f => f.Id);
            entity.HasIndex(f => new { f.FollowerId, f.FollowingId }).IsUnique();
            entity.HasIndex(f => f.FollowingId);

            entity.HasOne(f => f.Follower)
                .WithMany()
                .HasForeignKey(f => f.FollowerId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne(f => f.Following)
                .WithMany()
                .HasForeignKey(f => f.FollowingId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }
}

