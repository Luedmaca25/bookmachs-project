import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getFileUrl } from '../../../lib/formatters';
import { BookConditionModal } from './BookConditionModal';
import { BookSpotlightControl, BookSpotlightOverlay } from './BookSpotlight';

export interface BookCardData {
  id: string;
  title: string;
  author: string;
  condition: string;
  description?: string;
  publicationDescription?: string;
  ownerProfileName?: string;
  ownerUsername?: string;
  imageUrl?: string;
  baseValue?: number;
  isInternalStock?: boolean;
  createdAt?: string;
  isFallbackCategory?: boolean;
  stockBadgeLabel?: string;
  stockBadgeIcon?: string;
  stockBadgeClass?: string;
  exchangeStatus?: 'Available' | 'InExchange' | 'Exchanged' | 'Reserved' | string;
}

interface BookCardProps {
  book: BookCardData;
  isNewlyArrived?: boolean;
  className?: string;
  style?: React.CSSProperties;
  isDragging?: boolean;
  dragOffset?: { x: number; y: number };
  swipeDirection?: 'left' | 'right' | null;
  onReserve?: (id: string, title: string) => void;
  showReserveButton?: boolean;
  onInterest?: (id: string, title: string) => void;
  showInterestButton?: boolean;
  showUndoButton?: boolean;
  canUndo?: boolean;
  onUndo?: () => void;
  onOpenZoom?: () => void;
  onOpenFlechazos?: () => void;
  onOpenBookRain?: () => void;
  showSoundControl?: boolean;
  isSoundEnabled?: boolean;
  onToggleSound?: () => void;
  showSpotlightControl?: boolean;
  allowCollapseInfo?: boolean;
  isPremium?: boolean;
  isMatchAnimation?: boolean;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  onTouchEnd?: () => void;
  onMouseDown?: (e: React.MouseEvent) => void;
  onMouseMove?: (e: React.MouseEvent) => void;
  onMouseUp?: () => void;
  onMouseLeave?: () => void;
}

export const BookCard: React.FC<BookCardProps> = ({
  book,
  isNewlyArrived,
  className = '',
  style,
  isDragging = false,
  dragOffset = { x: 0, y: 0 },
  swipeDirection = null,
  onReserve,
  showReserveButton = false,
  onInterest,
  showInterestButton = true,
  showUndoButton = false,
  canUndo = false,
  onUndo,
  onOpenZoom,
  onOpenFlechazos,
  onOpenBookRain,
  showSoundControl = false,
  isSoundEnabled = false,
  onToggleSound,
  showSpotlightControl = false,
  allowCollapseInfo = false,
  isPremium = false,
  isMatchAnimation = false,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onMouseDown,
  onMouseMove,
  onMouseUp,
  onMouseLeave,
}) => {
  const navigate = useNavigate();
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [hasMoreText, setHasMoreText] = useState(false);
  const [isConditionModalOpen, setIsConditionModalOpen] = useState(false);
  const [isInfoCollapsed, setIsInfoCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bookmachs_card_info_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const descRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!allowCollapseInfo) return;
    try {
      localStorage.setItem('bookmachs_card_info_collapsed', String(isInfoCollapsed));
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [allowCollapseInfo, isInfoCollapsed]);

  // Estado del foco reflector con dimmer (inicia apagado por defecto)
  const [spotlightOn, setSpotlightOn] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('bookmachs_spotlight_pref');
      if (saved) {
        const parsed = JSON.parse(saved);
        return Boolean(parsed.isOn);
      }
    } catch {
      // Ignorar errores de almacenamiento
    }
    return false;
  });
  const [spotlightIntensity, setSpotlightIntensity] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('bookmachs_spotlight_pref');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.intensity === 'number') {
          return Math.min(100, Math.max(0, parsed.intensity));
        }
      }
    } catch {
      // Ignorar errores de almacenamiento
    }
    return 75;
  });
  const [isDimmerOpen, setIsDimmerOpen] = useState(false);

  useEffect(() => {
    if (!showSpotlightControl) return;
    try {
      localStorage.setItem(
        'bookmachs_spotlight_pref',
        JSON.stringify({ isOn: spotlightOn, intensity: spotlightIntensity })
      );
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [showSpotlightControl, spotlightOn, spotlightIntensity]);

  // Al cambiar de libro, cerrar el popover del dimmer y contraer sinopsis expandida (manteniendo el estado de colapso de la card)
  useEffect(() => {
    setIsDescriptionExpanded(false);
    setIsDimmerOpen(false);
  }, [book.id]);

  useEffect(() => {
    if (isDragging && isDimmerOpen) {
      setIsDimmerOpen(false);
    }
  }, [isDragging, isDimmerOpen]);

  const handleToggleSpotlightPower = () => {
    setSpotlightOn((prev) => {
      const nextOn = !prev;
      if (nextOn && spotlightIntensity === 0) {
        setSpotlightIntensity(75);
      }
      return nextOn;
    });
  };

  const handleChangeSpotlightIntensity = (nextIntensity: number) => {
    const clamped = Math.min(100, Math.max(0, nextIntensity));
    setSpotlightIntensity(clamped);
    setSpotlightOn(clamped > 0);
  };

  // Verificar si la descripción realmente excede las 2 líneas visibles
  useEffect(() => {
    if (!book.description) {
      setHasMoreText(false);
      return;
    }

    const checkOverflow = () => {
      const el = descRef.current;
      const pubTooLong = Boolean(book.publicationDescription && book.publicationDescription.length > 90);
      if (!el) {
        setHasMoreText(pubTooLong);
        return;
      }

      // Solo evaluamos el desborde cuando está en estado colapsado (2 líneas)
      if (!isDescriptionExpanded) {
        const isClamped = el.scrollHeight > el.clientHeight + 1;
        setHasMoreText(isClamped || pubTooLong);
      }
    };

    checkOverflow();
    const frameId = requestAnimationFrame(checkOverflow);
    const timeoutId = setTimeout(checkOverflow, 100);

    const el = descRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        checkOverflow();
      });
      observer.observe(el);
    }

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      if (observer) observer.disconnect();
    };
  }, [book.id, book.description, isDescriptionExpanded]);

  const isSwipedRight = className.includes('swiped-right') || swipeDirection === 'right';
  const isSwipedLeft = className.includes('swiped-left') || swipeDirection === 'left';
  const isBlurred = className.includes('blurred-card');

  // Cálculo dinámico de opacidad de los sellos durante el arrastre o confirmación
  const likeOpacity = !isMatchAnimation && isSwipedRight
    ? 1 
    : !isMatchAnimation && isDragging && dragOffset.x > 20 
      ? Math.min(1, (dragOffset.x - 20) / 60) 
      : 0;

  const nopeOpacity = isSwipedLeft 
    ? 1 
    : isDragging && dragOffset.x < -20 
      ? Math.min(1, (Math.abs(dragOffset.x) - 20) / 60) 
      : 0;

  // La card exterior se mantiene fija sin clases de swipe que la muevan o desvanezcan
  const cleanClassName = className.replace(/swiped-right|swiped-left/g, '').trim();
  const containerClassName = `book-swipe-card ${cleanClassName} ${isBlurred ? 'blurred-card' : ''} ${allowCollapseInfo && isInfoCollapsed ? 'info-collapsed' : ''}`;
  const imageSwipeClassName = `swipe-card-img ${isSwipedRight ? 'swiped-right' : ''} ${isSwipedLeft ? 'swiped-left' : ''}`;

  return (
    <div
      className={containerClassName}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseLeave}
    >
      {/* Botón de Retroceder al libro anterior (Arriba a la derecha) */}
      {showUndoButton && onUndo && (
        <button
          type="button"
          className={`swipe-undo-btn ${!canUndo ? 'disabled' : ''} ${!isPremium ? 'premium-feature-btn' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            if (canUndo) onUndo();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title={
            !canUndo
              ? "No hay libro anterior"
              : !isPremium
              ? "Función Premium: Retroceder al libro anterior"
              : "Retroceder al libro anterior"
          }
          disabled={!canUndo}
        >
          <i className="fa-solid fa-rotate-left"></i>
          {!isPremium && (
            <span className="undo-crown-badge" title="Beneficio Exclusivo Premium">
              <i className="fa-solid fa-crown"></i>
            </span>
          )}
        </button>
      )}

      {isNewlyArrived && (
        <span className="new-arrival-badge">
          <i className="fa-solid fa-star star-gold"></i> Recién Llegado
        </span>
      )}

      {/* Botón flotante para ampliar portada (Visible en esquina superior derecha) */}
      {onOpenZoom && (
        <button
          type="button"
          className={`image-zoom-trigger-btn ${!showUndoButton || !onUndo ? 'no-undo' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenZoom();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title="Ampliar portada e inspeccionar detalles"
          aria-label="Ampliar portada"
        >
          <i className="fa-solid fa-magnifying-glass-plus"></i>
        </button>
      )}

      {/* Botón circular de foco + dimmer desplegable al clic */}
      {showSpotlightControl && (
        <BookSpotlightControl
          isOn={spotlightOn}
          intensity={spotlightIntensity}
          isDimmerOpen={isDimmerOpen}
          onToggleDimmerOpen={() => setIsDimmerOpen((prev) => !prev)}
          onCloseDimmer={() => setIsDimmerOpen(false)}
          onTogglePower={handleToggleSpotlightPower}
          onChangeIntensity={handleChangeSpotlightIntensity}
          positionClass={!onOpenZoom ? 'no-zoom' : !showUndoButton || !onUndo ? 'no-undo' : ''}
        />
      )}

      {/* Botón circular flotante para activar Carrusel de Flechazos (debajo del foco) */}
      {onOpenFlechazos && (
        <button
          type="button"
          className="carousel-trigger-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpenFlechazos();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title="Activar Carrusel de Flechazos"
          aria-label="Activar Carrusel de Flechazos"
        >
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3L4 8h16L12 3z" />
            <path d="M12 8v10" />
            <path d="M6 18h12" />
            <rect x="6" y="10.5" width="4" height="5" rx="0.8" />
            <rect x="14" y="10.5" width="4" height="5" rx="0.8" />
          </svg>
        </button>
      )}

      {/* Botón circular flotante en el lado izquierdo para activar/desactivar sonido de match */}
      {showSoundControl && onToggleSound && (
        <button
          type="button"
          className={`sound-toggle-btn ${isSoundEnabled ? 'is-enabled' : 'is-muted'}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSound();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title={isSoundEnabled ? 'Silenciar sonido de match' : 'Activar sonido de match'}
          aria-label={isSoundEnabled ? 'Silenciar sonido de match' : 'Activar sonido de match'}
          aria-pressed={isSoundEnabled}
        >
          <i className={`fa-solid ${isSoundEnabled ? 'fa-volume-high' : 'fa-volume-xmark'}`} aria-hidden="true"></i>
        </button>
      )}

      {/* Botón circular flotante para activar Lluvia de Libros (debajo del carrusel) */}
      {onOpenBookRain && (
        <button
          type="button"
          className="rain-trigger-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpenBookRain();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title="Jugar Lluvia de Libros"
          aria-label="Jugar Lluvia de Libros"
        >
          <i className="fa-solid fa-cloud-rain" aria-hidden="true"></i>
        </button>
      )}

      <div className="book-card-image-placeholder">
        {/* Simulación de foco reflector esquinado y haz de luz */}
        {showSpotlightControl && (
          <BookSpotlightOverlay isOn={spotlightOn} intensity={spotlightIntensity} />
        )}
        {/* Sellos dinámicos estilo Tinder circulares (Corazón 💚 / Equis ❌) */}
        <div
          className="swipe-stamp stamp-like"
          style={{
            opacity: likeOpacity,
            transform: `translateY(-50%) scale(${likeOpacity > 0 ? 1 : 0.8})`,
          }}
        >
          <i className="fa-solid fa-heart"></i>
        </div>

        <div
          className="swipe-stamp stamp-nope"
          style={{
            opacity: nopeOpacity,
            transform: `translateY(-50%) scale(${nopeOpacity > 0 ? 1 : 0.8})`,
          }}
        >
          <i className="fa-solid fa-xmark"></i>
        </div>

        {/* Celebración de Match: Sello ¡Match! con aura pulsante y lluvia ascendente de corazones verdes */}
        {isMatchAnimation && (
          <div className="match-celebration-container">
            <div className="match-aura-pulse"></div>

            <div className="match-floating-particles">
              <span className="floating-heart heart-1"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-heart heart-2"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-heart heart-3"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-heart heart-4"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-heart heart-5"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-heart heart-6"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-heart heart-7"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-heart heart-8"><i className="fa-solid fa-heart"></i></span>
              <span className="floating-sparkle sparkle-1"><i className="fa-solid fa-star"></i></span>
              <span className="floating-sparkle sparkle-2"><i className="fa-solid fa-star"></i></span>
            </div>

            <div className="swipe-stamp stamp-match">
              <i className="fa-solid fa-heart match-stamp-heart"></i>
              <span>¡Match!</span>
              <i className="fa-solid fa-heart match-stamp-heart"></i>
            </div>
          </div>
        )}
        {book.imageUrl ? (
          <img
            key={book.id}
            src={getFileUrl(book.imageUrl)}
            alt={book.title}
            className={imageSwipeClassName}
            style={style}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400';
            }}
          />
        ) : (
          <div
            key={book.id}
            className={`book-fallback-icon-wrapper ${imageSwipeClassName}`}
            style={style}
          >
            <span className="book-fallback-icon">
              <i className="fa-solid fa-book"></i>
            </span>
          </div>
        )}
      </div>

      <div className={`book-card-floating-wrapper ${allowCollapseInfo && isInfoCollapsed ? 'is-collapsed' : ''}`}>
        <div className={`book-card-info ${allowCollapseInfo ? 'has-collapse-btn' : ''}`}>
          {allowCollapseInfo && !isInfoCollapsed && (
            <button
              type="button"
              className="book-card-collapse-btn"
              onClick={(e) => {
                e.stopPropagation();
                setIsInfoCollapsed(true);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              aria-label="Ocultar información del libro"
              title="Ocultar información para ver portada completa"
            >
              <i className="fa-solid fa-chevron-down"></i>
            </button>
          )}

          {/* {book.isFallbackCategory && (
            <div className="fallback-category-badge">
              <i className="fa-solid fa-compass"></i> Recomendación de otra sección (Has completado tus preferencias)
            </div>
          )} */}

          <h3>{book.title || 'Descubre Libros'}</h3>
          <span className="book-author">Autor: {book.author || 'Desconocido'}</span>

          {!book.isInternalStock && (book.ownerProfileName || book.ownerUsername) && (
            <button
              type="button"
              className="book-card-owner-link"
              onClick={(e) => {
                e.stopPropagation();
                const target = book.ownerUsername || book.ownerProfileName;
                if (target) {
                  navigate(`/perfil/${encodeURIComponent(target)}`);
                }
              }}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              title="Visitar perfil del lector"
            >
              <i className="fa-solid fa-user"></i>
              <span>Publicado por</span>
              {book.ownerProfileName && <strong>{book.ownerProfileName}</strong>}
              {book.ownerUsername && <span className="book-card-owner-handle">@{book.ownerUsername}</span>}
            </button>
          )}

          <p
            ref={descRef}
            className={`book-desc ${isDescriptionExpanded ? 'expanded' : ''}`}
          >
            {book.description || 'Encuentra tu próximo match.'}
          </p>

          {book.publicationDescription && (
            <div
              style={{
                marginTop: '6px',
                padding: '6px 10px',
                borderRadius: '8px',
                background: 'rgba(182, 255, 0, 0.08)',
                borderLeft: '3px solid var(--neon, #B6FF00)',
                fontSize: '0.8rem',
                color: 'var(--text-primary)',
                lineHeight: 1.35,
                maxHeight: isDescriptionExpanded ? 'none' : '3.2em',
                overflow: 'hidden',
              }}
            >
              <i className="fa-solid fa-quote-left" style={{ marginRight: '6px', opacity: 0.7 }}></i>
              {book.publicationDescription}
            </div>
          )}

          <div className="book-card-info-bottom-row">
            {hasMoreText && (
              <button
                type="button"
                className="see-more-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsDescriptionExpanded(!isDescriptionExpanded);
                }}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
              >
                {isDescriptionExpanded ? (
                  <>
                    Ver menos <i className="fa-solid fa-chevron-up"></i>
                  </>
                ) : (
                  <>
                    Ver más <i className="fa-solid fa-chevron-down"></i>
                  </>
                )}
              </button>
            )}

            <div className="book-bottom-badges-container">
              {book.condition && (
                <button
                  type="button"
                  className="book-condition-badge-btn book-condition-circle-badge"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsConditionModalOpen(true);
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  title={`Estado: ${book.condition} (Presiona para ver guía de estados)`}
                  aria-label={`Estado: ${book.condition}`}
                >
                  {/* <i className="fa-solid fa-circle-info"></i> */}
                  <span>Estado: {book.condition}</span>
                </button>
              )}

              <div className="book-source-bottom-badge">
                {book.stockBadgeLabel ? (
                  <span className={`stock-pill-badge ${book.stockBadgeClass || 'internal'}`}>
                    {book.stockBadgeIcon && <i className={book.stockBadgeIcon}></i>} {book.stockBadgeLabel}
                  </span>
                ) : book.isInternalStock !== false ? (
                  <span className="stock-pill-badge internal">Stock: Interno</span>
                ) : (
                  <span className="stock-pill-badge user">Stock: Externo</span>
                )}
              </div>
            </div>
          </div>

          {((showInterestButton && onInterest) || (showReserveButton && onReserve)) && (
            <div className="catalog-card-footer">
              <div className="catalog-actions-row">
                {showInterestButton && onInterest && (
                  <button
                    type="button"
                    className="catalog-interest-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInterest(book.id, book.title);
                    }}
                  >
                    Me Interesa <i className="fa-solid fa-heart"></i>
                  </button>
                )}
                {showReserveButton && onReserve && (
                  <button
                    type="button"
                    className="catalog-reserve-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onReserve(book.id, book.title);
                    }}
                  >
                    <span>Reservar</span>
                    {!isPremium && (
                      <span className="canva-crown-badge-inline" title="Función Premium">
                        <i className="fa-solid fa-crown"></i>
                      </span>
                    )}
                    <i className="fa-solid fa-lock"></i>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {allowCollapseInfo && isInfoCollapsed && (
        <button
          type="button"
          className="book-card-expand-btn"
          onClick={(e) => {
            e.stopPropagation();
            setIsInfoCollapsed(false);
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          aria-label="Mostrar información del libro"
          title="Mostrar información del libro"
        >
          <i className="fa-solid fa-chevron-up"></i>
        </button>
      )}

      <BookConditionModal
        isOpen={isConditionModalOpen}
        onClose={() => setIsConditionModalOpen(false)}
        currentCondition={book.condition}
      />
    </div>
  );
};
