import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { apiClient } from '../../lib/apiClient';
import { getFileUrl } from '../../lib/formatters';
import { useAuthStore } from '../authentication/store/authStore';
import { GuestMatchPremiumModal } from './components/GuestMatchPremiumModal';
import { BuyAddonModal } from '../subscriptions/components/BuyAddonModal';

interface RainBook {
  id: string;
  title: string;
  author: string;
  condition: string;
  description?: string;
  imageUrl?: string;
  isInternalStock?: boolean;
  category?: string;
}

interface FallingBookItem {
  instanceId: number;
  book: RainBook;
  lane: number; // 0..3
  xPercent: number; // 12..88
  yPx: number;
  speedPxPerSec: number;
  tiltDeg: number;
}

interface LluviaStatus {
  isPremium: boolean;
  subscriptionPlan: string;
  monthlyQuotaSeconds: number;
  monthlySecondsConsumed: number;
  monthlyRemainingSeconds: number;
  bonusSecondsRemaining: number;
  totalRemainingSeconds: number;
  timeExpired: boolean;
  priceLluviaLibros1h: number;
}

interface MasterTagOption {
  id: number;
  name: string;
  isActive: boolean;
}

const GUEST_QUOTA_SECONDS = 180; // 3 minutos independientes para invitados
const GUEST_STORAGE_KEY = 'guest_lluvia_seconds_consumed';
const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;
const LANE_POSITIONS = [14, 38, 62, 86]; // 4 carriles espaciados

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

export const BookRainGamePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuthStore();

  // Pool de libros y categorías
  const [bookPool, setBookPool] = useState<RainBook[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('');

  // Estado del juego
  const [fallingBooks, setFallingBooks] = useState<FallingBookItem[]>([]);
  const [bagXPercent, setBagXPercent] = useState<number>(50);
  const [hasMovedBag, setHasMovedBag] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [caughtBooks, setCaughtBooks] = useState<RainBook[]>([]);
  const [lastCaughtBook, setLastCaughtBook] = useState<RainBook | null>(null);
  const [showMatchBurst, setShowMatchBurst] = useState<boolean>(false);

  // Dropdowns y modales
  const [openDropdown, setOpenDropdown] = useState<'category' | 'speed' | null>(null);
  const [showBagModal, setShowBagModal] = useState<boolean>(false);
  const [showExpiredModal, setShowExpiredModal] = useState<boolean>(false);
  const [showBuyAddonModal, setShowBuyAddonModal] = useState<boolean>(false);
  const [showGuestMatchModal, setShowGuestMatchModal] = useState<boolean>(false);
  const [guestMatchedBook, setGuestMatchedBook] = useState<RainBook | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Tiempo independiente de Lluvia de Libros
  const [remainingSeconds, setRemainingSeconds] = useState<number>(GUEST_QUOTA_SECONDS);
  const [priceLluvia1h, setPriceLluvia1h] = useState<number>(3990);
  const [statusLoaded, setStatusLoaded] = useState<boolean>(false);

  // Refs para bucle 60fps sin re-renders innecesarios
  const stageRef = useRef<HTMLDivElement>(null);
  const bagXRef = useRef<number>(50);
  const isPointerDownRef = useRef<boolean>(false);
  const poolIndexRef = useRef<number>(0);
  const instanceCounterRef = useRef<number>(1);
  const lastSpawnAtRef = useRef<number>(0);
  const lastFrameAtRef = useRef<number | null>(null);
  const lastLaneRef = useRef<number>(-1);
  const fallingRef = useRef<FallingBookItem[]>([]);
  const caughtIdsRef = useRef<Set<string>>(new Set());
  const unsyncedSecondsRef = useRef<number>(0);
  const matchBurstTimerRef = useRef<number | null>(null);
  const pressedKeysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const preloadedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const readyImageUrlsRef = useRef<Set<string>>(new Set());

  const preloadSingleImage = useCallback((resolvedUrl: string): Promise<void> => {
    if (!resolvedUrl || readyImageUrlsRef.current.has(resolvedUrl)) {
      return Promise.resolve();
    }
    const existing = preloadedImagesRef.current.get(resolvedUrl);
    if (existing && existing.complete) {
      readyImageUrlsRef.current.add(resolvedUrl);
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      const markReady = () => {
        readyImageUrlsRef.current.add(resolvedUrl);
        resolve();
      };
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(markReady).catch(markReady);
        } else {
          markReady();
        }
      };
      img.onerror = markReady;
      img.src = resolvedUrl;
      preloadedImagesRef.current.set(resolvedUrl, img);
    });
  }, []);

  const showTemporaryToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3500);
  }, []);

  // Cargar categorías literarias activas
  useEffect(() => {
    apiClient
      .get<MasterTagOption[]>('/masterpreferencetags')
      .then((tags) => {
        if (Array.isArray(tags)) {
          const activeNames = tags
            .filter((t) => t.isActive && t.name)
            .map((t) => t.name.trim())
            .filter((name) => !name.toLowerCase().includes('pack') && !name.toLowerCase().includes('gift'));
          setCategories(activeNames);
        }
      })
      .catch(() => {
        // Silencioso
      });
  }, []);

  // Cargar estado de cuota independiente de Lluvia de Libros
  const loadStatus = useCallback(async () => {
    if (isAuthenticated && user) {
      try {
        const st = await apiClient.get<LluviaStatus>('/lluvia/status');
        setRemainingSeconds(st.totalRemainingSeconds);
        setPriceLluvia1h(st.priceLluviaLibros1h || 3990);
        if (st.timeExpired) {
          setIsPaused(true);
          setShowExpiredModal(true);
        }
      } catch (err) {
        console.error('Error al cargar estado de Lluvia de Libros:', err);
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

  // Confirmar pago Webpay Plus si vuelve de comprar LluviaLibros1h
  useEffect(() => {
    const tokenWs = searchParams.get('token_ws');
    if (!tokenWs) return;

    const confirmPayment = async () => {
      try {
        const res = await apiClient.post<any>(`/addons/webpay-confirm?token_ws=${encodeURIComponent(tokenWs)}`, {
          token: tokenWs,
        });
        if (res?.success) {
          showTemporaryToast('¡Listo! Se acreditó 1 hora (+5 min extra) en Lluvia de Libros.');
          setShowExpiredModal(false);
          setIsPaused(false);
          await loadStatus();
        }
      } catch (err: any) {
        showTemporaryToast(err?.message || 'No se pudo confirmar el pago.');
      } finally {
        setSearchParams({}, { replace: true });
      }
    };

    confirmPayment();
  }, [searchParams, setSearchParams, loadStatus, showTemporaryToast]);

  // Cargar feed de libros (por categoría seleccionada o preferencias + fallback)
  useEffect(() => {
    let active = true;
    const fetchFeed = async () => {
      setLoadingFeed(true);
      try {
        const query = selectedCategory
          ? `/lluvia/feed?category=${encodeURIComponent(selectedCategory)}&limit=50`
          : '/lluvia/feed?limit=50';
        const data = await apiClient.get<RainBook[]>(query);
        if (active) {
          const list = Array.isArray(data) ? data : [];
          setBookPool(list);
          poolIndexRef.current = 0;
          fallingRef.current = [];
          setFallingBooks([]);
          lastSpawnAtRef.current = 0;

          // Precargar y decodificar portadas antes de iniciar la caída
          const uniqueUrls = Array.from(
            new Set(
              list
                .map((b) => (b.imageUrl ? getFileUrl(b.imageUrl) : ''))
                .filter((u): u is string => Boolean(u))
            )
          );

          if (uniqueUrls.length > 0) {
            const initialBatch = uniqueUrls.slice(0, 8);
            const restUrls = uniqueUrls.slice(8);

            // Esperar a que las primeras portadas estén decodificadas (máx 1.8s para no bloquear en redes lentas)
            await Promise.race([
              Promise.all(initialBatch.map((u) => preloadSingleImage(u))),
              new Promise<void>((resolve) => window.setTimeout(resolve, 1800)),
            ]);

            // Precargar el resto en segundo plano con concurrencia controlada (6 a la vez)
            if (active && restUrls.length > 0) {
              let cursor = 0;
              const runWorker = async () => {
                while (active && cursor < restUrls.length) {
                  const nextUrl = restUrls[cursor++];
                  await preloadSingleImage(nextUrl);
                }
              };
              const workerCount = Math.min(6, restUrls.length);
              for (let w = 0; w < workerCount; w++) {
                void runWorker();
              }
            }
          }
        }
      } catch (err) {
        console.error('Error al cargar libros para Lluvia de Libros:', err);
      } finally {
        if (active) setLoadingFeed(false);
      }
    };

    fetchFeed();
    loadStatus();
    return () => {
      active = false;
    };
  }, [selectedCategory, isAuthenticated, loadStatus, preloadSingleImage]);

  // Enviar ticks de tiempo efectivo al backend (solo para Lluvia de Libros)
  const flushTicksToServer = useCallback(async () => {
    if (!isAuthenticated || !user) return;
    const toSend = unsyncedSecondsRef.current;
    if (toSend <= 0) return;
    unsyncedSecondsRef.current = 0;

    try {
      const updated = await apiClient.post<LluviaStatus>('/lluvia/tick', {
        elapsedSeconds: Math.min(15, toSend),
      });
      setRemainingSeconds(updated.totalRemainingSeconds);
      if (updated.timeExpired) {
        setIsPaused(true);
        setShowExpiredModal(true);
      }
    } catch {
      // silencioso
    }
  }, [isAuthenticated, user]);

  // ¿El minijuego y el reloj deben estar corriendo?
  const isPlaying =
    statusLoaded &&
    !loadingFeed &&
    bookPool.length > 0 &&
    !isPaused &&
    !showBagModal &&
    !showExpiredModal &&
    !showBuyAddonModal &&
    !showGuestMatchModal &&
    remainingSeconds > 0;

  // Temporizador independiente (se pausa al pausar o abrir la Bolsa)
  useEffect(() => {
    if (!isPlaying) {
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
  }, [isPlaying, isAuthenticated, flushTicksToServer]);

  // Registrar libro atrapado en la Bolsa y en el backend (sin pausar el juego)
  const handleBookCaught = useCallback(
    (book: RainBook) => {
      setLastCaughtBook(book);
      setShowMatchBurst(true);
      if (matchBurstTimerRef.current) {
        window.clearTimeout(matchBurstTimerRef.current);
      }
      matchBurstTimerRef.current = window.setTimeout(() => {
        setShowMatchBurst(false);
      }, 1350);

      if (caughtIdsRef.current.has(book.id)) return;
      caughtIdsRef.current.add(book.id);
      setCaughtBooks((prev) => [book, ...prev]);

      if (!isAuthenticated) {
        try {
          const existingStr = localStorage.getItem('guest_pending_likes');
          const existing: string[] = existingStr ? JSON.parse(existingStr) : [];
          if (!existing.includes(book.id)) {
            existing.push(book.id);
            localStorage.setItem('guest_pending_likes', JSON.stringify(existing));
          }
          setGuestMatchedBook(book);
        } catch {
          // ignorar
        }
        return;
      }

      apiClient
        .post<any>(`/lluvia/catch/${book.id}`)
        .then(() => {
          queryClient.invalidateQueries({ queryKey: ['my-matches'] });
        })
        .catch((err: any) => {
          if (err?.message?.includes('LluviaTimeExpired')) {
            setRemainingSeconds(0);
            setIsPaused(true);
            setShowExpiredModal(true);
          }
        });
    },
    [isAuthenticated, queryClient]
  );

  // Control por teclado (flechas izquierda/derecha)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        pressedKeysRef.current.left = true;
        setHasMovedBag(true);
      } else if (e.key === 'ArrowRight') {
        pressedKeysRef.current.right = true;
        setHasMovedBag(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') pressedKeysRef.current.left = false;
      if (e.key === 'ArrowRight') pressedKeysRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Bucle principal 60fps: caída de libros, spawn y colisión con la bolsa
  useEffect(() => {
    if (!isPlaying || bookPool.length === 0) {
      lastFrameAtRef.current = null;
      return;
    }

    let rafId = 0;

    const tickFrame = (nowMs: number) => {
      if (lastFrameAtRef.current === null) {
        lastFrameAtRef.current = nowMs;
      }
      const dt = Math.min(0.06, (nowMs - lastFrameAtRef.current) / 1000);
      lastFrameAtRef.current = nowMs;

      // Movimiento por teclado
      if (pressedKeysRef.current.left) {
        bagXRef.current = Math.max(11, bagXRef.current - 72 * dt);
        setBagXPercent(bagXRef.current);
      } else if (pressedKeysRef.current.right) {
        bagXRef.current = Math.min(89, bagXRef.current + 72 * dt);
        setBagXPercent(bagXRef.current);
      }

      const stageHeight = stageRef.current?.clientHeight || 460;
      const stageWidth = stageRef.current?.clientWidth || 360;
      const catchLineTop = stageHeight - 135;
      const catchLineBottom = stageHeight - 52;
      const bagHalfWidthPercent = Math.max(11, (62 / stageWidth) * 100);

      // Spawn periódico de libros según velocidad
      const spawnIntervalMs = Math.max(520, 1150 / speed);
      if (nowMs - lastSpawnAtRef.current >= spawnIntervalMs && fallingRef.current.length < 7) {
        // Elegir un carril diferente al último para evitar solapamientos
        const availableLanes = [0, 1, 2, 3].filter((l) => l !== lastLaneRef.current);
        const lane = availableLanes[Math.floor(Math.random() * availableLanes.length)];
        lastLaneRef.current = lane;

        // Priorizar libros no atrapados cuya portada ya esté decodificada en memoria
        let selectedBook: RainBook | null = null;
        for (let tries = 0; tries < bookPool.length; tries++) {
          const candidate = bookPool[poolIndexRef.current % bookPool.length];
          poolIndexRef.current = (poolIndexRef.current + 1) % bookPool.length;
          const resolvedUrl = candidate.imageUrl ? getFileUrl(candidate.imageUrl) : '';
          const isImageReady = !resolvedUrl || readyImageUrlsRef.current.has(resolvedUrl);
          if (!caughtIdsRef.current.has(candidate.id) && isImageReady) {
            selectedBook = candidate;
            break;
          }
        }
        // Fallback si aún no hay suficientes imágenes decodificadas
        if (!selectedBook) {
          for (let tries = 0; tries < bookPool.length; tries++) {
            const candidate = bookPool[poolIndexRef.current % bookPool.length];
            poolIndexRef.current = (poolIndexRef.current + 1) % bookPool.length;
            if (!caughtIdsRef.current.has(candidate.id)) {
              selectedBook = candidate;
              break;
            }
          }
        }
        if (!selectedBook) {
          selectedBook = bookPool[poolIndexRef.current % bookPool.length];
          poolIndexRef.current = (poolIndexRef.current + 1) % bookPool.length;
        }

        const jitter = (Math.random() - 0.5) * 6;
        const newItem: FallingBookItem = {
          instanceId: instanceCounterRef.current++,
          book: selectedBook,
          lane,
          xPercent: Math.min(88, Math.max(12, LANE_POSITIONS[lane] + jitter)),
          yPx: -95,
          speedPxPerSec: (105 + Math.random() * 45) * speed,
          tiltDeg: (Math.random() - 0.5) * 8,
        };
        fallingRef.current = [...fallingRef.current, newItem];
        lastSpawnAtRef.current = nowMs;
      }

      // Actualizar posiciones y evaluar colisiones con la bolsa
      const nextItems: FallingBookItem[] = [];
      for (const item of fallingRef.current) {
        const nextY = item.yPx + item.speedPxPerSec * dt;
        const bookBottomY = nextY + 92;

        const isVerticallyInBag = bookBottomY >= catchLineTop && nextY <= catchLineBottom;
        const isHorizontallyInBag = Math.abs(item.xPercent - bagXRef.current) <= bagHalfWidthPercent;

        if (isVerticallyInBag && isHorizontallyInBag) {
          handleBookCaught(item.book);
          continue; // Atrapado
        }

        if (nextY > stageHeight + 40) {
          continue; // Cayó sin atraparse (no se descarta en BD)
        }

        nextItems.push({ ...item, yPx: nextY });
      }

      fallingRef.current = nextItems;
      setFallingBooks(nextItems);

      rafId = requestAnimationFrame(tickFrame);
    };

    rafId = requestAnimationFrame(tickFrame);
    return () => {
      cancelAnimationFrame(rafId);
      lastFrameAtRef.current = null;
    };
  }, [isPlaying, bookPool, speed, handleBookCaught]);

  // Manejadores táctiles y de mouse para deslizar la bolsa
  const updateBagFromClientX = (clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const rawPct = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(89, Math.max(11, rawPct));
    bagXRef.current = clamped;
    setBagXPercent(clamped);
    if (!hasMovedBag) setHasMovedBag(true);
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPlaying) return;
    isPointerDownRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateBagFromClientX(e.clientX);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPlaying) return;
    if (isPointerDownRef.current || e.pointerType === 'mouse') {
      updateBagFromClientX(e.clientX);
    }
  };

  const handleStagePointerUp = () => {
    isPointerDownRef.current = false;
  };

  return (
    <div className="rain-game-page">
      {/* Barra superior: volver, reloj independiente, pausa/stop y +1h */}
      <div className="rain-top-bar">
        <button type="button" className="flechazos-back-btn" onClick={() => navigate('/')}>
          <i className="fa-solid fa-arrow-left"></i>
          <span>Descubrir</span>
        </button>

        <div className="flechazos-timer-cluster">
          <div className={`flechazos-timer-pill ${remainingSeconds <= 30 ? 'is-low' : ''} ${isPaused ? 'is-paused' : ''}`}>
            <i className={`fa-regular ${isPaused ? 'fa-circle-pause' : 'fa-clock'}`}></i>
            <span>{formatTimer(remainingSeconds)}</span>
          </div>

          <button
            type="button"
            className={`rain-pause-btn ${isPaused ? 'is-paused' : ''}`}
            onClick={() => {
              if (remainingSeconds <= 0) {
                setShowExpiredModal(true);
                return;
              }
              setIsPaused((prev) => !prev);
            }}
            aria-label={isPaused ? 'Reanudar lluvia' : 'Pausar lluvia'}
            title={isPaused ? 'Reanudar' : 'Pausar / Stop'}
          >
            <i className={`fa-solid ${isPaused ? 'fa-play' : 'fa-pause'}`}></i>
          </button>

          {isAuthenticated && (
            <button
              type="button"
              className="flechazos-buy-mini-btn"
              onClick={() => {
                setIsPaused(true);
                setShowBuyAddonModal(true);
              }}
              title={`Sumar 1 hora (+5 min extra) en Lluvia de Libros por $${priceLluvia1h.toLocaleString('es-CL')}`}
            >
              <i className="fa-solid fa-plus"></i> 1h
            </button>
          )}
        </div>
      </div>

      {/* Encabezado estilo lluvia-de-libros-1.jpeg */}
      <div className="rain-hero-header">
        <h1 className="rain-hero-title">Lluvia de libros</h1>
        <p className="rain-hero-subtitle">Atrapa el libro que te gusta y haz match</p>
      </div>

      {toastMsg && (
        <div className="flechazos-toast">
          <i className="fa-solid fa-bag-shopping"></i> {toastMsg}
        </div>
      )}

      {/* Escenario interactivo de caída */}
      <div
        ref={stageRef}
        className={`rain-stage ${isPaused ? 'is-paused' : ''}`}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
      >
        {loadingFeed ? (
          <div className="rain-stage-overlay-msg">
            <div className="swipe-spinner" />
            <p>Preparando lluvia de libros...</p>
          </div>
        ) : bookPool.length === 0 ? (
          <div className="rain-stage-overlay-msg">
            <i className="fa-solid fa-book-open"></i>
            <p>No hay libros disponibles en esta categoría por ahora.</p>
          </div>
        ) : (
          <>
            {/* Libros cayendo */}
            {fallingBooks.map((item) => (
              <div
                key={item.instanceId}
                className="rain-falling-book"
                style={{
                  left: `${item.xPercent}%`,
                  transform: `translate3d(-50%, ${item.yPx}px, 0) rotate(${item.tiltDeg}deg)`,
                }}
              >
                <div className="rain-motion-lines" aria-hidden="true">
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
                <div className="rain-book-cover-frame">
                  {item.book.imageUrl ? (
                    <img
                      src={getFileUrl(item.book.imageUrl)}
                      alt={item.book.title}
                      className="rain-book-cover-img"
                      loading="eager"
                      decoding="sync"
                      draggable={false}
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=300';
                      }}
                    />
                  ) : (
                    <div className="rain-book-cover-fallback">
                      <i className="fa-solid fa-book"></i>
                    </div>
                  )}
                </div>
                <i className="fa-solid fa-arrow-down rain-book-arrow" aria-hidden="true"></i>
              </div>
            ))}

            {/* Celebración ¡Match! estilo lluvia-de-libros-2.jpeg */}
            {showMatchBurst && (
              <div className="rain-match-burst" aria-live="polite">
                <div className="rain-match-particles" aria-hidden="true">
                  <i className="fa-solid fa-heart rain-p-heart p1"></i>
                  <i className="fa-solid fa-star rain-p-star p2"></i>
                  <i className="fa-solid fa-heart rain-p-heart p3"></i>
                  <i className="fa-solid fa-star rain-p-star p4"></i>
                </div>
                <div className="rain-match-banner">
                  <i className="fa-solid fa-heart"></i>
                  <span>¡Match!</span>
                  <i className="fa-solid fa-heart"></i>
                </div>
              </div>
            )}

            {/* Bolsa kraft IntercambiaLibros.cl deslizable */}
            <div
              className="rain-bag-actor"
              style={{ left: `${bagXPercent}%` }}
            >
              {lastCaughtBook && (
                <div className="rain-bag-peek-book">
                  {lastCaughtBook.imageUrl ? (
                    <img src={getFileUrl(lastCaughtBook.imageUrl)} alt={lastCaughtBook.title} draggable={false} />
                  ) : (
                    <i className="fa-solid fa-book"></i>
                  )}
                </div>
              )}

              <div className="rain-bag-visual">
                <i className="fa-solid fa-arrow-left rain-bag-side-arrow left" aria-hidden="true"></i>
                <div className="rain-kraft-bag">
                  <div className="rain-kraft-handles" aria-hidden="true">
                    <span></span>
                    <span></span>
                  </div>
                  <div className="rain-kraft-logo">
                    <i className="fa-solid fa-heart"></i>
                  </div>
                  <span className="rain-kraft-brand">IntercambiaLibros.cl</span>
                </div>
                <i className="fa-solid fa-arrow-right rain-bag-side-arrow right" aria-hidden="true"></i>
              </div>
            </div>

            {/* Indicación inferior */}
            {!hasMovedBag && !isPaused && (
              <div className="rain-drag-hint">
                <i className="fa-solid fa-left-right"></i>
                <span>Desliza la bolsa para atrapar</span>
              </div>
            )}

            {isPaused && remainingSeconds > 0 && !showBagModal && !showBuyAddonModal && (
              <div className="rain-paused-overlay">
                <button
                  type="button"
                  className="flechazos-like-cta rain-resume-btn"
                  onClick={() => setIsPaused(false)}
                >
                  <i className="fa-solid fa-play"></i>
                  <span>Reanudar Lluvia</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Barra inferior de 3 píldoras: Categorías literarias | Bolsa | Velocidad */}
      <div className="rain-bottom-controls">
        {/* 1. Categorías literarias */}
        <div className="rain-pill-dropdown-wrap">
          <button
            type="button"
            className={`rain-control-pill ${selectedCategory ? 'has-selection' : ''}`}
            onClick={() => setOpenDropdown((prev) => (prev === 'category' ? null : 'category'))}
          >
            <i className="fa-solid fa-book-open rain-pill-icon"></i>
            <span className="rain-pill-text">
              {selectedCategory || 'Categorías literarias'}
            </span>
            <i className="fa-solid fa-chevron-down rain-pill-chevron"></i>
          </button>

          {openDropdown === 'category' && (
            <div className="rain-dropdown-menu rain-dropdown-categories">
              <button
                type="button"
                className={`rain-dropdown-item ${selectedCategory === '' ? 'active' : ''}`}
                onClick={() => {
                  setSelectedCategory('');
                  setOpenDropdown(null);
                }}
              >
                Mis preferencias (Todas)
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`rain-dropdown-item ${selectedCategory === cat ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedCategory(cat);
                    setOpenDropdown(null);
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 2. Bolsa */}
        <button
          type="button"
          className={`rain-control-pill ${caughtBooks.length > 0 ? 'has-selection' : ''}`}
          onClick={() => {
            setOpenDropdown(null);
            setShowBagModal(true);
          }}
        >
          <i className="fa-solid fa-bag-shopping rain-pill-icon"></i>
          <span>Bolsa</span>
          {caughtBooks.length > 0 && (
            <span className="rain-bag-count-badge">{caughtBooks.length}</span>
          )}
          <i className="fa-solid fa-chevron-down rain-pill-chevron"></i>
        </button>

        {/* 3. Velocidad */}
        <div className="rain-pill-dropdown-wrap">
          <button
            type="button"
            className="rain-control-pill"
            onClick={() => setOpenDropdown((prev) => (prev === 'speed' ? null : 'speed'))}
          >
            <i className="fa-solid fa-gauge-high rain-pill-icon"></i>
            <span>Velocidad: ×{speed}</span>
            <i className="fa-solid fa-chevron-down rain-pill-chevron"></i>
          </button>

          {openDropdown === 'speed' && (
            <div className="rain-dropdown-menu rain-dropdown-right">
              {SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className={`rain-dropdown-item ${speed === opt ? 'active' : ''}`}
                  onClick={() => {
                    setSpeed(opt);
                    setOpenDropdown(null);
                  }}
                >
                  ×{opt} {opt === 0.5 ? '(Suave)' : opt === 1 ? '(Normal)' : opt === 1.5 ? '(Ágil)' : '(Rápido)'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal de la Bolsa (libros atrapados en la partida) */}
      {showBagModal &&
        createPortal(
          <div className="guest-limit-modal-overlay" onClick={() => setShowBagModal(false)}>
            <div className="guest-limit-modal-card rain-bag-modal" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="guest-limit-close-btn"
                onClick={() => setShowBagModal(false)}
                aria-label="Cerrar bolsa"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>

              <div className="rain-bag-modal-body">
                <h3 className="rain-bag-modal-title">
                  <i className="fa-solid fa-bag-shopping"></i> Tu Bolsa ({caughtBooks.length})
                </h3>

                {caughtBooks.length === 0 ? (
                  <p className="rain-bag-empty-text">
                    Aún no has atrapado libros. ¡Desliza la bolsa bajo los títulos que te interesen!
                  </p>
                ) : (
                  <div className="rain-bag-list">
                    {caughtBooks.map((b) => (
                      <div key={b.id} className="rain-bag-item">
                        {b.imageUrl ? (
                          <img src={getFileUrl(b.imageUrl)} alt={b.title} className="rain-bag-item-img" />
                        ) : (
                          <div className="rain-bag-item-placeholder">
                            <i className="fa-solid fa-book"></i>
                          </div>
                        )}
                        <div className="rain-bag-item-info">
                          <strong>{b.title}</strong>
                          <span>{b.author}</span>
                          <small>
                            {b.isInternalStock !== false ? '⚡ Match instantáneo' : '🤝 Match con lector'} · {b.condition}
                          </small>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="rain-bag-modal-actions">
                  {caughtBooks.length > 0 && (
                    <button
                      type="button"
                      className="flechazos-like-cta"
                      onClick={() => {
                        setShowBagModal(false);
                        if (!isAuthenticated) {
                          setGuestMatchedBook(caughtBooks[0]);
                          setShowGuestMatchModal(true);
                        } else {
                          navigate('/transacciones');
                        }
                      }}
                    >
                      <i className="fa-solid fa-handshake"></i>
                      <span>{isAuthenticated ? 'Ver mis Matches' : 'Guardar mis Matches'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="flechazos-secondary-btn"
                    onClick={() => setShowBagModal(false)}
                  >
                    Seguir atrapando
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal de tiempo agotado (independiente de Flechazos) */}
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
                <div className="rain-expired-icon">
                  <i className="fa-solid fa-cloud-rain"></i>
                </div>
                <h3 className="guest-limit-title">Se acabó tu tiempo de Lluvia de Libros</h3>
                <p className="guest-limit-description">
                  {caughtBooks.length > 0
                    ? `¡Atrapaste ${caughtBooks.length} ${caughtBooks.length === 1 ? 'libro' : 'libros'} en tu bolsa! `
                    : ''}
                  {!isAuthenticated
                    ? 'Tus 3 minutos de prueba como invitado terminaron. Crea tu cuenta gratis o pásate a Premium para disfrutar 2 horas al mes.'
                    : 'Agotaste tus minutos disponibles en Lluvia de Libros. Activa 1 hora adicional de uso efectivo o súbete a Premium.'}
                </p>

                <div className="flechazos-expired-actions">
                  {caughtBooks.length > 0 && isAuthenticated && (
                    <button
                      type="button"
                      className="flechazos-secondary-btn"
                      onClick={() => navigate('/transacciones')}
                    >
                      <i className="fa-solid fa-bag-shopping"></i>
                      <span>Ver mis {caughtBooks.length} libros atrapados</span>
                    </button>
                  )}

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
                        <span>Lluvia de Libros 1 hora (${priceLluvia1h.toLocaleString('es-CL')})</span>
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

      {/* Modal de Posible Primer Match (invitado) */}
      <GuestMatchPremiumModal
        isOpen={showGuestMatchModal}
        onClose={() => setShowGuestMatchModal(false)}
        book={guestMatchedBook}
      />

      {/* Modal de compra Webpay Plus: Lluvia de Libros 1 hora ($3.990) */}
      <BuyAddonModal
        isOpen={showBuyAddonModal}
        onClose={() => setShowBuyAddonModal(false)}
        addonType="LluviaLibros1h"
        customPriceClp={priceLluvia1h}
      />
    </div>
  );
};
