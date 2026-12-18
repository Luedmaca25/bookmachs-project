import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../authentication/store/authStore';
import { GlobalPremiumModal } from '../subscriptions/components/GlobalPremiumModal';
import { apiClient } from '../../lib/apiClient';
import { getFileUrl } from '../../lib/formatters';
import { MatchModal } from '../transactions/components/MatchModal';
import { BuyAddonModal } from '../subscriptions/components/BuyAddonModal';
import { ConfirmModal } from '../../components/common/ConfirmModal';

interface MyBookItem {
  id: string;
  title: string;
  author: string;
  condition: string;
  category?: string;
  description: string;
  publicationDescription?: string;
  imageUrl: string;
  isAvailable?: boolean;
  exchangeStatus?: string;
  isDoubleExchangeCommitment?: boolean;
  doubleExchangeCommitmentUntil?: string;
}

interface ProfileStats {
  booksCount: number;
  completedExchangesCount: number;
  followersCount: number;
}

interface MatchTransaction {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookImageUrl: string;
  bookCondition: string;
  bookDescription?: string;
  bookPublicationDescription?: string;
  ownerUserId?: string | null;
  ownerName?: string;
  ownerProfileName?: string | null;
  ownerUsername?: string | null;
  isInternalStock?: boolean;
  feeAmount: number;
  paymentStatus: string;
  logisticsStatus: string;
  isCrossBorder: boolean;
  isAvailable?: boolean;
}

interface MatchPassItem {
  bookId: string;
  title: string;
  author: string;
  imageUrl?: string;
  condition: string;
  category?: string;
  isInternalStock: boolean;
  sourceType: string;
  likerUserName?: string;
  targetOfferedBookTitle?: string;
  createdAt: string;
}

interface MatchPassData {
  hasAccess: boolean;
  isBlurred: boolean;
  totalCount: number;
  userLikesCount: number;
  stockBooksCount: number;
  matchPassExpiresAt?: string;
  items: MatchPassItem[];
}

export const InventoryPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthStore();
  const isPremium = Boolean(user?.isPremium);
  const [activeTab, setActiveTab] = useState<'interested' | 'offered' | 'reservations' | 'matchpass'>('offered');
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);

  // Estadísticas del perfil social ("Mi feed")
  const [profileStats, setProfileStats] = useState<ProfileStats>({
    booksCount: 0,
    completedExchangesCount: 0,
    followersCount: 0,
  });

  // Modal de comentario / nota de publicación (💬)
  const [commentModalBook, setCommentModalBook] = useState<{
    title: string;
    author: string;
    condition: string;
    imageUrl?: string;
    description?: string;
    publicationDescription?: string;
    ownerLabel: string;
    ownerLink?: string;
    isOwnBook: boolean;
    bookRef?: MyBookItem;
  } | null>(null);

  // Modal de edición rápida de libro (✏️)
  const [editingBook, setEditingBook] = useState<MyBookItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editCondition, setEditCondition] = useState('Excelente');
  const [editCategory, setEditCategory] = useState('Arte, Cultura y Estilo de Vida');
  const [editDescription, setEditDescription] = useState('');
  const [editPubDescription, setEditPubDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Datos de Match Pass
  const [matchPassData, setMatchPassData] = useState<MatchPassData | null>(null);
  const [loadingMatchPass, setLoadingMatchPass] = useState(false);
  const [showBuyPassModal, setShowBuyPassModal] = useState(false);

  // Datos de libros que le interesan (Matches / Likes)
  const [likedMatches, setLikedMatches] = useState<MatchTransaction[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);

  // Datos de libros propios para intercambiar
  const [offeredBooks, setOfferedBooks] = useState<MyBookItem[]>([]);
  const [loadingOffered, setLoadingOffered] = useState(false);

  // Datos de reservas activas (Premium)
  const [myReservations, setMyReservations] = useState<any[]>([]);
  const [loadingReservations, setLoadingReservations] = useState(false);
  const [actionLoadingBookId, setActionLoadingBookId] = useState<string | null>(null);

  const formRef = useRef<HTMLDivElement>(null);

  const scrollToForm = () => {
    if (formRef.current) {
      const yOffset = -80; // Compensar header fijo de 68px + margen
      const y = formRef.current.getBoundingClientRect().top + window.pageYOffset + yOffset;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  };

  // Modal de propuesta (Pantalla 5)
  const [selectedProposal, setSelectedProposal] = useState<MatchTransaction | null>(null);
  const [matchModalOpen, setMatchModalOpen] = useState(false);

  // Formulario para agregar libro a ofrecer (SIN PRECIO POR USUARIO)
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [description, setDescription] = useState('');
  const [publicationDescription, setPublicationDescription] = useState('');
  const [condition, setCondition] = useState('Excelente');
  const [category, setCategory] = useState('Arte, Cultura y Estilo de Vida');
  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);


  const fetchProfileStats = async () => {
    try {
      const stats = await apiClient.get<ProfileStats>('/users/profile/me');
      if (stats) {
        setProfileStats(stats);
      }
    } catch (err) {
      console.error('Error al cargar estadísticas del perfil:', err);
    }
  };

  useEffect(() => {
    fetchProfileStats();
    fetchLikedMatches();
    fetchOfferedBooks();
    fetchMatchPass();
    if (isPremium) {
      fetchMyReservations();
    }
  }, [isPremium]);

  useEffect(() => {
    const handleScrollEvent = () => {
      setActiveTab('offered');
      setShowAddForm(true);
      setTimeout(scrollToForm, 120);
    };

    window.addEventListener('scroll-to-add-book', handleScrollEvent);
    return () => window.removeEventListener('scroll-to-add-book', handleScrollEvent);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    const addParam = params.get('add');
    if (tabParam === 'offered' || addParam === 'true') {
      setActiveTab('offered');
    } else if (tabParam === 'liked' || tabParam === 'interested') {
      setActiveTab('interested');
    } else if (tabParam === 'reservations') {
      if (isPremium) {
        setActiveTab('reservations');
      } else {
        setPremiumModalOpen(true);
      }
    } else if (tabParam === 'matchpass') {
      setActiveTab('matchpass');
    }
    if (addParam === 'true') {
      setShowAddForm(true);
      setTimeout(scrollToForm, 200);
    }
  }, [location.search, isPremium]);

  const fetchMatchPass = async () => {
    setLoadingMatchPass(true);
    try {
      const data = await apiClient.get<MatchPassData>('/books/match-pass');
      setMatchPassData(data);
    } catch (err) {
      console.error('Error al cargar Match Pass:', err);
    } finally {
      setLoadingMatchPass(false);
    }
  };

  const fetchMyReservations = async () => {
    if (!isPremium) return;
    setLoadingReservations(true);
    try {
      const data = await apiClient.get<any[]>('/books/my-reservations');
      setMyReservations(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error al cargar reservas:', err);
    } finally {
      setLoadingReservations(false);
    }
  };

  const handleCancelReservation = async (bookId: string) => {
    try {
      await apiClient.post(`/books/${bookId}/cancel-reservation`);
      await fetchMyReservations();
      setFormSuccess('Reserva liberada con éxito.');
    } catch (err: any) {
      setFormError(err.message || 'No se pudo liberar la reserva.');
    }
  };

  const handleInitiateExchange = async (book: any) => {
    try {
      setActionLoadingBookId(book.id);
      interface SwipeResponse {
        success: boolean;
        isMatch: boolean;
        matchTransactionId?: string;
      }
      const response = await apiClient.post<SwipeResponse>(`/books/${book.id}/swipe`, { action: 'like' });

      if (response && response.isMatch && response.matchTransactionId) {
        setSelectedProposal({
          id: response.matchTransactionId,
          bookId: book.id,
          bookTitle: book.title,
          bookAuthor: book.author,
          bookImageUrl: book.imageUrl,
          bookCondition: book.condition || 'Bueno',
          feeAmount: book.baseValue || 0,
          paymentStatus: 'Pending',
          logisticsStatus: 'Pending',
          isCrossBorder: false
        });
        setMatchModalOpen(true);
      } else {
        await fetchLikedMatches();
        setActiveTab('interested');
        setFormSuccess(`¡"${book.title}" ha sido añadido a tu lista de libros de interés! Selecciona con qué libro intercambiarlo.`);
      }
    } catch (err: any) {
      console.error('Error al iniciar intercambio:', err);
      setFormError(err.message || 'No se pudo iniciar el intercambio para este libro.');
    } finally {
      setActionLoadingBookId(null);
    }
  };

  const fetchLikedMatches = async () => {
    setLoadingMatches(true);
    try {
      const pendingLikesStr = localStorage.getItem('guest_pending_likes');
      if (pendingLikesStr) {
        try {
          const guestLikes: string[] = JSON.parse(pendingLikesStr);
          if (Array.isArray(guestLikes) && guestLikes.length > 0) {
            await apiClient.post('/books/sync-guest-likes', guestLikes);
            localStorage.removeItem('guest_pending_likes');
            localStorage.removeItem('guest_swipes_count');
          }
        } catch (e) {
          console.error('Error al sincronizar me gusta de invitado:', e);
        }
      }

      const data = await apiClient.get<MatchTransaction[]>('/transactions/my-matches');
      setLikedMatches(data);
    } catch (err) {
      console.error('Error al cargar matches para la libreta:', err);
    } finally {
      setLoadingMatches(false);
    }
  };

  const fetchOfferedBooks = async () => {
    setLoadingOffered(true);
    try {
      const inventory = await apiClient.get<MyBookItem[]>('/books/my-inventory');
      setOfferedBooks(inventory);
      setProfileStats((prev) => ({ ...prev, booksCount: inventory.length }));
    } catch (err) {
      console.error('Error al cargar inventario para la libreta:', err);
    } finally {
      setLoadingOffered(false);
    }
  };

  // Modal de confirmación para eliminar libros de me interesan o libros propios
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    isOpen: boolean;
    type: 'liked' | 'offered';
    id: string;
    title: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteLikedMatch = (matchId: string, bookTitle?: string) => {
    setDeleteConfirmModal({
      isOpen: true,
      type: 'liked',
      id: matchId,
      title: bookTitle || 'este libro',
    });
  };

  const handleDeleteOfferedBook = (bookId: string, bookTitle: string) => {
    setDeleteConfirmModal({
      isOpen: true,
      type: 'offered',
      id: bookId,
      title: bookTitle,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmModal) return;

    setIsDeleting(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      if (deleteConfirmModal.type === 'liked') {
        await apiClient.delete(`/transactions/my-matches/${deleteConfirmModal.id}`);
        setLikedMatches((prev) => prev.filter((item) => item.id !== deleteConfirmModal.id));
        setFormSuccess('El libro fue eliminado de tus intereses exitosamente.');
      } else {
        const res = await apiClient.delete<any>(`/books/${deleteConfirmModal.id}`);
        setOfferedBooks((prev) => prev.filter((item) => item.id !== deleteConfirmModal.id));
        setProfileStats((prev) => ({ ...prev, booksCount: Math.max(0, prev.booksCount - 1) }));
        setEditingBook(null);
        setFormSuccess(res?.message || 'El libro fue eliminado de tu libreta exitosamente.');
      }
      setDeleteConfirmModal(null);
      setTimeout(() => setFormSuccess(null), 4000);
    } catch (err: any) {
      setFormError(
        err.message ||
          (deleteConfirmModal.type === 'liked'
            ? 'No se pudo eliminar el libro de tus intereses.'
            : 'No se pudo eliminar el libro de tu libreta.')
      );
      setTimeout(() => setFormError(null), 5000);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setCoverImage(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setSubmitting(true);

    try {
      if (!title.trim() || !author.trim() || !description.trim() || !coverImage) {
        throw new Error('Por favor completa el título, autor, descripción y foto de portada del libro.');
      }

      if (publicationDescription.trim().length > 2200) {
        throw new Error('La descripción de la publicación no puede superar los 2.200 caracteres.');
      }

      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('author', author.trim());
      formData.append('description', description.trim());
      if (publicationDescription.trim()) {
        formData.append('publicationDescription', publicationDescription.trim());
      }
      formData.append('condition', condition);
      formData.append('category', category);
      formData.append('coverImage', coverImage);

      await apiClient.post<MyBookItem>('/books/upload', formData);

      setFormSuccess('¡Libro agregado a tu libreta con éxito! Ahora está disponible para recibir intercambios y ofrecerlo para intercambiar con Intercambialibros u otros usuarios.');
      setTitle('');
      setAuthor('');
      setDescription('');
      setPublicationDescription('');
      setCondition('Excelente');
      setCategory('Arte, Cultura y Estilo de Vida');
      setCoverImage(null);
      setImagePreview(null);
      setShowAddForm(false);

      fetchOfferedBooks();
    } catch (err: any) {
      setFormError(err.message || 'Error al agregar el libro.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditBookModal = (book: MyBookItem) => {
    setEditingBook(book);
    setEditTitle(book.title || '');
    setEditAuthor(book.author || '');
    setEditCondition(book.condition || 'Bueno');
    setEditCategory(book.category || 'Arte, Cultura y Estilo de Vida');
    setEditDescription(book.description || '');
    setEditPubDescription(book.publicationDescription || '');
  };

  const handleSaveBookEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBook) return;
    setFormError(null);
    setFormSuccess(null);

    if (!editTitle.trim() || !editAuthor.trim()) {
      setFormError('El título y el autor son obligatorios.');
      return;
    }

    if (editPubDescription.trim().length > 2200) {
      setFormError('La descripción de la publicación no puede superar los 2.200 caracteres.');
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await apiClient.put<MyBookItem>(`/books/${editingBook.id}`, {
        title: editTitle.trim(),
        author: editAuthor.trim(),
        condition: editCondition,
        category: editCategory,
        description: editDescription.trim(),
        publicationDescription: editPubDescription.trim() || null,
      });

      setOfferedBooks((prev) =>
        prev.map((b) =>
          b.id === editingBook.id
            ? {
                ...b,
                title: updated.title ?? editTitle.trim(),
                author: updated.author ?? editAuthor.trim(),
                condition: updated.condition ?? editCondition,
                category: updated.category ?? editCategory,
                description: updated.description ?? editDescription.trim(),
                publicationDescription: updated.publicationDescription ?? (editPubDescription.trim() || undefined),
              }
            : b
        )
      );
      setEditingBook(null);
      setFormSuccess('Libro actualizado correctamente.');
      setTimeout(() => setFormSuccess(null), 4000);
    } catch (err: any) {
      setFormError(err.message || 'No se pudo actualizar el libro.');
      setTimeout(() => setFormError(null), 5000);
    } finally {
      setSavingEdit(false);
    }
  };

  const profileDisplayName = user?.profileName || user?.name || 'Mi Perfil';
  const profileInitial = profileDisplayName.trim().charAt(0).toUpperCase() || 'U';
  const profileHandle = user?.username ? `@${user.username.replace(/^@/, '')}` : null;

  return (
    <div className="inventory-container">
      {/* CABECERA SOCIAL: MI FEED (Referencia: evidencias/17-12-2026/vista-perfil.jpeg) */}
      <section className="profile-feed-header">
        <div className="profile-feed-identity">
          <div className="profile-avatar-circle">
            {user?.profileImageUrl ? (
              <img src={getFileUrl(user.profileImageUrl)} alt={profileDisplayName} />
            ) : (
              <span>{profileInitial}</span>
            )}
          </div>

          <div className="profile-identity-info">
            <h1 className="profile-display-name">{profileDisplayName}</h1>
            {profileHandle && <span className="profile-handle">{profileHandle}</span>}
            {user?.bio && <p className="profile-bio">{user.bio}</p>}
            <div className="profile-stats-row">
              <span><strong>{profileStats.booksCount}</strong> libros</span>
              <span className="profile-stats-dot">·</span>
              <span><strong>{profileStats.completedExchangesCount}</strong> intercambios</span>
              <span className="profile-stats-dot">·</span>
              <span><strong>{profileStats.followersCount}</strong> seguidores</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className="profile-edit-pill-btn"
          onClick={() => navigate('/auth')}
        >
          <i className="fa-solid fa-pen"></i>
          <span>Editar perfil</span>
        </button>
      </section>

      {/* BARRA DE 4 PESTAÑAS SUBRAYADAS (conserva Reservas y Match Pass) */}
      <div className="profile-tabs-bar" role="tablist" aria-label="Secciones de tu perfil y libreta">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'offered'}
          onClick={() => setActiveTab('offered')}
          className={`profile-tab-item ${activeTab === 'offered' ? 'active' : ''}`}
        >
          <span>Mis libros</span>
          <span className="profile-tab-count">{offeredBooks.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'interested'}
          onClick={() => setActiveTab('interested')}
          className={`profile-tab-item ${activeTab === 'interested' ? 'active' : ''}`}
        >
          <span>Guardados</span>
          <span className="profile-tab-count">{likedMatches.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reservations'}
          onClick={() => {
            if (!isPremium) {
              setPremiumModalOpen(true);
            } else {
              setActiveTab('reservations');
              fetchMyReservations();
            }
          }}
          className={`profile-tab-item ${activeTab === 'reservations' ? 'active' : ''}`}
          title={!isPremium ? 'Función Premium: Reservas por 4 horas' : 'Ver mis reservas'}
        >
          <span>Reservas</span>
          {!isPremium ? (
            <i className="fa-solid fa-crown profile-tab-crown" aria-hidden="true"></i>
          ) : (
            <span className="profile-tab-count">{myReservations.length}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'matchpass'}
          onClick={() => {
            setActiveTab('matchpass');
            fetchMatchPass();
          }}
          className={`profile-tab-item ${activeTab === 'matchpass' ? 'active' : ''}`}
          title="Match Pass: Descubre quién quiere intercambiar contigo"
        >
          <span>Match Pass</span>
          {!isPremium && <i className="fa-solid fa-crown profile-tab-crown" aria-hidden="true"></i>}
          {matchPassData && <span className="profile-tab-count">{matchPassData.totalCount}</span>}
        </button>
      </div>

      {formSuccess && <div className="inventory-toast success">{formSuccess}</div>}
      {formError && <div className="inventory-toast error">{formError}</div>}

      {/* CONTENIDO DE PESTAÑA: ME INTERESAN */}
      {activeTab === 'interested' && (
        <div className="tab-interested-content">
          {offeredBooks.length === 0 && (
            <div className="no-offered-alert">
              <div>
                <strong className="no-offered-title">
                  <i className="fa-solid fa-triangle-exclamation"></i> No tienes libros cargados en 'Tengo para intercambiar'
                </strong>
                <span className="no-offered-text">
                  Para concretar un intercambio y aceptar propuestas de match, primero debes registrar al menos un libro en tu libreta para ofrecer a cambio.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('offered');
                  setShowAddForm(true);
                  setTimeout(scrollToForm, 100);
                }}
                className="no-offered-btn"
              >
                ＋ Cargar mi libro ahora
              </button>
            </div>
          )}
          {loadingMatches ? (
            <div className="inventory-loading">Cargando tus libros de interés...</div>
          ) : likedMatches.length === 0 ? (
            <div className="inventory-empty-state">
              <span className="empty-state-icon"><i className="fa-solid fa-heart-crack"></i></span>
              <h3>No tienes libros guardados aún</h3>
              <p>Ve a la pantalla de Descubrir (Swipe) y dale me gusta a los libros que te llamen la atención.</p>
              <button className="add-book-trigger-btn font-heading" onClick={() => navigate('/')}>
                Ir a descubrir libros
              </button>
            </div>
          ) : (
            <div className="matches-libreta-list">
              {likedMatches.map((item) => (
                <div
                  key={item.id}
                  className="libreta-match-card"
                >
                  <div className="match-card-content">
                    <div className="match-card-thumb">
                      {item.bookImageUrl ? (
                        <img src={getFileUrl(item.bookImageUrl)} alt={item.bookTitle} />
                      ) : (
                        <div className="match-card-thumb-placeholder"><i className="fa-solid fa-book"></i></div>
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="match-card-title">{item.bookTitle}</h3>
                        {item.isAvailable === false && (
                          <span className="condition-badge condition-desgastado inventory-unavailable-badge">
                            <i className="fa-solid fa-triangle-exclamation"></i> No disponible
                          </span>
                        )}
                      </div>
                      <span className="match-card-author">{item.bookAuthor}</span>
                      {!item.isInternalStock && (item.ownerProfileName || item.ownerUsername) && (
                        <button
                          type="button"
                          className="match-card-owner-link"
                          onClick={() => navigate(`/perfil/${encodeURIComponent(item.ownerUsername || item.ownerUserId || '')}`)}
                        >
                          <i className="fa-solid fa-user"></i>
                          <span>{item.ownerProfileName || item.ownerName}</span>
                          {item.ownerUsername && <span className="match-card-owner-handle">@{item.ownerUsername}</span>}
                        </button>
                      )}

                      <div className="match-card-meta">
                        <span className="match-card-match-count">
                          <i className="fa-solid fa-arrows-rotate"></i> Match con {offeredBooks.length === 1 ? '1 tuyo' : `${offeredBooks.length} tuyos`}
                        </span>
                        {offeredBooks.length > 0 && (
                          <>
                            <span>•</span>
                            <span className="match-card-fee">
                              Costo de intercambio: ${Math.round(item.feeAmount).toLocaleString('es-CL')} CLP
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="match-card-actions-row">
                    <button
                      type="button"
                      disabled={offeredBooks.length === 0 || item.isAvailable === false}
                      onClick={() => {
                        if (offeredBooks.length === 0 || item.isAvailable === false) return;
                        setSelectedProposal(item);
                        setMatchModalOpen(true);
                      }}
                      className={`match-card-proposal-btn ${offeredBooks.length === 0 || item.isAvailable === false ? 'disabled' : ''}`}
                      title={item.isAvailable === false ? 'Este libro ya fue tomado o reservado por otro usuario.' : (offeredBooks.length === 0 ? 'Debes cargar al menos un libro en "Tengo para intercambiar" para ver propuestas' : 'Ver propuesta de intercambio')}
                    >
                      {item.isAvailable === false ? '⚠️ No disponible' : 'Ver propuesta'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCommentModalBook({
                          title: item.bookTitle,
                          author: item.bookAuthor,
                          condition: item.bookCondition,
                          imageUrl: item.bookImageUrl,
                          description: item.bookDescription,
                          publicationDescription: item.bookPublicationDescription,
                          ownerLabel: item.isInternalStock
                            ? 'IntercambiaLibros'
                            : item.ownerProfileName || item.ownerName || 'Usuario',
                          ownerLink:
                            !item.isInternalStock && (item.ownerUsername || item.ownerUserId)
                              ? `/perfil/${encodeURIComponent(item.ownerUsername || item.ownerUserId || '')}`
                              : undefined,
                          isOwnBook: false,
                        })
                      }
                      className="match-card-comment-btn"
                      title="Ver comentario / nota del libro"
                      aria-label="Ver comentario del libro"
                    >
                      <i className="fa-regular fa-comment"></i>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLikedMatch(item.id, item.bookTitle)}
                      className="match-card-delete-btn"
                      title="Eliminar de guardados"
                    >
                      <i className="fa-solid fa-trash-can"></i>
                    </button>
                  </div>
                </div>
              ))}

              {/* <div className="matches-libreta-footer">
                <button 
                  className={`add-book-trigger-btn font-heading ${offeredBooks.length === 0 ? 'disabled' : ''}`}
                  disabled={offeredBooks.length === 0}
                  onClick={() => {
                    if (offeredBooks.length === 0) return;
                    if (likedMatches.length > 0) {
                      setSelectedProposal(likedMatches[0]);
                      setMatchModalOpen(true);
                    }
                  }}
                  title={offeredBooks.length === 0 ? 'Debes cargar al menos un libro en "Tengo para intercambiar" para ver propuestas' : 'Ver propuestas de intercambio'}
                >
                  ★ Ver propuestas de intercambio
                </button>
              </div> */}
            </div>
          )}
        </div>
      )}

      {/* CONTENIDO DE PESTAÑA: TENGO PARA INTERCAMBIAR */}
      {activeTab === 'offered' && (
        <div className="tab-offered-content">
          <div className="profile-add-book-bar">
            <button
              type="button"
              className={`profile-add-book-pill font-heading ${showAddForm ? 'is-cancel' : ''}`}
              onClick={() => {
                const nextState = !showAddForm;
                setShowAddForm(nextState);
                if (nextState) {
                  setTimeout(scrollToForm, 100);
                }
              }}
            >
              {showAddForm ? (
                <>
                  <i className="fa-solid fa-arrow-left"></i>
                  <span>Regresar</span>
                </>
              ) : (
                <>
                  <i className="fa-solid fa-plus"></i>
                  <span>¿Qué libro intercambias hoy?</span>
                </>
              )}
            </button>
          </div>

          {showAddForm ? (
            <div ref={formRef} id="detalles-libro-ofrecer" className="inventory-form-card">
              <h2><i className="fa-solid fa-book-open"></i> Detalles del Libro a Ofrecer</h2>
              <p className="inventory-form-desc">
                Intercambialibros es una red exclusiva de intercambio. Recuerda que no asignas ningún precio en dinero a tu libro.
              </p>

              <p className="inventory-form-desc">
                <strong>Sólo libros originales en buen estado (se excluyen revistas)</strong>
              </p>

              <form onSubmit={handleFormSubmit} className="inventory-form">
                <div className="form-two-columns">
                  <div className="form-column">
                    <div className="inventory-field">
                      <label>Título del Libro</label>
                      <input
                        type="text"
                        placeholder="Ej. El Alquimista"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        required
                      />
                    </div>

                    <div className="inventory-field">
                      <label>Autor</label>
                      <input
                        type="text"
                        placeholder="Ej. Paulo Coelho"
                        value={author}
                        onChange={(e) => setAuthor(e.target.value)}
                        required
                      />
                    </div>

                    <div className="inventory-field">
                      <label>Estado Físico del Libro</label>
                      <select value={condition} onChange={(e) => setCondition(e.target.value)} required>
                        <option value="Excelente">Excelente (Como nuevo, sin doblar)</option>
                        <option value="Bueno">Bueno (Leído, buen estado general)</option>
                        <option value="Aceptable">Aceptable (Con señales de uso)</option>
                        <option value="Desgastado">Desgastado (Portadas o bordes gastados)</option>
                      </select>
                    </div>

                    <div className="inventory-field">
                      <label>Categoría del Libro</label>
                      <select value={category} onChange={(e) => setCategory(e.target.value)} required>
                        <option value="Arte, Cultura y Estilo de Vida">Arte, Cultura y Estilo de Vida</option>
                        <option value="Ciencia, Tecnología y Medicina">Ciencia, Tecnología y Medicina</option>
                        <option value="Desarrollo Personal y Bienestar">Desarrollo Personal y Bienestar</option>
                        <option value="Educación, Aprendizaje y Consulta">Educación, Aprendizaje y Consulta</option>
                        <option value="Ficción, Novelas y Relatos">Ficción, Novelas y Relatos</option>
                        <option value="Historia, Humanidades y Sociedad">Historia, Humanidades y Sociedad</option>
                        <option value="Idiomas y Colecciones">Idiomas y Colecciones</option>
                        <option value="Infantil, Juvenil y Cómics">Infantil, Juvenil y Cómics</option>
                        <option value="Negocios, Economía y Derecho">Negocios, Economía y Derecho</option>
                        <option value="Oportunidades y Novedades">Oportunidades y Novedades</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-column">
                    <div className="inventory-field">
                      <label>Sinopsis / Descripción</label>
                      <textarea
                        placeholder="Escribe una breve reseña o notas sobre el estado de tu ejemplar..."
                        rows={4}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        required
                      />
                    </div>

                    <div className="inventory-field">
                      <div className="inventory-field-header">
                        <label>Descripción de la publicación (opcional)</label>
                        <span className="inventory-char-counter">
                          {publicationDescription.length}/2200
                        </span>
                      </div>
                      <textarea
                        placeholder="Ej: Dejo a disposición para intercambiar un libro que me ayudó a reflexionar sobre la separación"
                        rows={3}
                        maxLength={2200}
                        value={publicationDescription}
                        onChange={(e) => setPublicationDescription(e.target.value)}
                      />
                    </div>

                    <div className="inventory-field">
                      <label>Fotografía de la Portada</label>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageChange}
                        required
                        className="inventory-file-input"
                      />
                      {imagePreview && (
                        <div className="image-preview-wrapper">
                          <img src={imagePreview} alt="Preview" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="form-actions form-actions-mt">
                  <button type="submit" className="save-book-btn" disabled={submitting}>
                    {submitting ? 'Guardando en libreta...' : 'Cargar en mi libreta'}
                  </button>
                </div>
              </form>
            </div>
          ) : null}

          {loadingOffered ? (
            <div className="inventory-loading">Cargando tus libros cargados...</div>
          ) : offeredBooks.length === 0 ? (
            <div className="inventory-empty-state">
              <div className="empty-state-icon"><i className="fa-solid fa-book-bookmark"></i></div>
              <h3>No tienes libros cargados para intercambiar</h3>
              <p>Agrega los libros que tengas en tu casa para que nuestro sistema pueda emparejarte y proponerte intercambios.</p>
              <button className="add-book-trigger-btn font-heading" onClick={() => setShowAddForm(true)}>
                Agregar mi primer libro
              </button>
            </div>
          ) : (
            <div className="profile-books-grid">
              {offeredBooks.map((book) => {
                const isDoubleCommitmentActive = !!book.isDoubleExchangeCommitment && !!book.doubleExchangeCommitmentUntil && new Date(book.doubleExchangeCommitmentUntil) > new Date();
                const formattedUnlockDate = book.doubleExchangeCommitmentUntil ? new Date(book.doubleExchangeCommitmentUntil).toLocaleDateString('es-CL') : '';

                let statusChip: string | null = null;
                let statusChipClass = '';
                if (book.exchangeStatus === 'Exchanged') {
                  statusChip = 'Intercambiado';
                  statusChipClass = 'is-exchanged';
                } else if (book.exchangeStatus === 'InExchange') {
                  statusChip = 'En intercambio';
                  statusChipClass = 'is-inexchange';
                } else if (book.exchangeStatus === 'Reserved') {
                  statusChip = 'Reservado';
                  statusChipClass = 'is-reserved';
                } else if (isDoubleCommitmentActive || book.exchangeStatus === 'DoubleExchangeCommitment') {
                  statusChip = 'Compromiso 6m';
                  statusChipClass = 'is-locked';
                }

                const openMyComment = () =>
                  setCommentModalBook({
                    title: book.title,
                    author: book.author,
                    condition: book.condition,
                    imageUrl: book.imageUrl,
                    description: book.description,
                    publicationDescription: book.publicationDescription,
                    ownerLabel: profileDisplayName,
                    isOwnBook: true,
                    bookRef: book,
                  });

                return (
                  <article key={book.id} className="profile-book-tile">
                    <div className="profile-book-cover-wrap" onClick={openMyComment}>
                      {book.imageUrl ? (
                        <img src={getFileUrl(book.imageUrl)} alt={book.title} className="profile-book-cover-img" />
                      ) : (
                        <div className="profile-book-cover-fallback">
                          <i className="fa-solid fa-book"></i>
                        </div>
                      )}

                      {statusChip && (
                        <span className={`profile-book-status-chip ${statusChipClass}`} title={isDoubleCommitmentActive ? `Bloqueado hasta ${formattedUnlockDate}` : statusChip}>
                          {isDoubleCommitmentActive && <i className="fa-solid fa-lock"></i>} {statusChip}
                        </span>
                      )}

                      <button
                        type="button"
                        className="profile-book-action-circle"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditBookModal(book);
                        }}
                        title="Editar o eliminar libro"
                        aria-label={`Editar ${book.title}`}
                      >
                        <i className="fa-solid fa-pen"></i>
                      </button>
                    </div>

                    <div className="profile-book-meta">
                      <button type="button" className="profile-book-title-row" onClick={openMyComment}>
                        <span className="profile-book-title">{book.title}</span>
                        <i className="fa-solid fa-chevron-down profile-book-chevron" aria-hidden="true"></i>
                      </button>

                      <div className="profile-book-bottom-row">
                        <span className="profile-book-condition-pill">{book.condition || 'Bueno'}</span>
                        <button
                          type="button"
                          className={`profile-book-comment-btn ${book.publicationDescription ? 'has-note' : ''}`}
                          onClick={openMyComment}
                          title={book.publicationDescription ? 'Ver mi comentario de publicación' : 'Ver detalle / agregar comentario'}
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
      )}

      {/* CONTENIDO DE PESTAÑA: RESERVAS (PREMIUM) */}
      {activeTab === 'reservations' && (
        <div className="tab-reservations-content">
          {loadingReservations ? (
            <div className="inventory-loading">Cargando tus reservas activas...</div>
          ) : myReservations.length === 0 ? (
            <div className="empty-reservations-state">
              <div className="empty-reservations-icon">
                <i className="fa-solid fa-clock"></i>
              </div>
              <h4>No tienes ninguna reserva activa</h4>
              <p>
                Como usuario Premium puedes reservar hasta 2 libros simultáneos durante 4 horas para congelar el stock a tu favor mientras decides y concretas tu intercambio.
              </p>
              <button
                type="button"
                className="add-book-trigger-btn font-heading"
                onClick={() => navigate('/catalogo')}
              >
                <i className="fa-solid fa-book-open"></i> Explorar Catálogo
              </button>
            </div>
          ) : (
            <div className="reservations-list">
              {myReservations.map((item) => (
                <div key={item.id} className="reservation-item-card">
                  <div className="reservation-item-cover">
                    {item.imageUrl ? (
                      <img src={getFileUrl(item.imageUrl)} alt={item.title} />
                    ) : (
                      <div className="reservation-item-fallback">
                        <i className="fa-solid fa-book"></i>
                      </div>
                    )}
                  </div>

                  <div className="reservation-item-details">
                    <h4 className="reservation-item-title font-heading">{item.title}</h4>
                    <span className="reservation-item-author">por {item.author}</span>
                    <div className="reservation-pills-row">
                      <span className="reservation-timer-pill">
                        <i className="fa-solid fa-clock"></i> Reserva Activa (4 hrs)
                      </span>
                      {item.condition && (
                        <span className="reservation-condition-pill">
                          {item.condition}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="reservation-item-actions">
                    <button
                      type="button"
                      className="reservation-exchange-btn font-heading"
                      onClick={() => handleInitiateExchange(item)}
                      disabled={actionLoadingBookId === item.id}
                      title="Iniciar propuesta de intercambio para este libro"
                    >
                      {actionLoadingBookId === item.id ? (
                        <><i className="fa-solid fa-circle-notch fa-spin"></i> Conectando...</>
                      ) : (
                        <><i className="fa-solid fa-arrows-rotate"></i> Iniciar Intercambio</>
                      )}
                    </button>

                    <button
                      type="button"
                      className="reservation-cancel-btn"
                      onClick={() => handleCancelReservation(item.id)}
                      title="Liberar reserva"
                    >
                      <i className="fa-solid fa-trash-can"></i> Liberar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CONTENIDO DE PESTAÑA: MATCH PASS (QUIÉNES QUIEREN INTERCAMBIAR CONTIGO) */}
      {activeTab === 'matchpass' && (
        <div className="tab-matchpass-content">
          {loadingMatchPass ? (
            <div className="inventory-loading matchpass-loading-state">
              <i className="fa-solid fa-spinner fa-spin matchpass-loading-icon"></i>
              <p>Cargando tu Match Pass...</p>
            </div>
          ) : !matchPassData || matchPassData.items.length === 0 ? (
            <div className="empty-reservations-state matchpass-empty-state">
              <i className="fa-solid fa-heart-crack matchpass-empty-icon"></i>
              <h3>Aún no tienes actividad en Match Pass</h3>
              <p className="matchpass-empty-desc">
                Cuando otros usuarios den like a tus libros o se agreguen novedades de Ecolectura según tus preferencias, aparecerán aquí.
              </p>
            </div>
          ) : (
            <div>
              {/* HERO BANNER CUANDO ESTÁ BLOQUEADO (FREE / BORROSO) */}
              {matchPassData.isBlurred ? (
                <div className="matchpass-locked-banner">
                  <div className="matchpass-locked-pill">
                    <i className="fa-solid fa-lock"></i> Contenido Exclusivo Desbloqueable
                  </div>
                  <h2 className="matchpass-locked-title">
                    ¡{matchPassData.totalCount} usuarios y libros esperan por ti!
                  </h2>
                  <p className="matchpass-locked-desc">
                    Descubre con exactitud quiénes dieron like a tus libros y accede a la selección de stock directo de Bookmachs para intercambiar al instante.
                  </p>
                  <div className="matchpass-locked-actions">
                    <button
                      type="button"
                      onClick={() => setPremiumModalOpen(true)}
                      className="matchpass-btn-premium"
                    >
                      <i className="fa-solid fa-crown"></i>
                      <span>Pasar a Premium (Match Pass Incluido)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBuyPassModal(true)}
                      className="matchpass-btn-pass"
                    >
                      <i className="fa-solid fa-heart-circle-bolt"></i>
                      <span>Activar Match Pass 1 Semana ($2.990)</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* BANNER CUANDO TIENE ACCESO ACTIVO */
                <div className="matchpass-unlocked-banner">
                  <div className="matchpass-unlocked-info">
                    <div className="matchpass-unlocked-icon">
                      <i className="fa-solid fa-check"></i>
                    </div>
                    <div>
                      <h4 className="matchpass-unlocked-title">
                        Match Pass Desbloqueado
                      </h4>
                      <p className="matchpass-unlocked-subtitle">
                        {user?.isPremium ? 'Acceso total permanente con tu membresía Premium' : `Pase semanal activo ${matchPassData.matchPassExpiresAt ? `hasta el ${new Date(matchPassData.matchPassExpiresAt).toLocaleDateString('es-CL')}` : ''}`}
                      </p>
                    </div>
                  </div>
                  <span className="matchpass-unlocked-count">
                    {matchPassData.totalCount} libros disponibles
                  </span>
                </div>
              )}

              {/* GRILLA DE ITEMS DE MATCH PASS */}
              <div className={`matchpass-grid ${matchPassData.isBlurred ? 'matchpass-grid-blurred' : ''}`}>
                {matchPassData.items.map((item, idx) => (
                  <div
                    key={`${item.bookId}-${idx}`}
                    className={`matchpass-card ${matchPassData.isBlurred ? 'is-blurred' : ''}`}
                    onClick={() => {
                      if (matchPassData.isBlurred) {
                        setShowBuyPassModal(true);
                      } else if (item.bookId && item.bookId !== '00000000-0000-0000-0000-000000000000') {
                        navigate(`/catalogo?search=${encodeURIComponent(item.title)}`);
                      }
                    }}
                  >
                    {/* Badge superior de origen */}
                    <div className={`matchpass-card-origin ${item.sourceType === 'UserLike' ? 'user-like' : 'catalog-pick'}`}>
                      <i className={item.sourceType === 'UserLike' ? 'fa-solid fa-heart' : 'fa-solid fa-book'}></i>
                      <span>{item.sourceType === 'UserLike' ? `Le interesa: ${item.targetOfferedBookTitle}` : item.targetOfferedBookTitle}</span>
                    </div>

                    {/* Portada / Imagen con blur condicional */}
                    <div className="matchpass-card-cover">
                      {item.imageUrl ? (
                        <img
                          src={getFileUrl(item.imageUrl)}
                          alt={item.title}
                          className={`matchpass-card-img ${matchPassData.isBlurred ? 'is-blurred' : ''}`}
                        />
                      ) : (
                        <div className="matchpass-card-placeholder">
                          <i className="fa-solid fa-book-open"></i>
                        </div>
                      )}

                      {/* Candado overlay si está en modo blurred */}
                      {matchPassData.isBlurred && (
                        <div className="matchpass-card-lock-overlay">
                          <div className="matchpass-card-lock-icon">
                            <i className="fa-solid fa-lock"></i>
                          </div>
                          <span className="matchpass-card-lock-text">
                            Activar con Match Pass
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Info del libro / propuesta */}
                    <div className="matchpass-card-body">
                      <div className="matchpass-card-tags">
                        <span className="matchpass-tag-condition">
                          {item.condition}
                        </span>
                        {item.category && (
                          <span className="matchpass-tag-category">
                            {item.category}
                          </span>
                        )}
                      </div>

                      <h4 className={`matchpass-card-title ${matchPassData.isBlurred ? 'is-blurred' : ''}`}>
                        {matchPassData.isBlurred ? 'Título Oculto Por Privacidad' : item.title}
                      </h4>

                      <p className={`matchpass-card-author ${matchPassData.isBlurred ? 'is-blurred' : ''}`}>
                        {matchPassData.isBlurred ? 'Autor Desconocido' : item.author}
                      </p>

                      <div className="matchpass-card-footer">
                        {matchPassData.isBlurred ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowBuyPassModal(true);
                            }}
                            className="matchpass-card-btn-unlock"
                          >
                            <i className="fa-solid fa-lock-open"></i> Ver Detalles
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (item.bookId && item.bookId !== '00000000-0000-0000-0000-000000000000') {
                                navigate(`/catalogo?search=${encodeURIComponent(item.title)}`);
                              } else {
                                setActiveTab('offered');
                              }
                            }}
                            className="matchpass-card-btn-exchange"
                          >
                            <i className="fa-solid fa-handshake"></i> Intercambiar Ahora
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal de Propuesta de Intercambio (Pantalla 5) */}
      <MatchModal
        isOpen={matchModalOpen}
        onClose={() => setMatchModalOpen(false)}
        book={selectedProposal ? {
          id: selectedProposal.bookId,
          title: selectedProposal.bookTitle,
          author: selectedProposal.bookAuthor,
          condition: selectedProposal.bookCondition,
          description: 'Libro emparejado por compatibilidad.',
          imageUrl: selectedProposal.bookImageUrl
        } : null}
        matchTransactionId={selectedProposal ? selectedProposal.id : null}
        hasOfferedBooks={offeredBooks.length > 0}
        onProceedToCheckout={(txId) => {
          setMatchModalOpen(false);
          navigate(`/transacciones?checkout=${txId}`);
        }}
      />

      {/* Modal Global para Promoción de Funciones Premium */}
      <GlobalPremiumModal
        isOpen={premiumModalOpen}
        onClose={() => setPremiumModalOpen(false)}
        featureName="el Match Pass y la Reserva de Libros por 4 Horas"
        icon="fa-solid fa-heart-circle-bolt"
      />

      {/* Modal para compra de Match Pass 1 semana */}
      <BuyAddonModal
        isOpen={showBuyPassModal}
        onClose={() => {
          setShowBuyPassModal(false);
          fetchMatchPass();
        }}
        addonType="MatchPassWeek"
      />

      {/* Modal de Confirmación Personalizado */}
      <ConfirmModal
        isOpen={!!deleteConfirmModal?.isOpen}
        onClose={() => !isDeleting && setDeleteConfirmModal(null)}
        onConfirm={handleConfirmDelete}
        isLoading={isDeleting}
        title={deleteConfirmModal?.type === 'liked' ? 'Eliminar interés' : 'Eliminar de tu libreta'}
        message={
          deleteConfirmModal?.type === 'liked'
            ? `¿Estás seguro de que deseas eliminar "${deleteConfirmModal?.title}" de tus intereses? Ya no aparecerá en tu lista.`
            : `¿Estás seguro de que deseas eliminar "${deleteConfirmModal?.title}" de tu libreta?`
        }
        confirmText={deleteConfirmModal?.type === 'liked' ? 'Eliminar interés' : 'Eliminar libro'}
        cancelText="Volver"
        isDanger={true}
      />

      {/* Modal de Comentario / Nota de Publicación (💬) */}
      {commentModalBook &&
        createPortal(
          <div className="guest-limit-modal-overlay" onClick={() => setCommentModalBook(null)}>
            <div className="guest-limit-modal-card profile-note-modal" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="guest-limit-close-btn"
                onClick={() => setCommentModalBook(null)}
                aria-label="Cerrar detalle"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>

              <div className="profile-note-modal-header">
                {commentModalBook.imageUrl ? (
                  <img src={getFileUrl(commentModalBook.imageUrl)} alt={commentModalBook.title} className="profile-note-cover" />
                ) : (
                  <div className="profile-note-cover profile-note-cover-fallback">
                    <i className="fa-solid fa-book"></i>
                  </div>
                )}
                <div className="profile-note-header-info">
                  <h3>{commentModalBook.title}</h3>
                  <p className="profile-note-author">{commentModalBook.author}</p>
                  <span className="profile-book-condition-pill">{commentModalBook.condition}</span>
                </div>
              </div>

              <div className="profile-note-section">
                <span className="profile-note-section-label">
                  <i className="fa-regular fa-comment"></i>{' '}
                  {commentModalBook.isOwnBook
                    ? 'Mi comentario de publicación'
                    : `Comentario de ${commentModalBook.ownerLabel}`}
                </span>
                {commentModalBook.publicationDescription ? (
                  <p className="profile-note-quote">"{commentModalBook.publicationDescription}"</p>
                ) : (
                  <p className="profile-note-empty">
                    {commentModalBook.isOwnBook
                      ? 'Aún no agregaste un comentario personal para esta publicación.'
                      : 'Este libro no incluye un comentario adicional del lector.'}
                  </p>
                )}
              </div>

              {commentModalBook.description && (
                <div className="profile-note-section">
                  <span className="profile-note-section-label">Sinopsis / Descripción</span>
                  <p className="profile-note-desc">{commentModalBook.description}</p>
                </div>
              )}

              <div className="profile-note-modal-actions">
                {commentModalBook.isOwnBook && commentModalBook.bookRef && (
                  <button
                    type="button"
                    className="flechazos-like-cta"
                    onClick={() => {
                      const target = commentModalBook.bookRef!;
                      setCommentModalBook(null);
                      openEditBookModal(target);
                    }}
                  >
                    <i className="fa-solid fa-pen"></i>
                    <span>Editar libro o comentario</span>
                  </button>
                )}

                {!commentModalBook.isOwnBook && commentModalBook.ownerLink && (
                  <button
                    type="button"
                    className="flechazos-secondary-btn"
                    onClick={() => {
                      const link = commentModalBook.ownerLink!;
                      setCommentModalBook(null);
                      navigate(link);
                    }}
                  >
                    <i className="fa-solid fa-user"></i>
                    <span>Visitar perfil de {commentModalBook.ownerLabel}</span>
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal de Edición y Eliminación de Libro (✏️) */}
      {editingBook &&
        createPortal(
          <div className="guest-limit-modal-overlay" onClick={() => !savingEdit && setEditingBook(null)}>
            <div className="guest-limit-modal-card profile-edit-book-modal" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="guest-limit-close-btn"
                onClick={() => !savingEdit && setEditingBook(null)}
                aria-label="Cerrar edición"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>

              <h3 className="profile-edit-modal-title">
                <i className="fa-solid fa-pen-to-square"></i> Editar libro
              </h3>

              <form onSubmit={handleSaveBookEdit} className="profile-edit-book-form">
                <div className="form-group">
                  <label htmlFor="edit-book-title">Título</label>
                  <input
                    id="edit-book-title"
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="edit-book-author">Autor</label>
                  <input
                    id="edit-book-author"
                    type="text"
                    value={editAuthor}
                    onChange={(e) => setEditAuthor(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="edit-book-condition">Estado físico</label>
                  <select
                    id="edit-book-condition"
                    value={editCondition}
                    onChange={(e) => setEditCondition(e.target.value)}
                  >
                    <option value="Como nuevo">Como nuevo</option>
                    <option value="Excelente">Excelente</option>
                    <option value="Muy bueno">Muy bueno</option>
                    <option value="Bueno">Bueno</option>
                    <option value="Aceptable">Aceptable</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="edit-book-desc">Sinopsis / Descripción</label>
                  <textarea
                    id="edit-book-desc"
                    rows={3}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="edit-book-pub-desc">
                    Mi comentario de publicación ({editPubDescription.length}/2200)
                  </label>
                  <textarea
                    id="edit-book-pub-desc"
                    rows={3}
                    maxLength={2200}
                    placeholder="Ej: Dejo a disposición para intercambiar un libro que me ayudó a reflexionar..."
                    value={editPubDescription}
                    onChange={(e) => setEditPubDescription(e.target.value)}
                  />
                </div>

                <div className="profile-edit-modal-actions">
                  <button type="submit" className="flechazos-like-cta" disabled={savingEdit}>
                    {savingEdit ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i>
                        <span>Guardando...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-check"></i>
                        <span>Guardar cambios</span>
                      </>
                    )}
                  </button>

                  {!(
                    editingBook.isDoubleExchangeCommitment &&
                    editingBook.doubleExchangeCommitmentUntil &&
                    new Date(editingBook.doubleExchangeCommitmentUntil).getTime() > Date.now()
                  ) ? (
                    <button
                      type="button"
                      className="profile-delete-book-outline-btn"
                      onClick={() => handleDeleteOfferedBook(editingBook.id, editingBook.title)}
                      disabled={savingEdit}
                    >
                      <i className="fa-solid fa-trash-can"></i>
                      <span>Eliminar de mi libreta</span>
                    </button>
                  ) : (
                    <div className="inventory-double-commitment-badge">
                      <i className="fa-solid fa-lock"></i>
                      <span>
                        Bloqueado por compromiso doble hasta el{' '}
                        {new Date(editingBook.doubleExchangeCommitmentUntil!).toLocaleDateString('es-CL')}
                      </span>
                    </div>
                  )}
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
