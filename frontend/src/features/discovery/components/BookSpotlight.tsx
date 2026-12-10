import React, { useEffect, useRef } from 'react';

interface BookSpotlightOverlayProps {
  isOn: boolean;
  intensity: number; // 0 a 100
}

/**
 * Foco reflector esquinado en la parte superior izquierda de la BookCard
 * (naranjo encendido / negro apagado) + haz de luz cálido regulable por dimmer.
 */
export const BookSpotlightOverlay: React.FC<BookSpotlightOverlayProps> = ({
  isOn,
  intensity,
}) => {
  const effectiveLevel = isOn && intensity > 0 ? Math.min(100, Math.max(0, intensity)) / 100 : 0;
  const isLit = effectiveLevel > 0;
  const isHighIntensity = isLit && intensity >= 50;

  return (
    <div
      className={`spotlight-stage-layer ${isHighIntensity ? 'is-lit is-lit-high' : isLit ? 'is-lit is-lit-low' : 'is-off'}`}
      style={{ '--spotlight-level': effectiveLevel } as React.CSSProperties}
      aria-hidden="true"
    >
      {/* Viñeta ambiental sutil que realza el efecto de luz cálida cuando está encendido */}
      <div className="spotlight-vignette-overlay" />

      {/* Cono de luz diagonal proyectado desde la esquina superior izquierda hacia el libro */}
      <div className="spotlight-beam-overlay" />

      {/* Foco reflector SVG esquinado para no tapar la portada */}
      <div className="spotlight-lamp-wrapper">
        <svg
          className="spotlight-lamp-svg"
          viewBox="0 0 80 80"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="lampBodyOn" x1="12" y1="14" x2="54" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FB923C" />
              <stop offset="50%" stopColor="#F97316" />
              <stop offset="100%" stopColor="#C2410C" />
            </linearGradient>
            <linearGradient id="lampBodyOff" x1="12" y1="14" x2="54" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#3F3F46" />
              <stop offset="55%" stopColor="#18181B" />
              <stop offset="100%" stopColor="#09090B" />
            </linearGradient>
            <radialGradient id="lampLensOn" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="55%" stopColor="#FEF08A" />
              <stop offset="100%" stopColor="#F59E0B" />
            </radialGradient>
            <radialGradient id="lampLensOff" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#52525B" />
              <stop offset="100%" stopColor="#27272A" />
            </radialGradient>
          </defs>

          {/* Soporte superior tipo riel/gancho */}
          <path
            d="M20 0 L20 14 M13 10 C13 6, 27 6, 27 10 L27 22"
            stroke={isHighIntensity ? '#9A3412' : '#18181B'}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Cuerpo cilíndrico del foco inclinado hacia el centro del libro */}
          <g transform="rotate(38 30 30)">
            {/* Parte trasera redondeada */}
            <rect
              x="12"
              y="18"
              width="28"
              height="24"
              rx="8"
              fill={isHighIntensity ? 'url(#lampBodyOn)' : 'url(#lampBodyOff)'}
              stroke={isHighIntensity ? '#9A3412' : '#09090B'}
              strokeWidth="1.5"
            />
            {/* Aleta / visera frontal */}
            <path
              d="M35 17 L49 14 L49 46 L35 43 Z"
              fill={isHighIntensity ? 'url(#lampBodyOn)' : 'url(#lampBodyOff)'}
              stroke={isHighIntensity ? '#9A3412' : '#09090B'}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            {/* Tornillo pivote lateral */}
            <circle cx="24" cy="30" r="3" fill={isHighIntensity ? '#7C2D12' : '#3F3F46'} />
            {/* Lente emisora (encendida siempre que isLit, incluso con carcasa negra < 50%) */}
            <ellipse
              cx="49"
              cy="30"
              rx="4.2"
              ry="14.5"
              fill={isLit ? 'url(#lampLensOn)' : 'url(#lampLensOff)'}
              stroke={isHighIntensity ? '#EA580C' : isLit ? '#F59E0B' : '#27272A'}
              strokeWidth="1.2"
            />
          </g>
        </svg>
      </div>
    </div>
  );
};

interface BookSpotlightControlProps {
  isOn: boolean;
  intensity: number;
  isDimmerOpen: boolean;
  onToggleDimmerOpen: () => void;
  onCloseDimmer: () => void;
  onTogglePower: () => void;
  onChangeIntensity: (nextIntensity: number) => void;
  positionClass?: string;
}

/**
 * Botón circular flotante de luz (naranjo encendido / negro apagado).
 * El control dimmer aparece únicamente al hacer clic y se oculta al cerrar o tocar fuera.
 */
export const BookSpotlightControl: React.FC<BookSpotlightControlProps> = ({
  isOn,
  intensity,
  isDimmerOpen,
  onToggleDimmerOpen,
  onCloseDimmer,
  onTogglePower,
  onChangeIntensity,
  positionClass = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const isLit = isOn && intensity > 0;
  const isLowIntensity = isLit && intensity < 50;
  const isHighIntensity = isLit && intensity >= 50;
  const powerStateClass = isHighIntensity ? 'is-on' : isLowIntensity ? 'is-low' : 'is-off';

  useEffect(() => {
    if (!isDimmerOpen) return;

    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        onCloseDimmer();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isDimmerOpen, onCloseDimmer]);

  const stopDrag = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleStep = (delta: number) => {
    const base = isOn ? intensity : 0;
    const next = Math.min(100, Math.max(0, base + delta));
    onChangeIntensity(next);
  };

  return (
    <div
      ref={containerRef}
      className={`spotlight-control-anchor ${positionClass}`}
      onMouseDown={stopDrag}
      onTouchStart={stopDrag}
      onTouchMove={stopDrag}
      onClick={stopDrag}
    >
      <button
        type="button"
        className={`spotlight-trigger-btn ${powerStateClass} ${isDimmerOpen ? 'is-open' : ''}`}
        onClick={onToggleDimmerOpen}
        aria-label={isLit ? 'Ajustar luz del foco (encendida)' : 'Encender o ajustar luz del foco (apagada)'}
        aria-expanded={isDimmerOpen}
        title={isLit ? `Foco encendido (${intensity}%) - Clic para ajustar dimmer` : 'Foco apagado - Clic para encender'}
      >
        <i className={isLit ? 'fa-solid fa-lightbulb' : 'fa-regular fa-lightbulb'}></i>
      </button>

      {isDimmerOpen && (
        <div className={`spotlight-dimmer-popover ${powerStateClass}`} role="dialog" aria-label="Control de intensidad del foco">
          <div className="spotlight-dimmer-header">
            <button
              type="button"
              className={`spotlight-power-pill ${powerStateClass}`}
              onClick={onTogglePower}
            >
              <i className="fa-solid fa-power-off"></i>
              <span>{isLit ? 'Encendido' : 'Apagado'}</span>
            </button>
            <span className="spotlight-dimmer-percent">{isLit ? `${intensity}%` : '0%'}</span>
          </div>

          <div className="spotlight-dimmer-slider-row">
            <button
              type="button"
              className="spotlight-step-btn"
              onClick={() => handleStep(-15)}
              aria-label="Disminuir intensidad"
              title="Bajar luz"
            >
              <i className="fa-solid fa-minus"></i>
            </button>

            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={isOn ? intensity : 0}
              onChange={(e) => onChangeIntensity(Number(e.target.value))}
              className="spotlight-dimmer-range"
              aria-label="Intensidad de la luz"
            />

            <button
              type="button"
              className="spotlight-step-btn"
              onClick={() => handleStep(15)}
              aria-label="Aumentar intensidad"
              title="Subir luz"
            >
              <i className="fa-solid fa-plus"></i>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
