import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../authentication/store/authStore';
import { OnboardingWizard } from '../authentication/components/OnboardingWizard';
import { MatchModal } from '../transactions/components/MatchModal';
import { BookCard } from './components/BookCard';
import { GuestLimitModal } from './components/GuestLimitModal';
import { GuestMatchPremiumModal } from './components/GuestMatchPremiumModal';
import { UndoSwipePremiumModal } from './components/UndoSwipePremiumModal';
import { SearchPremiumModal } from './components/SearchPremiumModal';
import { BookImageZoomModal } from './components/BookImageZoomModal';
import { apiClient } from '../../lib/apiClient';
import { getFileUrl } from '../../lib/formatters';



interface BookItem {
  id: string;
  title: string;
  author: string;
  condition: string;
  description: string;
  imageUrl: string;
  isInternalStock?: boolean;
  isFallbackCategory?: boolean;
}

export const SwipePage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, token } = useAuthStore();
  
  // Control de Onboarding
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);





  const needsOnboarding = isAuthenticated && (
    !user?.pais || 
    !user?.documentoIdentidad || 
    (!user?.preferences || user.preferences.length === 0)
  );

  const showWizard = needsOnboarding && !onboardingCompleted;

  // Si se está restaurando la sesión (tenemos token pero aún no se carga el perfil del usuario),
  // evitamos hacer consultas para no causar llamados duplicados de invitados.
  const isRestoringSession = !!token && !user;

  // Clave representativa de preferencias ordenadas para sincronizar el caché de recomendaciones
  const preferencesKey = (user?.preferences || []).slice().sort().join(',');

  // React Query para cargar libros según estado de autenticación (deduplica y maneja caché)
  const { data: queryBooks, isLoading: loading, isFetching, error: queryError } = useQuery<BookItem[]>({
    queryKey: ['books', isAuthenticated, preferencesKey],
    queryFn: async () => {
      if (isAuthenticated) {
        return apiClient.get<BookItem[]>('/books/recommendations?limit=50');
      } else {
        return apiClient.get<BookItem[]>('/books/guest-random?count=10&category=Ficci%C3%B3n%2C%20Novelas%20y%20Relatos');
      }
    },
    enabled: !isRestoringSession && !showWizard,
    staleTime: 0, // Garantizar datos frescos al cambiar entre pantallas
    refetchOnWindowFocus: false, // Evitar refetch intrusivo al cambiar de pestaña o ventana
  });

  const rawBooks = queryBooks || [];
  const error = queryError ? 'Ocurrió un error al cargar las recomendaciones de libros.' : null;
  const [booksList, setBooksList] = useState<BookItem[]>([]);
  const [currentBookIndex, setCurrentBookIndex] = useState(0);
  const [swipedHistory, setSwipedHistory] = useState<number[]>([]);
  const [isFetchingMore, setIsFetchingMore] = useState(false);

  // Control de límites diarios (Fase 6)
  const [limitReached, setLimitReached] = useState(false);

  // Control de Modal de Zoom / Inspección de Portada
  const [isZoomOpen, setIsZoomOpen] = useState(false);

  // Control de sonido al hacer match (muteado por defecto)
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bookmachs_match_sound_enabled') === 'true';
    } catch {
      return false;
    }
  });
  const matchAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const audio = new Audio('/sound/timbre.mp3');
    audio.preload = 'auto';
    matchAudioRef.current = audio;
    return () => {
      audio.pause();
      matchAudioRef.current = null;
    };
  }, []);

  const handleToggleSound = () => {
    setIsSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bookmachs_match_sound_enabled', String(next));
      } catch {
        // Ignorar errores de almacenamiento
      }
      if (next && matchAudioRef.current) {
        matchAudioRef.current.load();
      }
      return next;
    });
  };

  const playMatchSound = () => {
    if (!isSoundEnabled || !matchAudioRef.current) return;
    try {
      matchAudioRef.current.currentTime = 0;
      const playPromise = matchAudioRef.current.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Ignorar bloqueo de autoplay si ocurriera
        });
      }
    } catch {
      // Silencioso
    }
  };

  // Determinar si las recomendaciones se están cargando o sincronizando
  const isRecommendationsLoading = loading || isFetching || (!!queryBooks && queryBooks.length > 0 && booksList.length === 0);

  // Obtener los IDs de libros descartados o ya interactuados para excluirlos de inmediato
  const getExcludedBookIds = (): Set<string> => {
    const set = new Set<string>();
    try {
      if (!isAuthenticated) {
        const guestDislikes = localStorage.getItem('guest_dislikes');
        if (guestDislikes) {
          JSON.parse(guestDislikes).forEach((id: string) => set.add(id));
        }
        const guestLikes = localStorage.getItem('guest_pending_likes');
        if (guestLikes) {
          JSON.parse(guestLikes).forEach((id: string) => set.add(id));
        }
      } else if (user?.id) {
        const userDislikes = localStorage.getItem(`user_dislikes_${user.id}`);
        if (userDislikes) {
          JSON.parse(userDislikes).forEach((id: string) => set.add(id));
        }
      }
    } catch (e) {
      console.error('Error al leer libros descartados de localStorage:', e);
    }
    return set;
  };

  const prevAuthRef = useRef(isAuthenticated);
  const prevPrefsRef = useRef(preferencesKey);

  // Inicializar la lista de libros cuando se recibe la respuesta inicial de React Query,
  // filtrando de inmediato cualquier libro que haya sido descartado anteriormente
  useEffect(() => {
    const authChanged = prevAuthRef.current !== isAuthenticated;
    const prefsChanged = prevPrefsRef.current !== preferencesKey;

    if (authChanged || prefsChanged) {
      prevAuthRef.current = isAuthenticated;
      prevPrefsRef.current = preferencesKey;
      setBooksList([]);
      setCurrentBookIndex(0);
      setSwipedHistory([]);
      return;
    }

    if (rawBooks && rawBooks.length > 0 && booksList.length === 0) {
      const excluded = getExcludedBookIds();
      const freshBooks = rawBooks.filter((b) => !excluded.has(b.id));
      setBooksList(freshBooks);
      setCurrentBookIndex(0);
      setSwipedHistory([]);
      if (freshBooks.length < 10 && !isFetchingMore) {
        fetchMoreBooks();
      }
    }
  }, [queryBooks, isAuthenticated, preferencesKey, booksList.length]);

  // Cargar automáticamente los siguientes 50 libros en segundo plano cuando el usuario llega al libro 40 (quedando 10 en la cola)
  const fetchMoreBooks = async () => {
    if (isFetchingMore) return;
    setIsFetchingMore(true);
    try {
      const endpoint = isAuthenticated
        ? '/books/recommendations?limit=50'
        : '/books/guest-random?count=20&category=Ficci%C3%B3n%2C%20Novelas%20y%20Relatos';
      const newBooks = await apiClient.get<BookItem[]>(endpoint);
      if (newBooks && newBooks.length > 0) {
        const excluded = getExcludedBookIds();
        setBooksList((prev) => {
          const existingIds = new Set(prev.map((b) => b.id));
          const filteredNew = newBooks.filter(
            (b) => !existingIds.has(b.id) && !excluded.has(b.id)
          );
          return [...prev, ...filteredNew];
        });
      }
    } catch (err) {
      console.error('Error al cargar más recomendaciones de libros:', err);
    } finally {
      setIsFetchingMore(false);
    }
  };

  useEffect(() => {
    if (
      booksList.length > 0 &&
      currentBookIndex >= booksList.length - 10 &&
      !isFetchingMore
    ) {
      fetchMoreBooks();
    }
  }, [currentBookIndex, booksList.length, isFetchingMore]);

  // Precargar las siguientes portadas de libros para evitar cualquier parpadeo de carga
  useEffect(() => {
    if (!booksList || booksList.length === 0) return;
    const nextBooks = booksList.slice(currentBookIndex + 1, currentBookIndex + 6);
    nextBooks.forEach((b) => {
      if (b.imageUrl) {
        const img = new Image();
        img.src = getFileUrl(b.imageUrl);
      }
    });
  }, [currentBookIndex, booksList]);

  const books = booksList;

  // Estados de animación y arrastre (Drag / Slide Gesture)
  const [swipeDirection, setSwipeDirection] = useState<'left' | 'right' | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragModeRef = useRef<'none' | 'horizontal' | 'vertical'>('none');

  // Control de cuota y contador de swipes persisitido en base de datos
  const [swipesConsumed, setSwipesConsumed] = useState(user?.dailySwipesConsumed ?? 0);
  const [swipeLimit, setSwipeLimit] = useState(user?.dailySwipeLimit ?? (user?.isPremium ? 1000 : 40));
  const [showUndoPremiumModal, setShowUndoPremiumModal] = useState(false);

  // Bloquear el scroll y el rebote de pantalla en dispositivos móviles durante la experiencia de Swipe (solo cuando no está en onboarding)
  useEffect(() => {
    if (showWizard) {
      document.body.classList.remove('swipe-page-active');
      document.documentElement.classList.remove('swipe-page-active');
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.overscrollBehavior = '';
      return;
    }

    const originalBodyOverflow = document.body.style.overflow;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    const originalOverscroll = document.body.style.overscrollBehavior;

    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    document.body.classList.add('swipe-page-active');
    document.documentElement.classList.add('swipe-page-active');

    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.body.style.overscrollBehavior = originalOverscroll;
      document.body.classList.remove('swipe-page-active');
      document.documentElement.classList.remove('swipe-page-active');
    };
  }, [showWizard]);

  // Cargar estado real de swipes consumidos en el día directamente desde la Base de Datos al entrar
  useEffect(() => {
    if (!isAuthenticated) return;

    const fetchSwipeStatus = async () => {
      try {
        interface SwipeStatusResponse {
          swipesConsumed: number;
          swipeLimit: number;
          limitReached: boolean;
        }
        const data = await apiClient.get<SwipeStatusResponse>('/books/swipe-status');
        if (data) {
          setSwipesConsumed(data.swipesConsumed);
          setSwipeLimit(data.swipeLimit);
          if (data.limitReached || data.swipesConsumed >= data.swipeLimit) {
            setLimitReached(true);
          }
        }
      } catch (err) {
        // Fallback a datos del usuario si endpoint devuelve error
        if (user) {
          if (typeof user.dailySwipesConsumed === 'number') {
            setSwipesConsumed(user.dailySwipesConsumed);
          }
          if (typeof user.dailySwipeLimit === 'number') {
            setSwipeLimit(user.dailySwipeLimit);
            if (user.dailySwipesConsumed !== undefined && user.dailySwipesConsumed >= user.dailySwipeLimit) {
              setLimitReached(true);
            }
          }
        }
      }
    };

    fetchSwipeStatus();
  }, [isAuthenticated, user]);

  // Pre-carga preventiva (Preload) de las imágenes de las siguientes tarjetas para eliminar cualquier delay visual
  useEffect(() => {
    if (books && books.length > 0) {
      for (let i = currentBookIndex + 1; i <= currentBookIndex + 3 && i < books.length; i++) {
        if (books[i]?.imageUrl) {
          const img = new Image();
          img.src = getFileUrl(books[i].imageUrl);
        }
      }
    }
  }, [books, currentBookIndex]);

  // Control de Match (Fase 7)
  const [matchOpen, setMatchOpen] = useState(false);
  const [matchedBook, setMatchedBook] = useState<BookItem | null>(null);
  const [matchTransactionId, setMatchTransactionId] = useState<string | null>(null);

  const [guestSwipesCount, setGuestSwipesCount] = useState<number>(() => {
    const saved = localStorage.getItem('guest_swipes_count');
    return saved ? parseInt(saved, 10) : 0;
  });
  const [showGuestLimitModal, setShowGuestLimitModal] = useState<boolean>(false);
  const [showGuestMatchPremiumModal, setShowGuestMatchPremiumModal] = useState<boolean>(false);
  const [guestMatchedBook, setGuestMatchedBook] = useState<BookItem | null>(null);
  const [matchAnimationBookId, setMatchAnimationBookId] = useState<string | null>(null);

  // Estados y lógica del buscador superior de BookCard
  const [searchInput, setSearchInput] = useState<string>('');
  const [showSearchPremiumModal, setShowSearchPremiumModal] = useState<boolean>(false);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user?.isPremium) {
      setShowSearchPremiumModal(true);
      return;
    }
    const query = searchInput.trim();
    if (query) {
      navigate(`/catalogo?search=${encodeURIComponent(query)}`);
    } else {
      navigate('/catalogo');
    }
  };

  const handleSearchInputInteraction = (e: React.MouseEvent | React.FocusEvent) => {
    if (!user?.isPremium) {
      e.preventDefault();
      (e.target as HTMLElement).blur?.();
      setShowSearchPremiumModal(true);
    }
  };

  const handleOnboardingComplete = () => {
    setOnboardingCompleted(true);
  };

  const currentBook = books[currentBookIndex];

  // Gestos de arrastre Touch (Móvil) y Mouse (Escritorio)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (!currentBook || swipeDirection || matchAnimationBookId) return;
    setIsDragging(true);
    dragModeRef.current = 'none';
    setDragStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
    setDragOffset({ x: 0, y: 0 });
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging || dragModeRef.current === 'vertical') return;

    const deltaX = e.touches[0].clientX - dragStart.x;
    const deltaY = e.touches[0].clientY - dragStart.y;

    // Discriminar intención de scroll vertical vs swipe horizontal en los primeros píxeles
    if (dragModeRef.current === 'none') {
      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaY);
      if (absX > 6 || absY > 6) {
        if (absY > absX) {
          // El usuario está haciendo scroll vertical en el teléfono: ignorar swipe horizontal
          dragModeRef.current = 'vertical';
          setDragOffset({ x: 0, y: 0 });
          return;
        } else {
          // El usuario está deslizando la tarjeta horizontalmente
          dragModeRef.current = 'horizontal';
        }
      }
    }

    if (dragModeRef.current === 'horizontal') {
      if (e.cancelable) {
        e.preventDefault();
      }
      setDragOffset({ x: deltaX, y: 0 });
    }
  };

  const handleTouchEnd = () => {
    if (!isDragging) return;
    const mode = dragModeRef.current;
    setIsDragging(false);
    dragModeRef.current = 'none';

    if (mode === 'horizontal') {
      if (dragOffset.x > 100) {
        triggerSwipe('right');
      } else if (dragOffset.x < -100) {
        triggerSwipe('left');
      }
    }
    setDragOffset({ x: 0, y: 0 });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!currentBook || swipeDirection || matchAnimationBookId) return;
    setIsDragging(true);
    dragModeRef.current = 'none';
    setDragStart({ x: e.clientX, y: e.clientY });
    setDragOffset({ x: 0, y: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    const deltaX = e.clientX - dragStart.x;
    const deltaY = e.clientY - dragStart.y;
    setDragOffset({ x: deltaX, y: deltaY });
  };

  const handleMouseUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    if (dragOffset.x > 100) {
      triggerSwipe('right');
    } else if (dragOffset.x < -100) {
      triggerSwipe('left');
    }
    setDragOffset({ x: 0, y: 0 });
  };

  const handleMouseLeave = () => {
    if (isDragging) {
      handleMouseUp();
    }
  };

  const handleUndoSwipe = async () => {
    if (currentBookIndex > 0 || swipedHistory.length > 0) {
      let targetIndex = currentBookIndex - 1;
      if (swipedHistory.length > 0) {
        targetIndex = swipedHistory[swipedHistory.length - 1];
        setSwipedHistory((prev) => prev.slice(0, -1));
      }

      const undoneBook = booksList[targetIndex];
      setCurrentBookIndex(Math.max(0, targetIndex));
      setSwipeDirection(null);

      if (isAuthenticated) {
        try {
          interface SwipeStatusResponse {
            swipesConsumed: number;
            swipeLimit: number;
            limitReached: boolean;
          }
          const endpoint = undoneBook ? `/books/${undoneBook.id}/undo-swipe` : '/books/undo-swipe';
          const response = await apiClient.post<SwipeStatusResponse>(endpoint);

          if (response) {
            if (typeof response.swipesConsumed === 'number') {
              setSwipesConsumed(response.swipesConsumed);
            }
            if (typeof response.swipeLimit === 'number') {
              setSwipeLimit(response.swipeLimit);
            }
            setLimitReached(!!response.limitReached);
          }
        } catch (err) {
          console.error('Error al sincronizar deshacer swipe con el servidor:', err);
          if (!user?.isPremium) {
            setSwipesConsumed((prev) => Math.max(0, prev - 1));
          }
          setLimitReached(false);
        }
      } else {
        if (guestSwipesCount > 0) {
          const newCount = guestSwipesCount - 1;
          setGuestSwipesCount(newCount);
          localStorage.setItem('guest_swipes_count', newCount.toString());
        }
        if (undoneBook) {
          try {
            const existingLikesStr = localStorage.getItem('guest_pending_likes');
            if (existingLikesStr) {
              const existingLikes: string[] = JSON.parse(existingLikesStr);
              const updatedLikes = existingLikes.filter((id) => id !== undoneBook.id);
              localStorage.setItem('guest_pending_likes', JSON.stringify(updatedLikes));
            }
            const existingDislikesStr = localStorage.getItem('guest_dislikes');
            if (existingDislikesStr) {
              const existingDislikes: string[] = JSON.parse(existingDislikesStr);
              const updatedDislikes = existingDislikes.filter((id) => id !== undoneBook.id);
              localStorage.setItem('guest_dislikes', JSON.stringify(updatedDislikes));
            }
          } catch (e) {
            console.error('Error al actualizar me gusta / descartes de invitado:', e);
          }
        }
        setLimitReached(false);
      }

      if (undoneBook && isAuthenticated && user?.id) {
        try {
          const storageKey = `user_dislikes_${user.id}`;
          const existingDislikesStr = localStorage.getItem(storageKey);
          if (existingDislikesStr) {
            const existingDislikes: string[] = JSON.parse(existingDislikesStr);
            const updatedDislikes = existingDislikes.filter((id) => id !== undoneBook.id);
            localStorage.setItem(storageKey, JSON.stringify(updatedDislikes));
          }
        } catch (e) {
          console.error('Error al revertir descarte de usuario:', e);
        }
      }
    }
  };

  const handleUndoClick = () => {
    if (!user?.isPremium) {
      setShowUndoPremiumModal(true);
      return;
    }
    handleUndoSwipe();
  };

  const triggerSwipe = async (direction: 'left' | 'right') => {
    if (matchAnimationBookId) return;
    if (!currentBook) return;

    if (direction === 'right') {
      if (!isAuthenticated && guestSwipesCount >= 5) {
        setShowGuestLimitModal(true);
        return;
      }
      if (isAuthenticated && !user?.isPremium && (limitReached || swipesConsumed >= swipeLimit)) {
        setLimitReached(true);
        setShowGuestLimitModal(true);
        return;
      }
    }

    const swipedBook = currentBook;
    const isMatch = direction === 'right';

    // Cerrar modal de zoom si estaba abierto
    setIsZoomOpen(false);

    // Guardar el índice del libro actual en el historial antes de avanzar
    setSwipedHistory((prev) => [...prev, currentBookIndex]);

    if (!isAuthenticated) {
      let newCount = guestSwipesCount;

      // Los invitados solo consumen su cuota de 5 swipes al dar LIKE a la derecha
      if (direction === 'right') {
        if (guestSwipesCount >= 5) {
          setShowGuestLimitModal(true);
          return;
        }
        newCount = guestSwipesCount + 1;
        setGuestSwipesCount(newCount);
        localStorage.setItem('guest_swipes_count', newCount.toString());

        if (swipedBook) {
          try {
            const existingLikesStr = localStorage.getItem('guest_pending_likes');
            const existingLikes: string[] = existingLikesStr ? JSON.parse(existingLikesStr) : [];
            if (!existingLikes.includes(swipedBook.id)) {
              existingLikes.push(swipedBook.id);
              localStorage.setItem('guest_pending_likes', JSON.stringify(existingLikes));
            }
          } catch (e) {
            console.error('Error al guardar me gusta de invitado:', e);
          }
        }
      } else {
        // Dislike de invitado: persistir descarte localmente para no volver a mostrar el libro
        if (swipedBook) {
          try {
            const existingDislikesStr = localStorage.getItem('guest_dislikes');
            const existingDislikes: string[] = existingDislikesStr ? JSON.parse(existingDislikesStr) : [];
            if (!existingDislikes.includes(swipedBook.id)) {
              existingDislikes.push(swipedBook.id);
              localStorage.setItem('guest_dislikes', JSON.stringify(existingDislikes));
            }
          } catch (e) {
            console.error('Error al guardar descarte de invitado:', e);
          }
        }
      }

      if (isMatch) {
        // Mostrar animación del sello ¡Match! y reproducir timbre si el sonido está activo
        playMatchSound();
        setMatchAnimationBookId(swipedBook.id);
        setTimeout(() => {
          setSwipeDirection('right');
          setTimeout(() => {
            setMatchAnimationBookId(null);
            setSwipeDirection(null);
            setCurrentBookIndex((prev) => prev + 1);

            const hasSeenFirstMatchNotice = localStorage.getItem('guest_first_match_premium_shown');
            if (!hasSeenFirstMatchNotice) {
              localStorage.setItem('guest_first_match_premium_shown', 'true');
              setGuestMatchedBook(swipedBook);
              setTimeout(() => {
                setShowGuestMatchPremiumModal(true);
              }, 250);
            } else if (direction === 'right' && newCount >= 5) {
              setShowGuestLimitModal(true);
            }
          }, 220);
        }, 700);
      } else {
        setSwipeDirection(direction);
        setTimeout(() => {
          setSwipeDirection(null);
          setCurrentBookIndex((prev) => prev + 1);
        }, 220);
      }

      return;
    }

    // Si usuario autenticado free ya llegó al límite e intenta dar like
    if (!user?.isPremium && direction === 'right' && (limitReached || swipesConsumed >= swipeLimit)) {
      setLimitReached(true);
      setShowGuestLimitModal(true);
      return;
    }

    // 1. Incrementar el contador local de swipes únicamente al dar "like" (derecha)
    let reachedLimitThisSwipe = false;
    if (direction === 'right' && !user?.isPremium) {
      const nextConsumed = swipesConsumed + 1;
      setSwipesConsumed(nextConsumed);
      if (nextConsumed >= swipeLimit) {
        reachedLimitThisSwipe = true;
        setLimitReached(true);
      }
    }

    // 2. Si es like / match, mostrar animación de celebración ¡Match! antes del deslizamiento
    if (isMatch) {
      playMatchSound();
      setMatchAnimationBookId(swipedBook.id);
      setTimeout(() => {
        setSwipeDirection('right');
        setTimeout(() => {
          setMatchAnimationBookId(null);
          setSwipeDirection(null);
          setCurrentBookIndex((prev) => prev + 1);
          if (reachedLimitThisSwipe) {
            setShowGuestLimitModal(true);
          }
        }, 220);
      }, 700);
    } else {
      setSwipeDirection(direction);
      setTimeout(() => {
        setSwipeDirection(null);
        setCurrentBookIndex((prev) => prev + 1);
      }, 220);
    }

    // 3. Enviar el registro del swipe al servidor en segundo plano
    try {
      const action = direction === 'right' ? 'like' : 'dislike';

      // Persistir descarte de usuario inmediatamente en localStorage para blindar contra refetch / recargas
      if (action === 'dislike' && swipedBook && user?.id) {
        try {
          const storageKey = `user_dislikes_${user.id}`;
          const existingDislikesStr = localStorage.getItem(storageKey);
          const existingDislikes: string[] = existingDislikesStr ? JSON.parse(existingDislikesStr) : [];
          if (!existingDislikes.includes(swipedBook.id)) {
            existingDislikes.push(swipedBook.id);
            localStorage.setItem(storageKey, JSON.stringify(existingDislikes));
          }
        } catch (e) {
          console.error('Error al persistir descarte localmente:', e);
        }
      }
      
      interface SwipeResponse {
        success: boolean;
        swipesConsumed: number;
        swipeLimit: number;
        isMatch: boolean;
        matchTransactionId?: string;
      }

      const response = await apiClient.post<SwipeResponse>(`/books/${swipedBook.id}/swipe`, { action });

      if (response) {
        if (typeof response.swipesConsumed === 'number') {
          setSwipesConsumed(response.swipesConsumed);
        }
        if (typeof response.swipeLimit === 'number') {
          setSwipeLimit(response.swipeLimit);
        }
        if (typeof response.swipesConsumed === 'number' && typeof response.swipeLimit === 'number') {
          if (response.swipesConsumed >= response.swipeLimit) {
            setLimitReached(true);
          }
        }
      }

      if (action === 'like') {
        if (response.isMatch && response.matchTransactionId) {
          setMatchedBook(swipedBook);
          setMatchTransactionId(response.matchTransactionId);
          queryClient.invalidateQueries({ queryKey: ['my-matches'] });
        }
      }
    } catch (err: any) {
      // Validar si el error fue por límite diario/mensual (403 Forbidden o código DailyLimitExceeded / MonthlyLimitExceeded)
      const isLimitError = err.message && (
        err.message.includes('403') || 
        err.message.includes('DailyLimitExceeded') ||
        err.message.includes('MonthlyLimitExceeded')
      );
      
      if (isLimitError) {
        setLimitReached(true);
        if (direction === 'right') {
          setShowGuestLimitModal(true);
        }
      } else {
        console.error('Error al registrar swipe:', err);
      }
    }
  };

  if (showWizard) {
    return (
      <div className="onboarding-page-wrapper swipe-onboarding-wrapper">
        <OnboardingWizard onComplete={handleOnboardingComplete} />
      </div>
    );
  }

  return (
    <div className="swipe-page-container">


      {isRecommendationsLoading ? (
        <div className="swipe-loading-container">
          <div className="swipe-spinner" />
          <p className="swipe-loading-text">Cargando recomendaciones...</p>
          <span className="swipe-loading-subtext">Buscando los mejores libros para ti</span>
        </div>
      ) : error ? (
        <div className="swipe-error-state">{error}</div>
      ) : !currentBook ? (
        <div className="swipe-empty-state">
          <span className="empty-icon"><i className="fa-solid fa-book-open"></i></span>
          <h3>No hay más recomendaciones por ahora</h3>
          <p>Sube más libros a tu libreta o actualiza tus preferencias de lectura para refinar las recomendaciones.</p>
        </div>
      ) : (
        <div className="swipe-card-wrapper">
          {/* Buscador idéntico al de CatalogPage en la parte superior de la BookCard */}
          <div className="swipe-search-container spotify-search-bar-container">
            <form onSubmit={handleSearchSubmit} className="spotify-search-form">
              <div
                className="spotify-search-input-wrapper"
                onClick={!user?.isPremium ? (e) => {
                  e.preventDefault();
                  setShowSearchPremiumModal(true);
                } : undefined}
              >
                <button
                  type="submit"
                  className="search-submit-btn"
                  title="Buscar"
                  aria-label="Buscar"
                  onClick={!user?.isPremium ? (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowSearchPremiumModal(true);
                  } : undefined}
                >
                  <i className="fa-solid fa-magnifying-glass search-icon"></i>
                </button>
                <input
                  id="swipe-search-input"
                  type="text"
                  placeholder="¿Qué libro, autor o palabra clave quieres buscar?"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  readOnly={!user?.isPremium}
                  onFocus={handleSearchInputInteraction}
                  onClick={handleSearchInputInteraction}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSearchSubmit();
                    }
                  }}
                  autoComplete="off"
                />
                {searchInput && (
                  <button
                    type="button"
                    className="spotify-search-clear-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSearchInput('');
                    }}
                    title="Limpiar texto"
                  >
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                )}
                <button
                  type="submit"
                  className="spotify-search-action-btn font-heading"
                  title="Buscar libro"
                  onClick={!user?.isPremium ? (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowSearchPremiumModal(true);
                  } : undefined}
                >
                  <span>Buscar</span>
                  {!user?.isPremium && (
                    <span className="canva-crown-pill" title="Beneficio Exclusivo Premium">
                      <i className="fa-solid fa-crown"></i>
                    </span>
                  )}
                </button>
              </div>
            </form>
          </div>

          {currentBook && (
            <BookCard
              book={currentBook}
              isMatchAnimation={matchAnimationBookId === currentBook.id}
              showUndoButton={true}
              canUndo={currentBookIndex > 0 || swipedHistory.length > 0}
              onUndo={handleUndoClick}
              onOpenZoom={() => setIsZoomOpen(true)}
              onOpenFlechazos={() => navigate('/flechazos')}
              onOpenBookRain={() => navigate('/lluvia-de-libros')}
              showSoundControl={true}
              isSoundEnabled={isSoundEnabled}
              onToggleSound={handleToggleSound}
              showSpotlightControl={true}
              allowCollapseInfo={true}
              isPremium={!!user?.isPremium}
              isDragging={isDragging}
              dragOffset={dragOffset}
              swipeDirection={swipeDirection}
              className=""
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseLeave}
              style={
                isDragging
                  ? {
                      transform: `translate(${dragOffset.x}px, ${dragOffset.y}px) rotate(${dragOffset.x * 0.08}deg)`,
                      transition: 'none',
                      cursor: 'grabbing',
                      userSelect: 'none'
                    }
                  : undefined
              }
            />
          )}

          <div className="swipe-controls">
            <button 
              className="control-btn dislike-btn" 
              onClick={() => triggerSwipe('left')}
              disabled={!currentBook || !!matchAnimationBookId}
              title="No me interesa (Infinito)"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
            <button 
              className="control-btn like-btn" 
              onClick={() => {
                if (limitReached || (!user?.isPremium && isAuthenticated && swipesConsumed >= swipeLimit)) {
                  setShowGuestLimitModal(true);
                  return;
                }
                triggerSwipe('right');
              }}
              disabled={!currentBook || !!matchAnimationBookId}
              title={limitReached ? "Límite de me gusta alcanzado" : "Me interesa"}
            >
              <i className="fa-solid fa-heart"></i>
            </button>
          </div>

          <div 
            onClick={() => {
              if (!isAuthenticated) {
                navigate('/auth');
              } else {
                navigate('/libreta');
              }
            }}
            className="notebook-banner-card"
          >
            <span className="notebook-banner-icon"><i className="fa-solid fa-book-bookmark icon-neon"></i></span>
            <div className="notebook-banner-body">
              <div className="notebook-banner-title">Intercambialos en tu libreta</div>
              <div className="notebook-banner-subtitle">Tus likes se guardan automáticamente</div>
            </div>
          </div>
        </div>
      )}

      {/* Encabezado e indicador para usuarios autenticados (debajo del swipe-card-wrapper) */}
      {isAuthenticated && (
        <>
          <div className="swipe-header">
            <h1 className="guest-hero-title">
              Más de 100.000 libros  <br />
              <span className="guest-hero-title-highlight">para intercambiar</span>
            </h1>
            <div className="user-auth-badge" style={{ gap: '10px' }}>
              <button
                onClick={() => window.dispatchEvent(new CustomEvent('open-tutorial'))}
                className="header-tutorial-btn font-heading"
                title="¿Cómo funciona?"
              >
                <i className="fa-solid fa-circle-question icon-neon"></i> ¿Cómo funciona?
              </button>
              <span>
                Hola, <strong>{user?.name}</strong>
              </span>
            </div>
          </div>

          {user && (
            <div className="swipe-tracker-bar">
              <div className="tracker-pill">
                <span className="tracker-icon"><i className="fa-solid fa-bolt"></i></span>
                <span className="tracker-label">
                  {user.isPremium ? (
                    <>Plan Premium &bull; Swipes <strong>Ilimitados</strong> ♾️</>
                  ) : (
                    <>
                      Swipes restantes: <strong>{Math.max(0, swipeLimit - swipesConsumed)}</strong>
                    </>
                  )}
                </span>
              </div>
              {!user.isPremium && (
                <Link to="/planes" className="upgrade-pill-btn">
                  <i className="fa-solid fa-crown icon-gold"></i> Obtener Ilimitados
                </Link>
              )}
            </div>
          )}
        </>
      )}



      <MatchModal
        isOpen={matchOpen}
        onClose={() => setMatchOpen(false)}
        book={matchedBook}
        matchTransactionId={matchTransactionId}
        onProceedToCheckout={(txId) => {
          navigate(`/transacciones?checkout=${txId}`);
          setMatchOpen(false);
        }}
      />

      <GuestLimitModal
        isOpen={showGuestLimitModal}
        onClose={() => setShowGuestLimitModal(false)}
        isAuthenticated={isAuthenticated}
        limit={swipeLimit}
      />

      <GuestMatchPremiumModal
        isOpen={showGuestMatchPremiumModal}
        onClose={() => setShowGuestMatchPremiumModal(false)}
        book={guestMatchedBook}
      />

      <UndoSwipePremiumModal
        isOpen={showUndoPremiumModal}
        onClose={() => setShowUndoPremiumModal(false)}
      />

      <SearchPremiumModal
        isOpen={showSearchPremiumModal}
        onClose={() => setShowSearchPremiumModal(false)}
      />

      {currentBook && (
        <BookImageZoomModal
          isOpen={isZoomOpen}
          onClose={() => setIsZoomOpen(false)}
          imageUrl={currentBook.imageUrl}
          title={currentBook.title}
          author={currentBook.author}
          onLike={() => {
            if (limitReached || (!user?.isPremium && isAuthenticated && swipesConsumed >= swipeLimit)) {
              setShowGuestLimitModal(true);
              return;
            }
            triggerSwipe('right');
          }}
          onDislike={() => triggerSwipe('left')}
          isLikeDisabled={!currentBook || !!matchAnimationBookId}
        />
      )}
    </div>
  );
};
