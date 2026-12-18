import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { getFileUrl } from '../../lib/formatters';
import { useAuthStore } from '../authentication/store/authStore';

interface PublicProfileBook {
  id: string;
  title: string;
  author: string;
  description?: string;
  publicationDescription?: string;
  condition: string;
  category?: string;
  imageUrl?: string;
  isAvailable?: boolean;
}

interface PublicProfileData {
  userId: string;
  profileName: string;
  username?: string;
  bio?: string;
  profileImageUrl?: string;
  booksCount: number;
  completedExchangesCount: number;
  followersCount: number;
  isFollowing: boolean;
  isOwnProfile: boolean;
  affinityLabel?: string;
  sharedPreferences: string[];
  availableBooks: PublicProfileBook[];
}

export const PublicProfilePage: React.FC = () => {
  const { identifier } = useParams<{ identifier: string }>();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthStore();

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [followLoading, setFollowLoading] = useState(false);
  const [likedBookIds, setLikedBookIds] = useState<Set<string>>(new Set());
  const [likingBookId, setLikingBookId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [selectedCommentBook, setSelectedCommentBook] = useState<PublicProfileBook | null>(null);

  const booksGridRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    if (!identifier) return;
    let active = true;
    setLoading(true);
    setError(null);

    apiClient
      .get<PublicProfileData>(`/users/profile/${encodeURIComponent(identifier)}`)
      .then((data) => {
        if (!active) return;
        if (data.isOwnProfile) {
          navigate('/libreta', { replace: true });
          return;
        }
        setProfile(data);
      })
      .catch((err: any) => {
        if (active) {
          setError(err?.message || 'No pudimos encontrar el perfil de este lector.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [identifier, navigate]);

  const handleToggleFollow = async () => {
    if (!profile) return;
    if (!isAuthenticated) {
      navigate('/auth');
      return;
    }

    setFollowLoading(true);
    try {
      const res = profile.isFollowing
        ? await apiClient.delete<{ isFollowing: boolean; followersCount: number }>(`/users/${profile.userId}/follow`)
        : await apiClient.post<{ isFollowing: boolean; followersCount: number }>(`/users/${profile.userId}/follow`);

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: res.isFollowing,
              followersCount: res.followersCount,
            }
          : prev
      );
    } catch (err: any) {
      showToast(err?.message || 'No se pudo actualizar el seguimiento.');
    } finally {
      setFollowLoading(false);
    }
  };

  const handleLikeBook = async (book: PublicProfileBook) => {
    if (!isAuthenticated) {
      navigate('/auth');
      return;
    }
    if (likedBookIds.has(book.id) || likingBookId === book.id) return;

    setLikingBookId(book.id);
    try {
      await apiClient.post(`/books/${book.id}/swipe`, { action: 'like' });
      setLikedBookIds((prev) => {
        const next = new Set(prev);
        next.add(book.id);
        return next;
      });
      showToast(`Guardaste "${book.title}" en tus intereses para intercambiar.`);
    } catch (err: any) {
      showToast(err?.message || 'No se pudo registrar tu interés en este libro.');
    } finally {
      setLikingBookId(null);
    }
  };

  const handleProposeExchange = () => {
    if (!isAuthenticated) {
      navigate('/auth');
      return;
    }
    if (booksGridRef.current) {
      booksGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    showToast('Toca el corazón ♡ en el libro que te interesa para proponer un intercambio.');
  };

  if (loading) {
    return (
      <div className="inventory-container">
        <div className="inventory-loading">Cargando perfil del lector...</div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="inventory-container">
        <div className="inventory-empty-state">
          <span className="empty-state-icon">
            <i className="fa-solid fa-user-slash"></i>
          </span>
          <h3>Perfil no disponible</h3>
          <p>{error || 'Este perfil no existe o ya no está activo.'}</p>
          <button type="button" className="profile-add-book-pill font-heading" onClick={() => navigate('/')}>
            Volver a Descubrir
          </button>
        </div>
      </div>
    );
  }

  const displayInitial = profile.profileName.trim().charAt(0).toUpperCase() || 'U';
  const handle = profile.username ? `@${profile.username.replace(/^@/, '')}` : null;

  return (
    <div className="inventory-container">
      {/* Cabecera social: Visitando un feed */}
      <section className="profile-feed-header">
        <div className="profile-feed-identity">
          <div className="profile-avatar-circle">
            {profile.profileImageUrl ? (
              <img src={getFileUrl(profile.profileImageUrl)} alt={profile.profileName} />
            ) : (
              <span>{displayInitial}</span>
            )}
          </div>

          <div className="profile-identity-info">
            <h1 className="profile-display-name">{profile.profileName}</h1>
            {handle && <span className="profile-handle">{handle}</span>}
            {profile.bio && <p className="profile-bio">{profile.bio}</p>}
            <div className="profile-stats-row">
              <span><strong>{profile.booksCount}</strong> libros</span>
              <span className="profile-stats-dot">·</span>
              <span><strong>{profile.completedExchangesCount}</strong> intercambios</span>
              <span className="profile-stats-dot">·</span>
              <span><strong>{profile.followersCount}</strong> seguidores</span>
            </div>
          </div>
        </div>

        {profile.affinityLabel && (
          <div className="profile-affinity-row">
            <i className="fa-solid fa-book-open-reader" aria-hidden="true"></i>
            <span>
              <strong>{profile.affinityLabel}</strong>
              {profile.sharedPreferences.length > 0 && ` · ${profile.sharedPreferences.join(', ')}`}
            </span>
          </div>
        )}

        <div className="profile-visit-actions">
          <button
            type="button"
            className={`profile-follow-btn ${profile.isFollowing ? 'is-following' : ''}`}
            onClick={handleToggleFollow}
            disabled={followLoading}
          >
            {followLoading ? (
              <i className="fa-solid fa-spinner fa-spin"></i>
            ) : profile.isFollowing ? (
              <>
                <i className="fa-solid fa-check"></i>
                <span>Siguiendo</span>
              </>
            ) : (
              <span>Seguir</span>
            )}
          </button>

          <button
            type="button"
            className="profile-propose-btn"
            onClick={handleProposeExchange}
          >
            <i className="fa-solid fa-repeat"></i>
            <span>Proponer intercambio</span>
          </button>
        </div>
      </section>

      {toastMsg && <div className="inventory-toast success">{toastMsg}</div>}

      {/* Pestaña única subrayada: Libros disponibles */}
      <div className="profile-tabs-bar profile-tabs-bar-centered">
        <span className="profile-tab-item active">
          <span>Libros disponibles</span>
          <span className="profile-tab-count">{profile.availableBooks.length}</span>
        </span>
      </div>

      <div ref={booksGridRef}>
        {profile.availableBooks.length === 0 ? (
          <div className="inventory-empty-state">
            <span className="empty-state-icon">
              <i className="fa-solid fa-book-open"></i>
            </span>
            <h3>Sin libros disponibles por ahora</h3>
            <p>{profile.profileName} aún no tiene ejemplares disponibles para intercambio.</p>
          </div>
        ) : (
          <div className="profile-books-grid">
            {profile.availableBooks.map((book) => {
              const isLiked = likedBookIds.has(book.id);
              return (
                <article key={book.id} className="profile-book-tile">
                  <div className="profile-book-cover-wrap" onClick={() => setSelectedCommentBook(book)}>
                    {book.imageUrl ? (
                      <img src={getFileUrl(book.imageUrl)} alt={book.title} className="profile-book-cover-img" />
                    ) : (
                      <div className="profile-book-cover-fallback">
                        <i className="fa-solid fa-book"></i>
                      </div>
                    )}

                    <button
                      type="button"
                      className={`profile-book-action-circle profile-book-heart-btn ${isLiked ? 'is-liked' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleLikeBook(book);
                      }}
                      disabled={likingBookId === book.id}
                      title={isLiked ? 'Guardado en tus intereses' : 'Me interesa este libro'}
                      aria-label={`Me interesa ${book.title}`}
                    >
                      <i className={isLiked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}></i>
                    </button>
                  </div>

                  <div className="profile-book-meta">
                    <button
                      type="button"
                      className="profile-book-title-row"
                      onClick={() => setSelectedCommentBook(book)}
                    >
                      <span className="profile-book-title">{book.title}</span>
                      <i className="fa-solid fa-chevron-down profile-book-chevron" aria-hidden="true"></i>
                    </button>

                    <div className="profile-book-bottom-row">
                      <span className="profile-book-condition-pill">{book.condition || 'Bueno'}</span>
                      <button
                        type="button"
                        className={`profile-book-comment-btn ${book.publicationDescription ? 'has-note' : ''}`}
                        onClick={() => setSelectedCommentBook(book)}
                        title={`Ver comentario de ${profile.profileName}`}
                        aria-label="Ver comentario del libro"
                      >
                        <i className="fa-regular fa-comment"></i>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal de comentario del dueño del libro (💬) */}
      {selectedCommentBook &&
        createPortal(
          <div className="guest-limit-modal-overlay" onClick={() => setSelectedCommentBook(null)}>
            <div className="guest-limit-modal-card profile-note-modal" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="guest-limit-close-btn"
                onClick={() => setSelectedCommentBook(null)}
                aria-label="Cerrar"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>

              <div className="profile-note-modal-header">
                {selectedCommentBook.imageUrl ? (
                  <img src={getFileUrl(selectedCommentBook.imageUrl)} alt={selectedCommentBook.title} className="profile-note-cover" />
                ) : (
                  <div className="profile-note-cover profile-note-cover-fallback">
                    <i className="fa-solid fa-book"></i>
                  </div>
                )}
                <div className="profile-note-header-info">
                  <h3>{selectedCommentBook.title}</h3>
                  <p className="profile-note-author">{selectedCommentBook.author}</p>
                  <span className="profile-book-condition-pill">{selectedCommentBook.condition}</span>
                </div>
              </div>

              <div className="profile-note-section">
                <span className="profile-note-section-label">
                  <i className="fa-regular fa-comment"></i> Comentario de {profile.profileName}
                </span>
                {selectedCommentBook.publicationDescription ? (
                  <p className="profile-note-quote">"{selectedCommentBook.publicationDescription}"</p>
                ) : (
                  <p className="profile-note-empty">
                    {profile.profileName} no dejó un comentario adicional para esta publicación.
                  </p>
                )}
              </div>

              {selectedCommentBook.description && (
                <div className="profile-note-section">
                  <span className="profile-note-section-label">Sinopsis / Descripción</span>
                  <p className="profile-note-desc">{selectedCommentBook.description}</p>
                </div>
              )}

              <div className="profile-note-modal-actions">
                <button
                  type="button"
                  className="flechazos-like-cta"
                  onClick={() => {
                    const target = selectedCommentBook;
                    setSelectedCommentBook(null);
                    handleLikeBook(target);
                  }}
                  disabled={likedBookIds.has(selectedCommentBook.id)}
                >
                  <i className="fa-solid fa-heart"></i>
                  <span>
                    {likedBookIds.has(selectedCommentBook.id)
                      ? 'Guardado en tus intereses'
                      : 'Me interesa para intercambiar'}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
