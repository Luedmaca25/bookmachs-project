import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../../features/authentication/store/authStore';
import { useSessionTracker } from '../../features/authentication/hooks/useSessionTracker';
import { GlobalPremiumModal } from '../../features/subscriptions/components/GlobalPremiumModal';
import { StepByStepTutorialModal } from '../../features/discovery/components/StepByStepTutorialModal';
import { apiClient } from '../../lib/apiClient';
import { getFileUrl } from '../../lib/formatters';

export const MainLayout: React.FC = () => {
  const { user, isAuthenticated, login, logout } = useAuthStore();
  useSessionTracker(Boolean(isAuthenticated && user));
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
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

  const pendingMatchesList =
    isAuthenticated && user && myMatches
      ? myMatches.filter(
          (m) =>
            m.paymentStatus?.toLowerCase() === 'pending' &&
            m.isAvailable !== false &&
            m.logisticsStatus?.toLowerCase() !== 'cancelled' &&
            m.logisticsStatus?.toLowerCase() !== 'expired'
        )
      : [];

  const pendingMatchesCount = pendingMatchesList.length;
  const hasPendingMatches = pendingMatchesCount > 0;

  const needsOnboarding = isAuthenticated && (
    !user?.pais || 
    !user?.documentoIdentidad || 
    (!user?.preferences || user.preferences.length === 0)
  );

  const isSwipeActive = location.pathname === '/' && !needsOnboarding;

  const headerProfileLabel =
    isAuthenticated && user
      ? (user.profileName || user.name || 'Perfil').trim().split(/\s+/)[0]
      : 'Invitado';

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

        {/* ACCIONES UNIFICADAS (MOBILE Y DESKTOP): TUTORIAL, PERFIL Y MENÚ HAMBURGUESA */}
        <div className="header-mobile-actions header-unified-actions">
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
            className={`mobile-profile-btn ${location.pathname === '/auth' ? 'active' : ''} ${!isAuthenticated || !user ? 'is-guest' : ''}`}
            aria-label={isAuthenticated && user ? `Mi perfil (${user.profileName || user.name})` : 'Invitado - Iniciar sesión'}
            title={isAuthenticated && user ? (user.profileName || user.name) : 'Invitado'}
            onClick={handleGoToLogin}
          >
            <i className="fa-solid fa-user"></i>
            <span className="mobile-profile-label">{headerProfileLabel}</span>
          </button>
          <button
            className="mobile-hamburger-btn"
            onClick={() => {
              setShowMoreMenu(false);
              setMobileMenuOpen(true);
            }}
            aria-label="Abrir menú de navegación"
          >
            <i className="fa-solid fa-bars"></i>
          </button>
        </div>
      </header>

      {/* PANEL MENÚ UNIFICADO (MOBILE Y DESKTOP) */}
      {mobileMenuOpen && (
        <div className="offcanvas-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <div className="offcanvas-panel menu-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="offcanvas-header menu-drawer-header">
              <Link to="/" className="header-logo-link" onClick={() => setMobileMenuOpen(false)}>
                <img src="/logo-intercambialibros.png" alt="Intercambialibros" className="brand-logo-img menu-drawer-logo" />
              </Link>
              <button
                type="button"
                className="offcanvas-close-btn menu-drawer-close-btn"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="offcanvas-body menu-drawer-body">
              {/* Tarjeta de Perfil */}
              {isAuthenticated && user ? (
                <div className="menu-profile-card">
                  <Link to="/auth" className="menu-profile-main" onClick={() => setMobileMenuOpen(false)}>
                    <div className="menu-profile-avatar">
                      {user.profileImageUrl ? (
                        <img src={getFileUrl(user.profileImageUrl)} alt={user.profileName || user.name} />
                      ) : (
                        <span>{(user.profileName || user.name || 'U').substring(0, 2).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="menu-profile-info">
                      <div className="menu-profile-name-row">
                        <span className="menu-profile-name">{user.profileName || user.name}</span>
                        <i className="fa-solid fa-circle-check menu-profile-verified" title="Cuenta verificada"></i>
                      </div>
                      <span className="menu-profile-sublink">
                        Ver mi perfil <i className="fa-solid fa-chevron-right"></i>
                      </span>
                    </div>
                  </Link>
                  <button
                    type="button"
                    className="menu-profile-bell-btn"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      navigate('/transacciones');
                    }}
                    aria-label="Notificaciones y matches"
                    title="Matches y notificaciones"
                  >
                    <i className="fa-regular fa-bell"></i>
                    {pendingMatchesCount > 0 && (
                      <span className="menu-profile-bell-badge">
                        {pendingMatchesCount > 9 ? '9+' : pendingMatchesCount}
                      </span>
                    )}
                  </button>
                </div>
              ) : (
                <button type="button" className="menu-profile-card menu-profile-guest" onClick={handleGoToLogin}>
                  <div className="menu-profile-main">
                    <div className="menu-profile-avatar">
                      <i className="fa-solid fa-user"></i>
                    </div>
                    <div className="menu-profile-info">
                      <div className="menu-profile-name-row">
                        <span className="menu-profile-name">Invitado</span>
                      </div>
                      <span className="menu-profile-sublink">
                        Iniciar sesión o registrarme <i className="fa-solid fa-chevron-right"></i>
                      </span>
                    </div>
                  </div>
                </button>
              )}

              {/* Tus accesos directos */}
              <div className="menu-shortcuts-section">
                <div className="menu-shortcuts-title">Tus accesos directos</div>
                <div className="menu-shortcuts-grid">
                  <Link
                    to={isAuthenticated ? '/transacciones' : '/auth'}
                    className={`menu-shortcut-item ${location.pathname === '/transacciones' ? 'active' : ''}`}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <span className="menu-shortcut-box">
                      <i className="fa-solid fa-arrow-right-arrow-left"></i>
                    </span>
                    <span className="menu-shortcut-label">Intercambiar</span>
                  </Link>

                  <Link
                    to={isAuthenticated ? '/libreta?tab=offered' : '/auth'}
                    className={`menu-shortcut-item ${location.pathname === '/libreta' && location.search.includes('offered') ? 'active' : ''}`}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <span className="menu-shortcut-box">
                      <i className="fa-regular fa-heart"></i>
                    </span>
                    <span className="menu-shortcut-label">Mis libros</span>
                  </Link>

                  <Link
                    to={isAuthenticated ? '/transacciones' : '/auth'}
                    className="menu-shortcut-item"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <span className="menu-shortcut-box">
                      <i className="fa-regular fa-calendar-check"></i>
                      {hasPendingMatches && <span className="menu-shortcut-dot" />}
                    </span>
                    <span className="menu-shortcut-label">Matches</span>
                  </Link>

                  <Link
                    to={isAuthenticated ? '/libreta?tab=liked' : '/auth'}
                    className={`menu-shortcut-item ${location.pathname === '/libreta' && location.search.includes('liked') ? 'active' : ''}`}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <span className="menu-shortcut-box">
                      <i className="fa-regular fa-bookmark"></i>
                    </span>
                    <span className="menu-shortcut-label">Guardados</span>
                  </Link>

                  <Link
                    to={isAuthenticated ? '/social' : '/auth'}
                    className={`menu-shortcut-item ${location.pathname === '/social' ? 'active' : ''}`}
                    onClick={() => setMobileMenuOpen(false)}
                    title="Sustentabilidad"
                  >
                    <span className="menu-shortcut-box">
                      <i className="fa-solid fa-tree"></i>
                    </span>
                    <span className="menu-shortcut-label">Sustentabilidad</span>
                  </Link>
                </div>
              </div>

              {/* Lista principal de navegación */}
              <div className="menu-nav-list">
                <button
                  type="button"
                  className="menu-nav-item"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setIsTutorialOpen(true);
                  }}
                >
                  <i className="fa-regular fa-circle-play menu-nav-icon"></i>
                  <span>¿Cómo funciona?</span>
                </button>

                <Link
                  to="/"
                  className={`menu-nav-item ${location.pathname === '/' ? 'active' : ''}`}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <i className="fa-solid fa-fire menu-nav-icon"></i>
                  <span>Descubrir</span>
                </Link>

                <Link
                  to="/flechazos"
                  className={`menu-nav-item ${location.pathname === '/flechazos' ? 'active' : ''}`}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <i className="fa-regular fa-heart menu-nav-icon"></i>
                  <span>Carrusel de Flechazos</span>
                </Link>

                <Link
                  to="/lluvia-de-libros"
                  className={`menu-nav-item ${location.pathname === '/lluvia-de-libros' ? 'active' : ''}`}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <i className="fa-solid fa-cloud-rain menu-nav-icon"></i>
                  <span>Lluvia de libros</span>
                </Link>

                {isAuthenticated && user && (
                  <Link
                    to="/catalogo"
                    className={`menu-nav-item ${location.pathname === '/catalogo' ? 'active' : ''}`}
                    onClick={(e) => {
                      setMobileMenuOpen(false);
                      if (!user?.isPremium) {
                        e.preventDefault();
                        handleOpenPremiumModal('el Catálogo Avanzado', 'fa-solid fa-book');
                      }
                    }}
                  >
                    <i className="fa-solid fa-book menu-nav-icon"></i>
                    <span>Catálogo</span>
                    {!user?.isPremium && (
                      <span className="menu-crown-badge" title="Función Premium">
                        <i className="fa-solid fa-crown"></i>
                      </span>
                    )}
                  </Link>
                )}

                <Link
                  to="/planes"
                  className={`menu-nav-item ${location.pathname === '/planes' ? 'active' : ''}`}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <i className="fa-solid fa-tag menu-nav-icon"></i>
                  <span>Planes</span>
                </Link>

                {isAuthenticated && user && (
                  <>
                    <Link
                      to="/social"
                      className={`menu-nav-item ${location.pathname === '/social' ? 'active' : ''}`}
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <i className="fa-solid fa-leaf menu-nav-icon"></i>
                      <span>Impacto</span>
                    </Link>

                    {user.role === 'Admin' && (
                      <Link
                        to="/admin"
                        className={`menu-nav-item ${location.pathname === '/admin' ? 'active' : ''}`}
                        onClick={() => setMobileMenuOpen(false)}
                      >
                        <i className="fa-solid fa-sliders menu-nav-icon"></i>
                        <span>Configuración</span>
                      </Link>
                    )}

                    <Link
                      to="/ayuda"
                      className={`menu-nav-item ${location.pathname === '/ayuda' ? 'active' : ''}`}
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <i className="fa-solid fa-shield-halved menu-nav-icon"></i>
                      <span>Ayuda y soporte</span>
                    </Link>
                  </>
                )}

                {showMoreMenu && isAuthenticated && user && (
                  <div className="menu-more-links">
                    <Link
                      to="/libreta"
                      className="menu-nav-item"
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <i className="fa-solid fa-book-bookmark menu-nav-icon"></i>
                      <span>Tu libreta</span>
                    </Link>
                    <Link
                      to="/libreta?tab=matchpass"
                      className="menu-nav-item"
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <i className="fa-solid fa-heart-circle-bolt menu-nav-icon"></i>
                      <span>Match Pass</span>
                    </Link>
                    <Link
                      to="/ayuda?v=community_rules"
                      className="menu-nav-item"
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <i className="fa-solid fa-scale-balanced menu-nav-icon"></i>
                      <span>Normas de la comunidad</span>
                    </Link>
                  </div>
                )}
              </div>

              {/* Botón Ver más / Ver menos */}
              {isAuthenticated && user && (
                <button
                  type="button"
                  className="menu-more-btn"
                  onClick={() => setShowMoreMenu((prev) => !prev)}
                >
                  <span>{showMoreMenu ? 'Ver menos' : 'Ver más'}</span>
                  <i className={`fa-solid ${showMoreMenu ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
                </button>
              )}

              {/* Botón inferior Cerrar Sesión / Ingresar */}
              <div className="menu-drawer-footer">
                {isAuthenticated && user ? (
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setMobileMenuOpen(false);
                    }}
                    className="menu-logout-pill-btn"
                  >
                    <i className="fa-solid fa-right-from-bracket"></i>
                    <span>Cerrar Sesión</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="menu-login-pill-btn"
                    onClick={handleGoToLogin}
                  >
                    <i className="fa-solid fa-right-to-bracket"></i>
                    <span>Ingresar</span>
                  </button>
                )}
              </div>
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
