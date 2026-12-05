import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../../features/authentication/store/authStore';
import { useSessionTracker } from '../../features/authentication/hooks/useSessionTracker';
import { GlobalPremiumModal } from '../../features/subscriptions/components/GlobalPremiumModal';
import { StepByStepTutorialModal } from '../../features/discovery/components/StepByStepTutorialModal';
import { apiClient } from '../../lib/apiClient';

export const MainLayout: React.FC = () => {
  const { user, isAuthenticated, login, logout } = useAuthStore();
  useSessionTracker(Boolean(isAuthenticated && user));
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const [premiumModalInfo, setPremiumModalInfo] = useState<{ featureName?: string; icon?: string } | null>(null);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);

  useEffect(() => {
    const handleOpenTutorial = () => setIsTutorialOpen(true);
    window.addEventListener('open-tutorial', handleOpenTutorial);
    return () => window.removeEventListener('open-tutorial', handleOpenTutorial);
  }, []);
  const location = useLocation();

  // Consulta de matches para verificar si el usuario tiene matches pendientes de confirmar/pagar
  const { data: myMatches } = useQuery<any[]>({
    queryKey: ['my-matches', user?.id],
    queryFn: () => apiClient.get<any[]>('/transactions/my-matches'),
    enabled: Boolean(isAuthenticated && user),
    staleTime: 30000,
    refetchInterval: 60000,
  });

  const hasPendingMatches = Boolean(
    isAuthenticated &&
    user &&
    myMatches &&
    myMatches.some(
      (m) =>
        m.paymentStatus?.toLowerCase() === 'pending' &&
        m.isAvailable !== false &&
        m.logisticsStatus?.toLowerCase() !== 'cancelled' &&
        m.logisticsStatus?.toLowerCase() !== 'expired'
    )
  );

  const needsOnboarding = isAuthenticated && (
    !user?.pais || 
    !user?.documentoIdentidad || 
    (!user?.preferences || user.preferences.length === 0)
  );

  const isSwipeActive = location.pathname === '/' && !needsOnboarding;

  // Navega a /auth forzando el modo login incluso si ya estamos en esa ruta
  const handleGoToLogin = () => {
    setMobileMenuOpen(false);
    navigate('/auth', { state: { forceLogin: Date.now() } });
  };

  const handleOpenPremiumModal = (featureName: string, icon: string) => {
    setPremiumModalInfo({ featureName, icon });
    setPremiumModalOpen(true);
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token && !user) {
      apiClient.get<any>('/auth/me')
        .then((profile) => {
          login(profile, token);
        })
        .catch((err) => {
          console.error('Error al restaurar la sesión:', err);
          logout();
        });
    }
  }, [user, login, logout]);

  // Sincronizar automáticamente los me gusta acumulados como invitado al iniciar sesión
  useEffect(() => {
    if (isAuthenticated) {
      const pendingLikesStr = localStorage.getItem('guest_pending_likes');
      if (pendingLikesStr) {
        try {
          const pendingLikes: string[] = JSON.parse(pendingLikesStr);
          if (Array.isArray(pendingLikes) && pendingLikes.length > 0) {
            apiClient.post('/books/sync-guest-likes', pendingLikes)
              .then(() => {
                localStorage.removeItem('guest_pending_likes');
                localStorage.removeItem('guest_swipes_count');
              })
              .catch((err) => console.error('Error al sincronizar me gusta de invitado:', err));
          } else {
            localStorage.removeItem('guest_pending_likes');
            localStorage.removeItem('guest_swipes_count');
          }
        } catch (e) {
          localStorage.removeItem('guest_pending_likes');
          localStorage.removeItem('guest_swipes_count');
        }
      }
    }
  }, [isAuthenticated]);

  // Bloquear el scroll de html y body cuando el Offcanvas está activo
  useEffect(() => {
    if (mobileMenuOpen) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    } else {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }

    return () => {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  // Desactivar la restauración automática del scroll del navegador para controlar el scroll en SPA
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  // Restablecer el scroll al inicio (0, 0) cada vez que cambia de pantalla o parámetros de búsqueda
  useEffect(() => {
    if (location.hash) {
      const target = document.querySelector(location.hash);
      if (target) {
        target.scrollIntoView();
        return;
      }
    }

    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;

      const appMain = document.querySelector('.app-main');
      if (appMain) {
        appMain.scrollTop = 0;
      }

      const appContainer = document.querySelector('.app-container');
      if (appContainer) {
        appContainer.scrollTop = 0;
      }
    };

    resetScroll();
    const animId = requestAnimationFrame(resetScroll);
    return () => cancelAnimationFrame(animId);
  }, [location.pathname, location.search]);

  // Cerrar menú offcanvas al cambiar de ruta
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="header-logo">
          <Link to="/" className="header-logo-link">
            <img src="/logo-intercambialibros.png" alt="Intercambialibros" className="brand-logo-img" />
          </Link>
        </div>

        {/* MENÚ DESKTOP (Pantallas > 768px) */}
        <nav className="app-nav desktop-nav">
          <button
            type="button"
            className="header-tutorial-pill-btn desktop-tutorial-pill"
            onClick={() => setIsTutorialOpen(true)}
            aria-label="Ver cómo funciona"
            title="Ver cómo funciona"
          >
            <i className="fa-regular fa-circle-play tutorial-play-icon"></i>
            <div className="tutorial-pill-text">
              <span>Ver cómo</span>
              <span>funciona</span>
            </div>
          </button>

          <Link to="/" className="nav-link">Descubrir</Link>
          
          {isAuthenticated && user && (
            <>
              <Link 
                to="/catalogo" 
                className="nav-link"
                onClick={(e) => {
                  if (!user?.isPremium) {
                    e.preventDefault();
                    handleOpenPremiumModal('el Catálogo Avanzado', 'fa-solid fa-book');
                  }
                }}
              >
                Catálogo
                {!user?.isPremium && (
                  <span className="canva-crown-badge-inline" title="Función Premium">
                    <i className="fa-solid fa-crown"></i>
                  </span>
                )}
              </Link>
              <Link to="/libreta" className="nav-link">Tu libreta</Link>
              <Link to="/transacciones" className="nav-link">
                Matches
                {hasPendingMatches && (
                  <span className="desktop-nav-time-badge" title="Tienes matches pendientes">
                    <img src="/icons/icon-time.png" alt="Alerta pendiente" className="desktop-nav-time-img" />
                  </span>
                )}
              </Link>
            </>
          )}
          
          <Link to="/planes" className="nav-link">Planes</Link>
          
          {isAuthenticated && user && (
            <>
              <Link to="/social" className="nav-link">Impacto</Link>
              {user.role === 'Admin' && (
                <Link to="/admin" className="nav-link">Configuración</Link>
              )}
              <Link to="/ayuda" className="nav-link">Ayuda</Link>
            </>
          )}
          
          {isAuthenticated && user ? (
            <div className="user-nav-container">
              <Link to="/auth" className="nav-link user-profile-link">
                Mi perfil
              </Link>
              <button 
                onClick={logout} 
                className="nav-link logout-button-nav"
              >
                Salir
              </button>
            </div>
          ) : (
            <button onClick={handleGoToLogin} className="nav-link login-button">Ingresar</button>
          )}
        </nav>

        {/* ACCIONES MÓVIL: PERFIL Y MENÚ HAMBURGUESA */}
        <div className="header-mobile-actions">
          <button
            type="button"
            className="header-tutorial-pill-btn"
            onClick={() => setIsTutorialOpen(true)}
            aria-label="Ver cómo funciona"
            title="Ver cómo funciona"
          >
            <i className="fa-regular fa-circle-play tutorial-play-icon"></i>
            <div className="tutorial-pill-text">
              <span>Ver cómo</span>
              <span>funciona</span>
            </div>
          </button>
          <button
            className={`mobile-profile-btn ${location.pathname === '/auth' ? 'active' : ''}`}
            aria-label="Mi perfil"
            title="Mi perfil"
            onClick={handleGoToLogin}
          >
            <i className="fa-solid fa-user"></i>
          </button>
          <button 
            className="mobile-hamburger-btn"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menú de navegación"
          >
            <i className="fa-solid fa-bars"></i>
          </button>
        </div>
      </header>

      {/* OVERLAY & PANEL OFFCANVAS MÓVIL (ESTILO BOOTSTRAP 5 - FUERA DEL HEADER PARA COBRIR 100% DE LA PANTALLA) */}
      {mobileMenuOpen && (
        <div className="offcanvas-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <div className="offcanvas-panel" onClick={(e) => e.stopPropagation()}>
            <div className="offcanvas-header">
              <Link to="/" className="header-logo-link" onClick={() => setMobileMenuOpen(false)}>
                <img src="/logo-intercambialibros.png" alt="Intercambialibros" className="brand-logo-img" />
              </Link>
              <button className="offcanvas-close-btn" onClick={() => setMobileMenuOpen(false)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="offcanvas-body">
              <button
                type="button"
                className="offcanvas-link offcanvas-tutorial-link"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setIsTutorialOpen(true);
                }}
              >
                <i className="fa-regular fa-circle-play"></i> ¿Cómo funciona?
              </button>

              <Link to="/" className="offcanvas-link" onClick={() => setMobileMenuOpen(false)}>
                <i className="fa-solid fa-fire"></i> Descubrir
              </Link>

              {isAuthenticated && user && (
                <>
                  <Link 
                    to="/catalogo" 
                    className="offcanvas-link"
                    onClick={(e) => {
                      setMobileMenuOpen(false);
                      if (!user?.isPremium) {
                        e.preventDefault();
                        handleOpenPremiumModal('el Catálogo Avanzado', 'fa-solid fa-book');
                      }
                    }}
                  >
                    <i className="fa-solid fa-book"></i>Catálogo
                    {!user?.isPremium && (
                      <span className="canva-crown-badge-inline" title="Función Premium">
                        <i className="fa-solid fa-crown"></i>
                      </span>
                    )}
                  </Link>
                  <Link to="/libreta" className="offcanvas-link" onClick={() => setMobileMenuOpen(false)}>
                    <i className="fa-solid fa-book-bookmark"></i> Tu libreta
                  </Link>
                  <Link to="/transacciones" className="offcanvas-link" onClick={() => setMobileMenuOpen(false)}>
                    <i className="fa-solid fa-handshake"></i> Matches
                    {hasPendingMatches && (
                      <span className="offcanvas-time-badge" title="Tienes matches pendientes">
                        <img src="/icons/icon-time.png" alt="Alerta pendiente" className="offcanvas-time-img" />
                      </span>
                    )}
                  </Link>
                </>
              )}

              <Link to="/planes" className="offcanvas-link" onClick={() => setMobileMenuOpen(false)}>
                <i className="fa-solid fa-tags"></i> Planes
              </Link>

              {isAuthenticated && user && (
                <>
                  <Link to="/social" className="offcanvas-link" onClick={() => setMobileMenuOpen(false)}>
                    <i className="fa-solid fa-earth-americas"></i> Impacto
                  </Link>
                  {user.role === 'Admin' && (
                    <Link to="/admin" className="offcanvas-link" onClick={() => setMobileMenuOpen(false)}>
                      <i className="fa-solid fa-sliders"></i> Configuración
                    </Link>
                  )}
                  <Link to="/ayuda" className="offcanvas-link" onClick={() => setMobileMenuOpen(false)}>
                    <i className="fa-solid fa-shield-halved"></i> Ayuda y soporte
                  </Link>
                </>
              )}

              {/* <div className="offcanvas-divider" /> */}

              {isAuthenticated && user ? (
                <div className="offcanvas-user-actions">
                  <Link to="/auth" className="offcanvas-user-info" onClick={() => setMobileMenuOpen(false)}>
                    Mi perfil
                  </Link>
                  <button 
                    onClick={() => {
                      logout();
                      setMobileMenuOpen(false);
                    }} 
                    className="offcanvas-logout-btn"
                  >
                    <i className="fa-solid fa-right-from-bracket"></i> Cerrar Sesión
                  </button>
                </div>
              ) : (
                <button
                  className="offcanvas-login-btn"
                  onClick={handleGoToLogin}
                >
                  <i className="fa-solid fa-right-to-bracket"></i> Ingresar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <main className={`app-main ${isSwipeActive ? 'swipe-main-active' : ''}`}>
        <Outlet />
      </main>

      {location.pathname !== '/auth' && !needsOnboarding && (
        <footer className="app-footer">
          <div className="footer-links-row">
            {isAuthenticated && user && (
              <>
                <Link to="/ayuda" className="footer-link">Ayuda y Seguridad</Link>
                <span className="footer-sep">•</span>
              </>
            )}
            <Link to="/planes" className="footer-link">Planes Premium</Link>
            {isAuthenticated && user && (
              <>
                <span className="footer-sep">•</span>
                <Link to="/ayuda?v=community_rules" className="footer-link">Normas de la Comunidad</Link>
              </>
            )}
          </div>
          {/* <p>&copy; {new Date().getFullYear()} Intercambialibros - Red Social Cultural y Ambiental. Todos los derechos reservados.</p> */}
        </footer>
      )}

      {/* BARRA DE NAVEGACIÓN INFERIOR ESTILO FLOATING PILL (5 OPCIONES) */}
      {location.pathname !== '/auth' && !needsOnboarding && <nav className="mobile-bottom-nav" aria-label="Navegación inferior">
        <Link 
          to="/catalogo" 
          className={`bottom-nav-item ${location.pathname === '/catalogo' ? 'active' : ''}`}
          onClick={(e) => {
            if (!user?.isPremium) {
              e.preventDefault();
              handleOpenPremiumModal('la Búsqueda y el Catálogo', 'fa-solid fa-magnifying-glass');
            }
          }}
        >
          <div className="bottom-nav-icon-wrapper">
            <img
              src={location.pathname === '/catalogo' ? '/icons/icon-buscar-verde.png' : '/icons/icon-buscar.png'}
              alt="Buscar"
              className="bottom-nav-icon-img"
            />
            {!user?.isPremium && (
              <span className="pill-nav-crown-badge" title="Función Premium">
                <i className="fa-solid fa-crown"></i>
              </span>
            )}
          </div>
          <span className="nav-label">Buscar</span>
        </Link>

        <Link 
          to="/" 
          className={`bottom-nav-item ${location.pathname === '/' ? 'active' : ''}`}
        >
          <div className="bottom-nav-icon-wrapper">
            <img
              src={location.pathname === '/' ? '/icons/icon-descrubrir-verde.png' : '/icons/icon-descrubrir.png'}
              alt="Descubrir"
              className="bottom-nav-icon-img"
            />
          </div>
          <span className="nav-label">Descubre</span>
        </Link>

        <Link 
          to={isAuthenticated ? "/libreta?tab=offered&add=true" : "/auth"} 
          onClick={() => {
            if (location.pathname === '/libreta') {
              window.dispatchEvent(new CustomEvent('scroll-to-add-book'));
            }
          }}
          className={`bottom-nav-item upload-highlight ${location.pathname === '/libreta' && location.search.includes('add') ? 'active' : ''}`}
        >
          <div className="pill-upload-circle">
            <i className="fa-solid fa-plus"></i>
          </div>
          <span className="nav-label">Subir</span>
        </Link>

        <Link 
          to={isAuthenticated ? "/transacciones" : "/auth"} 
          className={`bottom-nav-item ${(location.pathname === '/libreta' && !location.search.includes('add')) || location.pathname === '/transacciones' ? 'active' : ''}`}
        >
          <div className="bottom-nav-icon-wrapper">
            <img
              src={(location.pathname === '/libreta' && !location.search.includes('add')) || location.pathname === '/transacciones' ? '/icons/icon-match-verde.png' : '/icons/icon-match.png'}
              alt="Matchs"
              className="bottom-nav-icon-img"
            />
            {hasPendingMatches && (
              <span className="pill-nav-time-badge" title="Tienes matches pendientes">
                <img
                  src="/icons/icon-time.png"
                  alt="Alerta de matches pendientes"
                  className="pill-nav-time-img"
                />
              </span>
            )}
          </div>
          <span className="nav-label">Matchs</span>
        </Link>

        <Link 
          to="/planes" 
          className={`bottom-nav-item ${location.pathname === '/planes' ? 'active' : ''}`}
        >
          <div className="bottom-nav-icon-wrapper">
            <img
              src={location.pathname === '/planes' ? '/icons/icon-plan-verde.png' : '/icons/icon-plan.png'}
              alt="Planes"
              className="bottom-nav-icon-img"
            />
          </div>
          <span className="nav-label">Planes</span>
        </Link>
      </nav>}

      {/* MODAL GLOBAL PARA FUNCIONES PREMIUM */}
      <GlobalPremiumModal
        isOpen={premiumModalOpen}
        onClose={() => setPremiumModalOpen(false)}
        featureName={premiumModalInfo?.featureName}
        icon={premiumModalInfo?.icon}
      />

      {/* MODAL GLOBAL DE TUTORIAL PASO A PASO */}
      <StepByStepTutorialModal
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
      />
    </div>
  );
};
