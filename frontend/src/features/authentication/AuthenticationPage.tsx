import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from './store/authStore';
import { OnboardingWizard } from './components/OnboardingWizard';
import { RegisterWizard } from './components/RegisterWizard';
import { PreferencesCard } from './components/PreferencesCard';
import { apiClient } from '../../lib/apiClient';
import { getFileUrl } from '../../lib/formatters';

export const AuthenticationPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { user, isAuthenticated, login: loginAction, logout, updateUser } = useAuthStore();
  const [isLogin, setIsLogin] = useState(() => searchParams.get('mode') !== 'register');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);

  // Sincronizar el modo de autenticación (login vs register) con los parámetros de la URL
  useEffect(() => {
    const mode = searchParams.get('mode');
    if (mode === 'register') {
      setIsLogin(false);
    } else {
      setIsLogin(true);
    }
    setError(null);
  }, [searchParams]);

  // Forzar modo login cuando MainLayout navega con state.forceLogin
  // (cubre el caso en que la URL no cambia pero el usuario presionó "Ingresar")
  useEffect(() => {
    if ((location.state as any)?.forceLogin) {
      setIsLogin(true);
      setError(null);
    }
  }, [(location.state as any)?.forceLogin]);


  // Form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Forgot password states
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);

  // Profile preferences states
  const [tags, setTags] = useState<any[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [prefError, setPrefError] = useState<string | null>(null);
  const [prefSuccess, setPrefSuccess] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestTagsRef = useRef<string[]>(selectedTags);

  useEffect(() => {
    latestTagsRef.current = selectedTags;
  }, [selectedTags]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        if (latestTagsRef.current && latestTagsRef.current.length > 0) {
          apiClient.post<boolean>('/auth/preferences', latestTagsRef.current)
            .then(() => {
              queryClient.invalidateQueries({ queryKey: ['books'] });
            })
            .catch(() => {});
        }
      }
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
      }
    };
  }, [queryClient]);

  // Avatar upload states
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarSuccess, setAvatarSuccess] = useState<string | null>(null);

  // Public profile editing states
  const [isEditingPublicProfile, setIsEditingPublicProfile] = useState(false);
  const [editProfileName, setEditProfileName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [savingPublicProfile, setSavingPublicProfile] = useState(false);
  const [publicProfileError, setPublicProfileError] = useState<string | null>(null);
  const [publicProfileSuccess, setPublicProfileSuccess] = useState<string | null>(null);

  const handleOpenEditPublicProfile = () => {
    setEditProfileName(user?.profileName || '');
    setEditUsername(user?.username || '');
    setEditBio(user?.bio || '');
    setPublicProfileError(null);
    setPublicProfileSuccess(null);
    setIsEditingPublicProfile(true);
  };

  const handleSavePublicProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedUsername = editUsername.trim().replace(/^@+/, '').toLowerCase();
    const trimmedBio = editBio.trim();
    const trimmedProfileName = editProfileName.trim();

    if (!user?.profileName && !trimmedProfileName) {
      setPublicProfileError('El nombre del perfil es obligatorio.');
      return;
    }
    if (trimmedProfileName.length > 30) {
      setPublicProfileError('El nombre del perfil no puede superar los 30 caracteres.');
      return;
    }
    if (!/^[a-z0-9._]{3,30}$/.test(normalizedUsername)) {
      setPublicProfileError('El usuario (@) debe tener entre 3 y 30 caracteres (solo letras, números, puntos o guiones bajos).');
      return;
    }
    if (trimmedBio.length > 150) {
      setPublicProfileError('La presentación no puede superar los 150 caracteres.');
      return;
    }

    setSavingPublicProfile(true);
    setPublicProfileError(null);
    setPublicProfileSuccess(null);

    try {
      const updated = await apiClient.put<any>('/auth/profile-details', {
        profileName: user?.profileName ? user.profileName : trimmedProfileName,
        username: normalizedUsername,
        bio: trimmedBio,
      });

      updateUser({
        profileName: updated.profileName,
        username: updated.username,
        bio: updated.bio,
      });
      setIsEditingPublicProfile(false);
      setPublicProfileSuccess('Perfil público actualizado correctamente.');
      setTimeout(() => setPublicProfileSuccess(null), 4000);
    } catch (err: any) {
      setPublicProfileError(err.message || 'No se pudo actualizar el perfil público.');
    } finally {
      setSavingPublicProfile(false);
    }
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAvatarUploading(true);
    setAvatarError(null);
    setAvatarSuccess(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const token = localStorage.getItem('token') || '';
      await apiClient.post<any>('/auth/avatar', formData, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const updatedProfile = await apiClient.get<any>('/auth/me');
      const timestampedProfile = {
        ...updatedProfile,
        profileImageUrl: updatedProfile.profileImageUrl
          ? `${updatedProfile.profileImageUrl.split('?')[0]}?t=${Date.now()}`
          : updatedProfile.profileImageUrl
      };
      loginAction(timestampedProfile, token);
      setAvatarSuccess('¡Imagen de perfil actualizada con éxito!');
    } catch (err: unknown) {
      if (err instanceof Error) {
        setAvatarError(err.message || 'Error al actualizar la imagen de perfil.');
      } else {
        setAvatarError('Error al subir la imagen de perfil.');
      }
    } finally {
      setAvatarUploading(false);
    }
  };

  const resetFormFields = () => {
    setEmail('');
    setPassword('');
    setError(null);
  };

  const handleLogout = () => {
    resetFormFields();
    logout();
  };

  // Redirigir a la pantalla principal (Swipe) si el usuario ya completó el perfil y preferencias
  const checkAndRedirect = (profileData: any) => {
    if (!profileData?.isPhoneVerified || !profileData?.telefono) {
      return;
    }
    const hasProfileDetails = profileData?.pais && profileData?.documentoIdentidad;
    const hasPreferences = profileData?.preferences && profileData.preferences.length > 0;
    if (hasProfileDetails && hasPreferences) {
      navigate('/');
    }
  };

  // Check if user needs phone verification (e.g. from Google SSO or existing account)
  const needsPhoneVerification = isAuthenticated && user && (!user.isPhoneVerified || !user.telefono);

  // Determine if onboarding is required
  const needsOnboarding = isAuthenticated && (
    !user?.pais || 
    !user?.documentoIdentidad || 
    (!user?.preferences || user.preferences.length === 0)
  );
  
  const showWizard = !needsPhoneVerification && needsOnboarding && !onboardingCompleted;

  const handleOnboardingComplete = () => {
    setOnboardingCompleted(true);
    navigate('/');
  };

  // Google SSO Initialization
  useEffect(() => {
    if (isAuthenticated) return;

    const initializeGoogleSignIn = () => {
      const gWindow = window as any;
      if (gWindow.google) {
        gWindow.google.accounts.id.initialize({
          client_id: '417947069163-edg96tr3fgveliu5q7qq23g1kdlc98j9.apps.googleusercontent.com',
          callback: async (response: any) => {
            setLoading(true);
            setError(null);
            try {
              const apiResponse = await apiClient.post<{ 
                id: string; 
                email: string; 
                name: string; 
                documentoIdentidad: string; 
                pais: string; 
                role: string; 
                isPremium: boolean; 
                token: string 
              }>('/auth/google', { idToken: response.credential });
              
              const profile = await apiClient.get<any>('/auth/me', {
                headers: { Authorization: `Bearer ${apiResponse.token}` }
              });
              loginAction(profile, apiResponse.token);
              resetFormFields();
              checkAndRedirect(profile);
            } catch (err: unknown) {
              if (err instanceof Error) {
                setError(err.message || 'Error al iniciar sesión con Google.');
              } else {
                setError('Error inesperado al iniciar sesión con Google.');
              }
            } finally {
              setLoading(false);
            }
          }
        });

        const btnContainer = document.getElementById('google-btn-container');
        if (btnContainer) {
          const containerWidth = btnContainer.parentElement?.clientWidth || btnContainer.clientWidth || 320;
          const targetWidth = Math.min(Math.max(containerWidth, 240), 380).toString();
          gWindow.google.accounts.id.renderButton(
            btnContainer,
            { theme: 'outline', size: 'large', type: 'standard', text: 'continue_with', width: targetWidth }
          );
        }
      }
    };

    const gWindow = window as any;
    if (gWindow.google) {
      const timer = setTimeout(initializeGoogleSignIn, 100);
      return () => clearTimeout(timer);
    } else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = initializeGoogleSignIn;
      document.body.appendChild(script);
      return () => {};
    }
  }, [isLogin, isAuthenticated]);

  // Load preference tags for Profile view
  useEffect(() => {
    if (isAuthenticated && user) {
      const fetchTags = async () => {
        setLoadingTags(true);
        setPrefError(null);
        try {
          const response = await apiClient.get<any[]>('/MasterPreferenceTags?onlyActive=true');
          const sortedTags = [...response].sort((a: any, b: any) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
          setTags(sortedTags);
        } catch (err: unknown) {
          console.error(err);
          setPrefError('Error al cargar el catálogo de gustos.');
        } finally {
          setLoadingTags(false);
        }
      };
      fetchTags();
    }
  }, [isAuthenticated, user?.id]);

  // Set initial selected tags from user preferences
  useEffect(() => {
    if (user?.preferences) {
      setSelectedTags(user.preferences);
    }
  }, [user?.preferences]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await apiClient.post<{ 
        id: string; 
        email: string; 
        name: string; 
        documentoIdentidad: string; 
        pais: string; 
        role: string; 
        isPremium: boolean; 
        token: string 
      }>('/auth/login', { email, password });
      
      const profile = await apiClient.get<any>('/auth/me', {
        headers: { Authorization: `Bearer ${response.token}` }
      });
      loginAction(profile, response.token);
      resetFormFields();
      checkAndRedirect(profile);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message || 'Ocurrió un error al procesar la solicitud.');
      } else {
        setError('Ocurrió un error inesperado al procesar la solicitud.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    if (!forgotEmail.trim()) {
      setForgotError('Por favor ingresa tu correo electrónico.');
      return;
    }

    setForgotLoading(true);
    try {
      const response = await apiClient.post<{ success: boolean; message: string }>('/auth/password/forgot', {
        email: forgotEmail.trim()
      });
      if (response.success) {
        setForgotSuccess(true);
      } else {
        setForgotError(response.message || 'No fue posible procesar la solicitud.');
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setForgotError(err.message || 'Error al enviar el correo de recuperación.');
      } else {
        setForgotError('Error inesperado al solicitar la recuperación.');
      }
    } finally {
      setForgotLoading(false);
    }
  };

  const savePreferencesToBackend = async (tagsToSave: string[], navigateHome = false) => {
    if (tagsToSave.length === 0) {
      setPrefError('Debes seleccionar al menos una preferencia de lectura.');
      return;
    }

    setSavingPrefs(true);
    setPrefError(null);

    try {
      await apiClient.post<boolean>('/auth/preferences', tagsToSave);
      
      const token = localStorage.getItem('token');
      if (token) {
        const updatedProfile = await apiClient.get<any>('/auth/me');
        loginAction(updatedProfile, token);
      } else {
        updateUser({ preferences: tagsToSave });
      }

      await queryClient.invalidateQueries({ queryKey: ['books'] });

      setPrefSuccess(true);
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
      }
      successTimerRef.current = setTimeout(() => {
        setPrefSuccess(false);
      }, 3000);

      if (navigateHome) {
        navigate('/');
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setPrefError(err.message || 'Error al guardar tus gustos de lectura.');
      } else {
        setPrefError('Error inesperado al guardar tus gustos.');
      }
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleTagToggle = (tagName: string) => {
    // Si solo hay un elemento seleccionado y el usuario intenta deseleccionarlo, no pasa nada
    if (selectedTags.includes(tagName) && selectedTags.length <= 1) {
      return;
    }

    const nextSelectedTags = selectedTags.includes(tagName)
      ? selectedTags.filter((t) => t !== tagName)
      : [...selectedTags, tagName];

    setSelectedTags(nextSelectedTags);
    latestTagsRef.current = nextSelectedTags;
    updateUser({ preferences: nextSelectedTags });
    setPrefError(null);

    // Guardar automáticamente las preferencias sin necesidad de presionar guardar
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      savePreferencesToBackend(nextSelectedTags, false);
    }, 350);
  };

  const handleSavePreferences = async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    await savePreferencesToBackend(selectedTags, true);
  };

  // Render Phone Verification Wizard if authenticated but phone unverified
  if (needsPhoneVerification) {
    return (
      <div className="onboarding-page-wrapper">
        <RegisterWizard
          isGoogleCompletion={true}
          onComplete={async () => {
            const token = localStorage.getItem('token') || '';
            const profile = await apiClient.get<any>('/auth/me');
            loginAction(profile, token);
            if (!profile.preferences || profile.preferences.length === 0) {
              // Proceed to preferences onboarding
            } else {
              navigate('/');
            }
          }}
          onGoToLogin={() => {
            handleLogout();
            setIsLogin(true);
          }}
          onClose={() => navigate('/')}
        />
      </div>
    );
  }

  // Render Onboarding
  if (showWizard) {
    return (
      <div className="onboarding-page-wrapper">
        <OnboardingWizard onComplete={handleOnboardingComplete} />
      </div>
    );
  }

  // Render Profile when authenticated and onboarding finished
  if (isAuthenticated && user) {
    return (
      <div className="profile-container">
        <div className="profile-header">
          <h1 className="neon-text">
            Perfil de usuario
          </h1>
          <p className="profile-subtitle">Gestiona tu cuenta y personaliza tu recomendación de lectura</p>
        </div>

        <div className="profile-grid">
          {/* Personal Info Card */}
          <div className="profile-card">
            <h2>
              Datos Personales
            </h2>

            <div className="profile-avatar-edit-container">
              <div className="profile-avatar-wrapper">
                {user.profileImageUrl ? (
                  <img src={getFileUrl(user.profileImageUrl)} alt={user.name} className="profile-avatar-img" />
                ) : (
                  <div className="profile-avatar-gradient">
                    <span className="avatar-initials">
                      {user.name ? user.name.substring(0, 2).toUpperCase() : 'US'}
                    </span>
                  </div>
                )}
              </div>

              <div className="avatar-actions">
                <label className="avatar-upload-btn">
                  <i className="fa-solid fa-camera"></i> {avatarUploading ? 'Subiendo...' : 'Cambiar Foto de Perfil'}
                  <input 
                    type="file" 
                    accept="image/*" 
                    onChange={handleAvatarFileChange} 
                    disabled={avatarUploading}
                    style={{ display: 'none' }}
                  />
                </label>
                {avatarUploading && <span className="avatar-status-text">Procesando imagen...</span>}
              </div>
            </div>

            {avatarError && <div className="modal-error">{avatarError}</div>}
            {avatarSuccess && (
              <div className="pref-success-alert">
                <i className="fa-solid fa-circle-check"></i> {avatarSuccess}
              </div>
            )}

            <div className="profile-details-list">
              <div>
                <label className="profile-label">Nombre</label>
                <div className="profile-value">{user.name}</div>
              </div>

              <div>
                <label className="profile-label">
                  Nombre del perfil
                  <span style={{ marginLeft: '6px', fontSize: '0.75rem', fontWeight: 400, color: 'var(--text-secondary)' }}>
                    (único e inmutable)
                  </span>
                </label>
                <div className="profile-value">{user.profileName || 'Sin definir'}</div>
              </div>

              <div>
                <label className="profile-label">Usuario</label>
                <div className="profile-value">
                  {user.username ? `@${user.username}` : 'Sin definir'}
                </div>
              </div>

              <div>
                <label className="profile-label">Presentación</label>
                <div className="profile-value" style={{ whiteSpace: 'pre-wrap' }}>
                  {user.bio || 'Sin presentación agregada.'}
                </div>
              </div>

              {publicProfileSuccess && (
                <div className="pref-success-alert">
                  <i className="fa-solid fa-circle-check"></i> {publicProfileSuccess}
                </div>
              )}

              {!isEditingPublicProfile ? (
                <div>
                  <button
                    type="button"
                    onClick={handleOpenEditPublicProfile}
                    className="avatar-upload-btn"
                    style={{ marginTop: '4px' }}
                  >
                    <i className="fa-solid fa-pen"></i> Editar perfil público
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSavePublicProfile}
                  style={{
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  {publicProfileError && <div className="modal-error">{publicProfileError}</div>}

                  {!user.profileName && (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <label className="profile-label">Nombre del perfil (único, luego no editable)</label>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{editProfileName.length}/30</span>
                      </div>
                      <input
                        type="text"
                        className="register-clean-input"
                        value={editProfileName}
                        maxLength={30}
                        onChange={(e) => setEditProfileName(e.target.value)}
                        placeholder="Ej: Sofía Lectora"
                        required
                      />
                    </div>
                  )}

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <label className="profile-label">Usuario (@)</label>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{editUsername.length}/30</span>
                    </div>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <span style={{ position: 'absolute', left: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>@</span>
                      <input
                        type="text"
                        className="register-clean-input"
                        style={{ paddingLeft: '28px', width: '100%' }}
                        value={editUsername}
                        maxLength={30}
                        onChange={(e) => setEditUsername(e.target.value.replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '').toLowerCase())}
                        placeholder="usuario"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <label className="profile-label">Presentación (opcional)</label>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{editBio.length}/150</span>
                    </div>
                    <textarea
                      className="register-clean-input"
                      style={{ minHeight: '72px', resize: 'vertical', paddingTop: '8px', width: '100%' }}
                      value={editBio}
                      maxLength={150}
                      onChange={(e) => setEditBio(e.target.value)}
                      placeholder="Cuéntale a otros lectores sobre tus gustos literarios..."
                    />
                  </div>

                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="cancel-btn"
                      onClick={() => setIsEditingPublicProfile(false)}
                      disabled={savingPublicProfile}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="save-book-btn"
                      disabled={savingPublicProfile}
                    >
                      {savingPublicProfile ? 'Guardando...' : 'Guardar cambios'}
                    </button>
                  </div>
                </form>
              )}

              <div>
                <label className="profile-label">Correo Electrónico</label>
                <div className="profile-value">{user.email}</div>
              </div>

              <div className="profile-row-two-col">
                <div className="col-flex-1">
                  <label className="profile-label">País</label>
                  <div className="profile-value">{user.pais}</div>
                </div>

                <div className="col-flex-1">
                  <label className="profile-label">
                    {user.pais === 'Chile' ? 'RUT' : 'Identificación'}
                  </label>
                  <div className="profile-value">{user.documentoIdentidad}</div>
                </div>
              </div>

              {user.telefono && (
                <div>
                  <label className="profile-label">Teléfono Celular</label>
                  <div className="profile-value">{user.telefono}</div>
                </div>
              )}
            </div>

            {/* Upgrade Card / Premium Info */}
            <div className={`profile-plan-status ${user.isPremium ? 'premium' : 'free'}`}>
              {user.isPremium ? (
                <>
                  <div className="profile-plan-title-premium">
                    <span>
                      <i className={`fa-solid ${user.subscriptionPlan === 'PremiumPro' ? 'fa-gem' : 'fa-crown'} icon-gold`}></i>{' '}
                      {user.subscriptionPlan === 'PremiumPro' ? 'Suscripción Premium Pro Activa' : 'Suscripción Premium Activa'}
                    </span>
                  </div>

                  {user.isSubscriptionCancelled ? (
                    <div className="profile-premium-badge warning">
                      <i className="fa-solid fa-clock-rotate-left"></i> Cancelación programada
                    </div>
                  ) : (
                    <div className="profile-premium-badge">
                      <i className={`fa-solid ${user.subscriptionPlan === 'PremiumPro' ? 'fa-gem' : 'fa-gem'}`}></i>{' '}
                      {user.subscriptionPlan === 'PremiumPro' ? 'Membresía Pro' : 'Beneficios Exclusivos'}
                    </div>
                  )}

                  <p className="profile-plan-desc">
                    {user.isSubscriptionCancelled && user.subscriptionEndDate
                      ? `Tienes acceso a todos tus beneficios ${user.subscriptionPlan === 'PremiumPro' ? 'Premium Pro' : 'Premium'} hasta el ${new Date(user.subscriptionEndDate).toLocaleDateString('es-CL')}.`
                      : user.subscriptionPlan === 'PremiumPro'
                      ? '¡Cuentas con acceso total a todas las ventajas de Intercambialibros y 3 tarifas de intercambio incluidas cada mes!'
                      : '¡Cuentas con acceso total a todas las ventajas de la comunidad Intercambialibros!'}
                  </p>

                  <div className="profile-premium-benefits-title">Tus beneficios incluidos:</div>

                  <ul className="profile-premium-benefits">
                    <li className="profile-premium-benefit-item">
                      <i className="fa-solid fa-circle-check"></i>
                      <span><strong>Swipes ilimitados</strong> todos los días sin restricciones de cuota</span>
                    </li>
                    <li className="profile-premium-benefit-item" style={user.subscriptionPlan === 'PremiumPro' ? { background: 'rgba(16, 185, 129, 0.1)', padding: '6px 10px', borderRadius: '8px' } : {}}>
                      <i className="fa-solid fa-circle-check" style={user.subscriptionPlan === 'PremiumPro' ? { color: '#10b981' } : {}}></i>
                      <span>
                        <strong>Hasta 5 intercambios</strong> de libros al mes
                        {user.subscriptionPlan === 'PremiumPro' ? (
                          <span style={{ color: '#059669', display: 'block', fontWeight: 600 }}>
                            ✨ ¡Fee de 3 intercambios incluido en tu ciclo mensual!
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.82rem' }}>
                            (Tarifa de cada intercambio abonada por separado)
                          </span>
                        )}
                      </span>
                    </li>
                    <li className="profile-premium-benefit-item">
                      <i className="fa-solid fa-circle-check"></i>
                      <span><strong>Catálogo Avanzado en Grilla</strong> con filtros inteligentes por categoría y estado</span>
                    </li>
                    <li className="profile-premium-benefit-item">
                      <i className="fa-solid fa-circle-check"></i>
                      <span><strong>Búsqueda directa</strong> por título, autor o hasta 10 palabras clave simultáneas</span>
                    </li>
                    <li className="profile-premium-benefit-item">
                      <i className="fa-solid fa-circle-check"></i>
                      <span><strong>Early Access exclusivo</strong> a libros y títulos recién incorporados</span>
                    </li>
                    <li className="profile-premium-benefit-item">
                      <i className="fa-solid fa-circle-check"></i>
                      <span><strong>Reserva hasta 2 libros simultáneos por 4 horas</strong> para congelar stock antes de intercambiar</span>
                    </li>
                    <li className="profile-premium-benefit-item">
                      <i className="fa-solid fa-circle-check"></i>
                      <span><strong>Rebobinar / Deshacer swipe</strong> para recuperar libros deslizados por error</span>
                    </li>
                  </ul>

                  {user.subscriptionEndDate && !user.isSubscriptionCancelled && (
                    <div className="profile-premium-dates">
                      <i className="fa-regular fa-calendar-check"></i>
                      <span>Próxima renovación: {new Date(user.subscriptionEndDate).toLocaleDateString('es-CL')}</span>
                    </div>
                  )}

                  <Link to="/planes" className="profile-plan-manage-link">
                    Gestionar Membresía y Facturación <i className="fa-solid fa-arrow-right"></i>
                  </Link>
                </>
              ) : (
                <>
                  <div className="profile-plan-title-free">
                    <span>Plan Gratuito (Free)</span>
                  </div>
                  <p className="profile-plan-desc">
                    Tu plan actual está limitado a 40 swipes mensuales (1° al último día del mes).
                  </p>
                  <Link to="/planes?plan=premium#plan-premium" className="profile-plan-upgrade-link">
                    Ver Planes y Convertirme en Premium <i className="fa-solid fa-arrow-right-long icon-arrow-right"></i>
                  </Link>
                </>
              )}
            </div>

            <Link to="/ayuda" className="profile-help-link-btn">
              <div className="profile-help-link-content">
                <i className="fa-solid fa-shield-halved profile-help-icon"></i>
                <div className="profile-help-text">
                  <strong>Ayuda y seguridad</strong>
                  <small>Centro de ayuda, soporte 24/7 y reportes</small>
                </div>
              </div>
              <i className="fa-solid fa-chevron-right profile-help-arrow"></i>
            </Link>

            <button 
              onClick={handleLogout} 
              className="modal-submit-btn profile-logout-btn"
            >
              Cerrar Sesión
            </button>
          </div>

          {/* Preferences / Tags Card */}
          <PreferencesCard
            tags={tags}
            selectedTags={selectedTags}
            onTagToggle={handleTagToggle}
            onSave={handleSavePreferences}
            loadingTags={loadingTags}
            saving={savingPrefs}
            error={prefError}
            successMessage={prefSuccess ? '¡Preferencias de lectura actualizadas con éxito!' : null}
            submitButtonText="Guardar Preferencias"
          />
        </div>
      </div>
    );
  }

  // Render Register Wizard when NOT authenticated and NOT in login mode
  if (!isAuthenticated && !isLogin) {
    return (
      <div className="onboarding-page-wrapper">
        <RegisterWizard
          onComplete={() => {
            navigate('/');
          }}
          onGoToLogin={() => {
            setIsLogin(true);
          }}
          onClose={() => {
            navigate('/');
          }}
        />
      </div>
    );
  }

  // Render Forgot Password Form
  if (isForgotPassword) {
    return (
      <div className="auth-page-container">
        <div className="modal-card modal-card-no-anim reset-password-card">
          <div className="modal-header">
            <div className="reset-password-icon-badge">
              <i className="fa-solid fa-lock"></i>
            </div>
            <h2 className="neon-text">Recuperar Contraseña</h2>
            <p className='mb-3'>
              Ingresa el correo electrónico asociado a tu cuenta de Intercambialibros y te enviaremos un enlace para restablecer tu contraseña.
            </p>
          </div>

          {forgotSuccess ? (
            <div className="reset-password-success-box">
              <div className="reset-password-check-circle">
                <i className="fa-solid fa-envelope-circle-check"></i>
              </div>
              <h3 className="reset-password-success-title">¡Revisa tu Correo!</h3>
              <p className="reset-password-help-text">
                Si el correo <strong>{forgotEmail}</strong> está registrado, te hemos enviado un enlace para restablecer tu contraseña. Revisa tu bandeja de entrada o carpeta de spam.
              </p>
              <button
                type="button"
                className="modal-submit-btn"
                onClick={() => {
                  setIsForgotPassword(false);
                  setForgotSuccess(false);
                  setForgotError(null);
                }}
              >
                Volver a Iniciar Sesión
              </button>
            </div>
          ) : (
            <form onSubmit={handleForgotSubmit} className="modal-form">
              {forgotError && <div className="modal-error">{forgotError}</div>}

              <div className="modal-field">
                <label>Correo Electrónico</label>
                <input
                  type="email"
                  placeholder="correo@ejemplo.com"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <button type="submit" className="modal-submit-btn" disabled={forgotLoading || !forgotEmail.trim()}>
                {forgotLoading ? 'Enviando enlace...' : 'Enviar Enlace de Recuperación'}
              </button>

              <div className="reset-password-back-wrap">
                <button
                  type="button"
                  className="reset-password-back-link"
                  onClick={() => {
                    setIsForgotPassword(false);
                    setForgotError(null);
                  }}
                >
                  <i className="fa-solid fa-arrow-left"></i> Volver a Iniciar Sesión
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Render Login Form when NOT authenticated
  return (
    <div className="auth-page-container">
      <div className="modal-footer">
        {/* <p className='toggle-auth-p'>¿No tienes cuenta?</p> */}
        <button 
          type="button" 
          className="toggle-auth-btn"
          onClick={() => {
            setIsLogin(false);
            setError(null);
          }}
        >
          Regístrate aquí
        </button>
      </div>
        
      <div className="modal-card modal-card-no-anim">
        {/* <div className="modal-header">
          <h2>Iniciar sesión</h2>
          <p>Ingresa a tu cuenta para continuar intercambiando libros.</p>
        </div> */}

        {error && <div className="modal-error">{error}</div>}

        <form onSubmit={handleSubmit} className="modal-form">
          <div className="modal-field">
            <label>Correo Electrónico</label>
            <input 
              type="email" 
              placeholder="correo@ejemplo.com" 
              value={email} 
              onChange={(e) => setEmail(e.target.value)} 
              required 
            />
          </div>

          <div className="modal-field">
            <div className="auth-field-header-row">
              <label>Contraseña</label>
            </div>
            <input 
              type="password" 
              placeholder="••••••••" 
              value={password} 
              onChange={(e) => setPassword(e.target.value)} 
              required 
            />
          </div>

          <button type="submit" className="modal-submit-btn" disabled={loading}>
            {loading ? 'Procesando...' : 'Iniciar sesión'}
          </button>

          <button
                type="button"
                className="auth-forgot-link-btn"
                onClick={() => {
                  setIsForgotPassword(true);
                  setForgotSuccess(false);
                  setForgotError(null);
                  setForgotEmail(email);
                }}
              >
                ¿Olvidaste tu contraseña?
          </button>
        </form>

        <div className="modal-divider">
          <span>o</span>
        </div>

        <div className="google-sso-wrapper">
          <div id="google-btn-container" className="google-btn-flex-center"></div>
        </div>
      </div>
    </div>
  );
};
