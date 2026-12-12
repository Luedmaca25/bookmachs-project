import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { apiClient } from '../../lib/apiClient';
import { getFileUrl } from '../../lib/formatters';
import { useAuthStore } from '../authentication/store/authStore';
import { MatchModal } from '../transactions/components/MatchModal';
import { GuestMatchPremiumModal } from './components/GuestMatchPremiumModal';
import { BuyAddonModal } from '../subscriptions/components/BuyAddonModal';

interface FlechazosBook {
  id: string;
  title: string;
  author: string;
  condition: string;
  description?: string;
  publicationDescription?: string;
  ownerProfileName?: string;
  ownerUsername?: string;
  imageUrl?: string;
  isInternalStock?: boolean;
}

interface FlechazosStatus {
  isPremium: boolean;
  subscriptionPlan: string;
  monthlyQuotaSeconds: number;
  monthlySecondsConsumed: number;
  monthlyRemainingSeconds: number;
  bonusSecondsRemaining: number;
  totalRemainingSeconds: number;
  timeExpired: boolean;
  priceFlechazos1h: number;
}

const GUEST_QUOTA_SECONDS = 180; // 3 minutos gratis para invitados
const GUEST_STORAGE_KEY = 'guest_flechazos_seconds_consumed';
const GUEST_SEEN_KEY = 'guest_flechazos_seen_ids';
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const SPEED_OPTIONS = [0.5, 1, 1.5, 2, 3] as const;
const CARD_STEP_PX = 188; // Ancho efectivo por ítem en el carrusel (172px + 16px gap)
const BASE_PX_PER_SEC = 52; // Velocidad 1x
const FEED_BATCH_SIZE = 50;
const PREFETCH_THRESHOLD = 18; // Pedir nuevo lote cuando queden <= 18 libros por pasar

const formatTimer = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export const FlechazosPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuthStore();

  const [books, setBooks] = useState<FlechazosBook[]>([]);
  const [loadingBooks, setLoadingBooks] = useState(true);
  const [hasMoreBooks, setHasMoreBooks] = useState(true);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Estado del carrusel
  const [isPaused, setIsPaused] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [likingBookId, setLikingBookId] = useState<string | null>(null);

  // Modales
  const [detailBook, setDetailBook] = useState<FlechazosBook | null>(null);
  const [matchOpen, setMatchOpen] = useState(false);
  const [matchedBook, setMatchedBook] = useState<FlechazosBook | null>(null);
  const [matchTransactionId, setMatchTransactionId] = useState<string | null>(null);
  const [showGuestMatchModal, setShowGuestMatchModal] = useState(false);
  const [guestMatchedBook, setGuestMatchedBook] = useState<FlechazosBook | null>(null);
  const [showExpiredModal, setShowExpiredModal] = useState(false);
  const [showBuyAddonModal, setShowBuyAddonModal] = useState(false);

  // Estado de tiempo y precio
  const [remainingSeconds, setRemainingSeconds] = useState<number>(GUEST_QUOTA_SECONDS);
  const [priceFlechazos1h, setPriceFlechazos1h] = useState<number>(3990);
  const [statusLoaded, setStatusLoaded] = useState(false);

  // Referencias para animación y ticks de tiempo
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef<number>(0);
  const lastFrameRef = useRef<number | null>(null);
  const unsyncedSecondsRef = useRef<number>(0);
  const focusedIndexRef = useRef<number>(0);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const persistedSeenIdsRef = useRef<Set<string>>(new Set());
  const pendingSeenIdsRef = useRef<Set<string>>(new Set());
  const isFetchingMoreRef = useRef<boolean>(false);

  // Persistir libros que ya pasaron por el carrusel para que no vuelvan a aparecer al recargar
  const flushSeenBooks = useCallback((useKeepalive: boolean = false) => {
    const batch = Array.from(pendingSeenIdsRef.current);
    if (batch.length === 0) return;
    pendingSeenIdsRef.current.clear();

    if (!isAuthenticated) {
      try {
        const storedStr = localStorage.getItem(GUEST_SEEN_KEY);
        const stored: string[] = storedStr ? JSON.parse(storedStr) : [];
        const merged = Array.from(new Set([...stored, ...batch])).slice(-1000);
        localStorage.setItem(GUEST_SEEN_KEY, JSON.stringify(merged));
      } catch {
        // ignorar
      }
      return;
    }

    const token = localStorage.getItem('token');
    if (!token) return;

    fetch(`${API_BASE_URL}/flechazos/seen`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ bookIds: batch }),
      keepalive: useKeepalive,
    }).catch(() => {
      // silencioso
    });
  }, [isAuthenticated]);

  const showTemporaryToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3500);
  }, []);

  // Cargar estado de cuota (autenticado o invitado)
  const loadStatus = useCallback(async () => {
    if (isAuthenticated && user) {
      try {
        const st = await apiClient.get<FlechazosStatus>('/flechazos/status');
        setRemainingSeconds(st.totalRemainingSeconds);
        setPriceFlechazos1h(st.priceFlechazos1h || 3990);
        if (st.timeExpired) {
          setIsPaused(true);
          setShowExpiredModal(true);
        }
      } catch (err) {
        console.error('Error al cargar estado de Flechazos:', err);
      } finally {
        setStatusLoaded(true);
      }
    } else {
      try {
        const consumed = Number(localStorage.getItem(GUEST_STORAGE_KEY) || '0');
        const rem = Math.max(0, GUEST_QUOTA_SECONDS - (Number.isFinite(consumed) ? consumed : 0));
        setRemainingSeconds(rem);
        if (rem <= 0) {
          setIsPaused(true);
          setShowExpiredModal(true);
        }
      } catch {
        setRemainingSeconds(GUEST_QUOTA_SECONDS);
      } finally {
        setStatusLoaded(true);
      }
    }
  }, [isAuthenticated, user]);

  // Confirmar retorno de Webpay Plus si compró "Flechazos 1 hora"
  useEffect(() => {
    const tokenWs = searchParams.get('token_ws');
    if (!tokenWs) return;

    const confirmPurchase = async () => {
      try {
        const res = await apiClient.post<any>(`/addons/webpay-confirm?token_ws=${encodeURIComponent(tokenWs)}`, {
          token: tokenWs,
        });
        if (res?.success) {
          showTemporaryToast('¡Listo! Se acreditó 1 hora (+5 min extra) en tu Carrusel de Flechazos.');
          setShowExpiredModal(false);
          setIsPaused(false);
          await loadStatus();
        }
      } catch (err: any) {
        console.error('Error al confirmar pago de Flechazos:', err);
        showTemporaryToast(err?.message || 'No se pudo confirmar el pago de Flechazos.');
      } finally {
        setSearchParams({}, { replace: true });
      }
    };

    confirmPurchase();
  }, [searchParams, setSearchParams, loadStatus, showTemporaryToast]);

  // Cargar siguiente lote lineal de libros (preferencias + fallback, sin repetir ni reiniciar vuelta)
  const fetchNextBatch = useCallback(async (isInitial: boolean = false) => {
    if (isFetchingMoreRef.current) return;
    isFetchingMoreRef.current = true;
    if (isInitial) {
      setLoadingBooks(true);
      setErrorMsg(null);
      setHasMoreBooks(true);
      setReachedEnd(false);
      const initialExcluded = new Set<string>();
      try {
        if (!isAuthenticated) {
          ['guest_flechazos_seen_ids', 'guest_dislikes', 'guest_pending_likes'].forEach((key) => {
            const raw = localStorage.getItem(key);
            if (!raw) return;
            const parsed: string[] = JSON.parse(raw);
            if (Array.isArray(parsed)) parsed.forEach((id) => initialExcluded.add(id));
          });
        } else if (user?.id) {
          const userDislikesRaw = localStorage.getItem(`user_dislikes_${user.id}`);
          if (userDislikesRaw) {
            const parsed: string[] = JSON.parse(userDislikesRaw);
            if (Array.isArray(parsed)) parsed.forEach((id) => initialExcluded.add(id));
          }
        }
      } catch {
        // ignorar
      }
      seenIdsRef.current = initialExcluded;
      persistedSeenIdsRef.current = new Set(initialExcluded);
      pendingSeenIdsRef.current = new Set();
      offsetRef.current = 0;
      focusedIndexRef.current = 0;
      setFocusedIndex(0);
    }

    try {
      const excludeBookIds = Array.from(seenIdsRef.current);
      const data = await apiClient.post<FlechazosBook[]>('/flechazos/feed', {
        limit: FEED_BATCH_SIZE,
        excludeBookIds,
      });

      const incoming = Array.isArray(data) ? data : [];
      const uniqueNew = incoming.filter((b) => !seenIdsRef.current.has(b.id));
      uniqueNew.forEach((b) => seenIdsRef.current.add(b.id));

      if (uniqueNew.length === 0) {
        setHasMoreBooks(false);
      } else {
        setBooks((prev) => (isInitial ? uniqueNew : [...prev, ...uniqueNew]));
      }
    } catch (err: any) {
      if (isInitial) {
        setErrorMsg(err?.message || 'No pudimos cargar los libros del carrusel.');
      }
    } finally {
      isFetchingMoreRef.current = false;
      if (isInitial) setLoadingBooks(false);
    }
  }, [isAuthenticated]);

  // Registrar cada libro que ya pasó por el centro del carrusel para que no vuelva a salir al recargar
  useEffect(() => {
    if (books.length === 0) return;
    let addedAny = false;
    for (let i = 0; i <= focusedIndex && i < books.length; i++) {
      const id = books[i].id;
      if (!persistedSeenIdsRef.current.has(id)) {
        persistedSeenIdsRef.current.add(id);
        pendingSeenIdsRef.current.add(id);
        addedAny = true;
      }
    }
    if (addedAny && (!isAuthenticated || pendingSeenIdsRef.current.size >= 5)) {
      flushSeenBooks(false);
    }
  }, [focusedIndex, books, isAuthenticated, flushSeenBooks]);

  // Asegurar guardado de libros ya vistos al salir, ocultar pestaña o recargar
  useEffect(() => {
    const handleUnload = () => flushSeenBooks(true);
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushSeenBooks(true);
      }
    };
    window.addEventListener('pagehide', handleUnload);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
      flushSeenBooks(true);
    };
  }, [flushSeenBooks]);

  // Carga inicial de libros y cuota
  useEffect(() => {
    fetchNextBatch(true);
    loadStatus();
  }, [isAuthenticated, fetchNextBatch, loadStatus]);

  // Prefetch continuo cuando el carrusel se acerca al final del lote actual (sin límite y sin dar la vuelta)
  useEffect(() => {
    if (!loadingBooks && hasMoreBooks && books.length > 0 && books.length - focusedIndex <= PREFETCH_THRESHOLD) {
      fetchNextBatch(false);
    }
  }, [focusedIndex, books.length, hasMoreBooks, loadingBooks, fetchNextBatch]);

  // Enviar ticks acumulados al backend
  const flushTicksToServer = useCallback(async () => {
    if (!isAuthenticated || !user) return;
    const toSend = unsyncedSecondsRef.current;
    if (toSend <= 0) return;
    unsyncedSecondsRef.current = 0;

    try {
      const updated = await apiClient.post<FlechazosStatus>('/flechazos/tick', {
        elapsedSeconds: Math.min(15, toSend),
      });
      setRemainingSeconds(updated.totalRemainingSeconds);
      if (updated.timeExpired) {
        setIsPaused(true);
        setShowExpiredModal(true);
      }
    } catch {
      // Silencioso para no interrumpir la experiencia
    }
  }, [isAuthenticated, user]);

  // Determinar si el reloj debe estar corriendo (pausa detiene el reloj)
  const isActivelyRunning =
    statusLoaded &&
    !loadingBooks &&
    books.length > 0 &&
    !isPaused &&
    !detailBook &&
    !showExpiredModal &&
    !showBuyAddonModal &&
    !matchOpen &&
    !showGuestMatchModal &&
    remainingSeconds > 0;

  // Temporizador de tiempo efectivo (1s local + sync cada 5s)
  useEffect(() => {
    if (!isActivelyRunning) {
      flushTicksToServer();
      return;
    }

    const timerId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;

      setRemainingSeconds((prev) => {
        const next = Math.max(0, prev - 1);
        if (!isAuthenticated) {
          try {
            const consumed = GUEST_QUOTA_SECONDS - next;
            localStorage.setItem(GUEST_STORAGE_KEY, String(consumed));
          } catch {
            // ignorar
          }
        } else {
          unsyncedSecondsRef.current += 1;
          if (unsyncedSecondsRef.current >= 5 || next === 0) {
            flushTicksToServer();
          }
        }

        if (next === 0) {
          setIsPaused(true);
          setShowExpiredModal(true);
        }
        return next;
      });
    }, 1000);

    return () => {
      window.clearInterval(timerId);
      flushTicksToServer();
    };
  }, [isActivelyRunning, isAuthenticated, flushTicksToServer]);

  // Animación lineal continua del carrusel (sin reiniciar vuelta)
  useEffect(() => {
    if (!isActivelyRunning || books.length === 0 || reachedEnd) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;

    const stepFrame = (timestamp: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = timestamp;
      }
      const deltaSec = Math.min(0.1, (timestamp - lastFrameRef.current) / 1000);
      lastFrameRef.current = timestamp;

      const viewportWidth = viewportRef.current?.clientWidth || 360;
      const maxOffset = Math.max(0, books.length * CARD_STEP_PX - viewportWidth / 2);

      offsetRef.current += deltaSec * BASE_PX_PER_SEC * speed;

      // Si ya no hay más libros en el servidor y llegamos al final lineal, detener suavemente
      if (!hasMoreBooks && offsetRef.current >= maxOffset) {
        offsetRef.current = maxOffset;
        if (trackRef.current) {
          trackRef.current.style.transform = `translate3d(${-offsetRef.current}px, 0, 0)`;
        }
        setReachedEnd(true);
        setIsPaused(true);
        return;
      }

      if (trackRef.current) {
        trackRef.current.style.transform = `translate3d(${-offsetRef.current}px, 0, 0)`;
      }

      // Calcular qué tarjeta está más cerca del centro del viewport
      const centerX = offsetRef.current + viewportWidth / 2;
      const clampedIdx = Math.min(books.length - 1, Math.max(0, Math.floor(centerX / CARD_STEP_PX)));
      if (clampedIdx !== focusedIndexRef.current) {
        focusedIndexRef.current = clampedIdx;
        setFocusedIndex(clampedIdx);
      }

      rafId = requestAnimationFrame(stepFrame);
    };

    rafId = requestAnimationFrame(stepFrame);
    return () => {
      cancelAnimationFrame(rafId);
      lastFrameRef.current = null;
    };
  }, [isActivelyRunning, speed, books.length, hasMoreBooks, reachedEnd]);

  // Bloquear scroll del body cuando algún modal propio esté abierto (evita doble scroll con el fondo)
  useEffect(() => {
    if (!detailBook && !showExpiredModal) return;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [detailBook, showExpiredModal]);

  const focusedBook = books[focusedIndex] || books[0] || null;

  // Dar like ("Me flechó") a un libro
  const handleLikeBook = async (book: FlechazosBook) => {
    if (remainingSeconds <= 0) {
      setIsPaused(true);
      setShowExpiredModal(true);
      return;
    }

    if (likingBookId) return;

    // Invitado: guardar en guest_pending_likes y abrir modal de "Posible primer match"
    if (!isAuthenticated) {
      try {
        const existingStr = localStorage.getItem('guest_pending_likes');
        const existing: string[] = existingStr ? JSON.parse(existingStr) : [];
        if (!existing.includes(book.id)) {
          existing.push(book.id);
          localStorage.setItem('guest_pending_likes', JSON.stringify(existing));
        }
      } catch {
        // ignorar
      }
      setLikedIds((prev) => new Set(prev).add(book.id));
      setGuestMatchedBook(book);
      setShowGuestMatchModal(true);
      return;
    }

    setLikingBookId(book.id);
    try {
      const response = await apiClient.post<any>(`/flechazos/like/${book.id}`);
      setLikedIds((prev) => new Set(prev).add(book.id));
      setDetailBook(null);

      if (response?.isMatch && response?.matchTransactionId) {
        setMatchedBook(book);
        setMatchTransactionId(response.matchTransactionId);
        setMatchOpen(true);
        queryClient.invalidateQueries({ queryKey: ['my-matches'] });
      } else {
        showTemporaryToast(`¡Te flechó "${book.title}"! Te avisaremos cuando haya match mutuo.`);
      }
    } catch (err: any) {
      if (err?.message?.includes('FlechazosTimeExpired') || err?.message?.includes('agotó')) {
        setRemainingSeconds(0);
        setIsPaused(true);
        setShowExpiredModal(true);
      } else {
        showTemporaryToast(err?.message || 'No se pudo registrar tu flechazo.');
      }
    } finally {
      setLikingBookId(null);
    }
  };

  return (
    <div className="flechazos-page-container">
      {/* Encabezado superior */}
      <div className="flechazos-top-bar">
        <button
          type="button"
          className="flechazos-back-btn"
          onClick={() => navigate('/')}
          aria-label="Volver a Descubrir"
        >
          <i className="fa-solid fa-arrow-left"></i>
          <span>Descubrir</span>
        </button>

        <div className="flechazos-timer-cluster">
          <div className={`flechazos-timer-pill ${remainingSeconds <= 30 ? 'is-low' : ''} ${isPaused ? 'is-paused' : ''}`}>
            <i className={`fa-regular ${isPaused ? 'fa-circle-pause' : 'fa-clock'}`}></i>
            <span>{formatTimer(remainingSeconds)}</span>
          </div>
          {isAuthenticated && (
            <button
              type="button"
              className="flechazos-buy-mini-btn"
              onClick={() => {
                setIsPaused(true);
                setShowBuyAddonModal(true);
              }}
              title={`Sumar 1 hora (+5 min extra) por $${priceFlechazos1h.toLocaleString('es-CL')}`}
            >
              <i className="fa-solid fa-plus"></i> 1h
            </button>
          )}
        </div>
      </div>

      {/* Título principal estilo flechazos1.jpeg */}
      <div className="flechazos-hero-header">
        <i className="fa-regular fa-heart flechazos-hero-heart"></i>
        <h1 className="flechazos-hero-title">
          Carrusel de
          <br />
          Flechazos
        </h1>
      </div>

      {toastMsg && (
        <div className="flechazos-toast">
          <i className="fa-solid fa-heart"></i> {toastMsg}
        </div>
      )}

      {loadingBooks ? (
        <div className="flechazos-loading">
          <div className="swipe-spinner" />
          <p>Preparando tu vitrina de libros...</p>
        </div>
      ) : errorMsg ? (
        <div className="flechazos-empty">
          <p>{errorMsg}</p>
        </div>
      ) : books.length === 0 ? (
        <div className="flechazos-empty">
          <i className="fa-solid fa-book-open"></i>
          <h3>No hay libros disponibles en este momento</h3>
          <p>Vuelve más tarde o actualiza tus preferencias de lectura.</p>
        </div>
      ) : (
        <>
          {/* Vitrina en movimiento lineal continuo */}
          <div ref={viewportRef} className="flechazos-carousel-viewport">
            <div ref={trackRef} className="flechazos-carousel-track">
              {books.map((book, idx) => {
                const isFocused = idx === focusedIndex;
                const isLiked = likedIds.has(book.id);

                return (
                  <div
                    key={book.id}
                    className={`flechazos-slide ${isFocused ? 'is-focused' : ''}`}
                  >
                    <button
                      type="button"
                      className="flechazos-cover-btn"
                      onClick={() => {
                        setFocusedIndex(idx);
                        focusedIndexRef.current = idx;
                        setDetailBook(book);
                      }}
                      aria-label={`Ver descripción y estado de ${book.title}`}
                    >
                      {book.imageUrl ? (
                        <img
                          src={getFileUrl(book.imageUrl)}
                          alt={book.title}
                          className="flechazos-cover-img"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400';
                          }}
                        />
                      ) : (
                        <div className="flechazos-cover-placeholder">
                          <i className="fa-solid fa-book"></i>
                        </div>
                      )}
                    </button>

                    <button
                      type="button"
                      className={`flechazos-heart-btn ${isFocused ? 'is-focused' : ''} ${isLiked ? 'is-liked' : ''}`}
                      onClick={() => handleLikeBook(book)}
                      disabled={likingBookId === book.id}
                      aria-label={`Dar like a ${book.title}`}
                      title="Me flechó este libro"
                    >
                      <i className={isLiked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}></i>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Flechas sutiles y leyenda */}
          <div className="flechazos-direction-arrows" aria-hidden="true">
            <i className="fa-solid fa-arrow-left-long"></i>
            <i className="fa-solid fa-arrow-left-long"></i>
            <i className="fa-solid fa-arrow-left-long"></i>
          </div>

          <p className="flechazos-tagline">
            Los libros pasan. Tú eliges cuál te enamora.
          </p>

          {/* Controles Pausar y Velocidad */}
          <div className="flechazos-controls-bar">
            <button
              type="button"
              className={`flechazos-control-pill ${isPaused ? 'is-active' : ''}`}
              onClick={() => {
                if (remainingSeconds <= 0) {
                  setShowExpiredModal(true);
                  return;
                }
                setIsPaused((prev) => !prev);
              }}
            >
              <i className={`fa-solid ${isPaused ? 'fa-play' : 'fa-pause'}`}></i>
              <span>{isPaused ? 'Reanudar' : 'Pausar'}</span>
            </button>

            <span className="flechazos-controls-divider" aria-hidden="true"></span>

            <div className="flechazos-speed-wrapper">
              <button
                type="button"
                className="flechazos-control-pill"
                onClick={() => setSpeedMenuOpen((prev) => !prev)}
                aria-expanded={speedMenuOpen}
              >
                <i className="fa-solid fa-gauge-high"></i>
                <span>Velocidad {speed}×</span>
                <i className={`fa-solid ${speedMenuOpen ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
              </button>

              {speedMenuOpen && (
                <div className="flechazos-speed-dropdown">
                  {SPEED_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`flechazos-speed-option ${speed === opt ? 'active' : ''}`}
                      onClick={() => {
                        setSpeed(opt);
                        setSpeedMenuOpen(false);
                      }}
                    >
                      {opt}× {opt === 0.5 ? '(Lento)' : opt === 1 ? '(Normal)' : opt === 1.5 ? '(Ágil)' : opt === 2 ? '(Rápido)' : '(Turbo)'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Tarjeta inferior del libro destacado */}
          {focusedBook && (
            <div className="flechazos-focus-card">
              <button
                type="button"
                className="flechazos-focus-thumb-btn"
                onClick={() => setDetailBook(focusedBook)}
                title="Toca para ver descripción y estado"
              >
                {focusedBook.imageUrl ? (
                  <img
                    src={getFileUrl(focusedBook.imageUrl)}
                    alt={focusedBook.title}
                    className="flechazos-focus-thumb"
                  />
                ) : (
                  <div className="flechazos-focus-thumb-placeholder">
                    <i className="fa-solid fa-book"></i>
                  </div>
                )}
              </button>

              <div className="flechazos-focus-info">
                <h2 className="flechazos-focus-title">{focusedBook.title}</h2>
                <p className="flechazos-focus-author">{focusedBook.author}</p>

                <div className="flechazos-focus-badges">
                  {focusedBook.isInternalStock !== false ? (
                    <span className="flechazos-instant-badge">
                      <i className="fa-solid fa-bolt"></i> Match instantáneo
                    </span>
                  ) : (
                    <span className="flechazos-p2p-badge">
                      <i className="fa-solid fa-handshake"></i> Match con lector
                    </span>
                  )}
                  <button
                    type="button"
                    className="flechazos-detail-link"
                    onClick={() => setDetailBook(focusedBook)}
                  >
                    Ver detalle
                  </button>
                </div>

                <button
                  type="button"
                  className="flechazos-like-cta"
                  onClick={() => handleLikeBook(focusedBook)}
                  disabled={likingBookId === focusedBook.id}
                >
                  <i className={likedIds.has(focusedBook.id) ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}></i>
                  <span>
                    {likingBookId === focusedBook.id
                      ? 'Registrando...'
                      : likedIds.has(focusedBook.id)
                      ? '¡Libro flechado!'
                      : 'Me flechó este libro'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal de descripción y estado al tocar una portada (pausa el reloj automáticamente) */}
      {detailBook &&
        createPortal(
          <div className="guest-limit-modal-overlay" onClick={() => setDetailBook(null)}>
            <div className="guest-limit-modal-card flechazos-detail-modal" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="guest-limit-close-btn"
                onClick={() => setDetailBook(null)}
                aria-label="Cerrar detalle"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>

              <div className="flechazos-detail-body">
                {detailBook.imageUrl && (
                  <img
                    src={getFileUrl(detailBook.imageUrl)}
                    alt={detailBook.title}
                    className="flechazos-detail-cover"
                  />
                )}
                <h3 className="flechazos-detail-title">{detailBook.title}</h3>
                <p className="flechazos-detail-author">{detailBook.author}</p>

                <div className="flechazos-detail-pills">
                  <span className="flechazos-detail-condition">Estado: {detailBook.condition}</span>
                  {detailBook.isInternalStock !== false ? (
                    <span className="flechazos-instant-badge">
                      <i className="fa-solid fa-bolt"></i> Match instantáneo
                    </span>
                  ) : (
                    <span className="flechazos-p2p-badge">
                      <i className="fa-solid fa-user"></i>{' '}
                      {detailBook.ownerUsername ? `@${detailBook.ownerUsername}` : 'Lector de la comunidad'}
                    </span>
                  )}
                </div>

                <p className="flechazos-detail-desc">
                  {detailBook.description || 'Sin descripción adicional disponible.'}
                </p>

                {detailBook.publicationDescription && (
                  <div className="flechazos-detail-note">
                    <i className="fa-solid fa-quote-left"></i> {detailBook.publicationDescription}
                  </div>
                )}

                <button
                  type="button"
                  className="flechazos-like-cta"
                  onClick={() => handleLikeBook(detailBook)}
                  disabled={likingBookId === detailBook.id}
                >
                  <i className="fa-regular fa-heart"></i>
                  <span>Me flechó este libro</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal cuando se agota el tiempo disponible */}
      {showExpiredModal &&
        createPortal(
          <div className="guest-limit-modal-overlay" onClick={() => setShowExpiredModal(false)}>
            <div className="guest-limit-modal-card flechazos-expired-modal" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="guest-limit-close-btn"
                onClick={() => setShowExpiredModal(false)}
                aria-label="Cerrar"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>

              <div className="guest-limit-modal-body">
                <div className="flechazos-expired-icon">
                  <i className="fa-solid fa-heart-pulse"></i>
                </div>
                <h3 className="guest-limit-title">Se acabó tu tiempo de Flechazos</h3>
                <p className="guest-limit-description">
                  {!isAuthenticated
                    ? 'Tus 3 minutos de prueba como invitado terminaron. Crea tu cuenta gratis o pásate a Premium para disfrutar hasta 2 horas al mes.'
                    : 'Agotaste tus minutos disponibles en el Carrusel de Flechazos. Activa 1 hora adicional de uso efectivo o súbete a Premium.'}
                </p>

                <div className="flechazos-expired-actions">
                  {isAuthenticated ? (
                    <>
                      <button
                        type="button"
                        className="flechazos-like-cta"
                        onClick={() => {
                          setShowExpiredModal(false);
                          setShowBuyAddonModal(true);
                        }}
                      >
                        <i className="fa-solid fa-bolt"></i>
                        <span>Flechazos 1 hora (${priceFlechazos1h.toLocaleString('es-CL')})</span>
                      </button>

                      {!user?.isPremium && (
                        <button
                          type="button"
                          className="flechazos-secondary-btn"
                          onClick={() => navigate('/planes')}
                        >
                          <i className="fa-solid fa-crown"></i>
                          <span>Ver Plan Premium (2 horas / mes)</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="flechazos-like-cta"
                      onClick={() => navigate('/auth')}
                    >
                      <i className="fa-solid fa-right-to-bracket"></i>
                      <span>Iniciar sesión o registrarme</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="flechazos-ghost-btn"
                    onClick={() => navigate('/')}
                  >
                    Volver a Descubrir
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal de Match Instantáneo (autenticado) */}
      <MatchModal
        isOpen={matchOpen}
        onClose={() => setMatchOpen(false)}
        book={matchedBook ? { ...matchedBook, description: matchedBook.description || '', imageUrl: matchedBook.imageUrl || '' } : null}
        matchTransactionId={matchTransactionId}
        onProceedToCheckout={(txId) => {
          navigate(`/transacciones?checkout=${txId}`);
          setMatchOpen(false);
        }}
      />

      {/* Modal de Posible Primer Match (invitado) */}
      <GuestMatchPremiumModal
        isOpen={showGuestMatchModal}
        onClose={() => setShowGuestMatchModal(false)}
        book={guestMatchedBook}
      />

      {/* Modal de compra Webpay Plus: Flechazos 1 hora ($3.990) */}
      <BuyAddonModal
        isOpen={showBuyAddonModal}
        onClose={() => setShowBuyAddonModal(false)}
        addonType="Flechazos1h"
        customPriceClp={priceFlechazos1h}
      />
    </div>
  );
};
