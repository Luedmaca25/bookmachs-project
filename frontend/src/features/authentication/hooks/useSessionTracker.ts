import { useEffect, useRef } from 'react';

const BASE_URL = import.meta.env.VITE_API_URL || '/api';
const HEARTBEAT_INTERVAL_MS = 30_000;
const MIN_PING_GAP_MS = 5_000;

/**
 * Envía heartbeats periódicos mientras la pestaña está visible para registrar
 * último acceso, duración activa de cada sesión y sesiones (umbral de 30 min en backend).
 */
export function useSessionTracker(isAuthenticated: boolean) {
  const lastPingAtRef = useRef<number>(0);

  useEffect(() => {
    if (!isAuthenticated) return;

    const sendHeartbeat = (useKeepalive: boolean = false, force: boolean = false) => {
      const token = localStorage.getItem('token');
      if (!token) return;

      const now = Date.now();
      if (!force && now - lastPingAtRef.current < MIN_PING_GAP_MS) {
        return;
      }
      lastPingAtRef.current = now;

      fetch(`${BASE_URL}/users/session-heartbeat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        keepalive: useKeepalive,
      }).catch(() => {
        // Telemetría silenciosa: no interrumpir la experiencia del usuario si hay corte temporal
      });
    };

    // Ping inicial al montar autenticado
    if (document.visibilityState === 'visible') {
      sendHeartbeat(false, true);
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat(false, false);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat(false, false);
      } else if (document.visibilityState === 'hidden') {
        sendHeartbeat(true, true);
      }
    };

    const handlePageHide = () => {
      sendHeartbeat(true, true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [isAuthenticated]);
}
