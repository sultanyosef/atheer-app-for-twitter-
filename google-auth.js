const GOOGLE_CLIENT_ID = '221470112197-060q74bci2nqsce3es5gchrbiqb49kqb.apps.googleusercontent.com';
const GOOGLE_USER_KEY = 'atheer.googleUser';

const randomValue = (size = 32) => {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

async function createChallenge(verifier) {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(digest);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createGoogleAuth({ t, byId, showToast, getProfile, setProfile, saveProfile, refreshProfile, onAuthStateChange }) {
  let googleUser = null;
  let accessToken = '';

  // These values must match Google Cloud Console byte-for-byte.
  // Render is the only production origin for this app.
  const redirectUri = () => {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return 'http://localhost:5500';
    }
    if (window.location.hostname === 'atheer.gleeze.com') {
      return 'https://atheer.gleeze.com';
    }
    return window.location.origin;
  };

  async function saveGoogleUser(user) {
    try {
      if (window.miniappsAI?.storage?.setItem) {
        await window.miniappsAI.storage.setItem(GOOGLE_USER_KEY, JSON.stringify(user));
        return;
      }
      window.localStorage?.setItem(GOOGLE_USER_KEY, JSON.stringify(user));
    } catch {
      // The current sign-in can still work if optional storage is unavailable.
    }
  }

  function authErrorKey(error) {
    const message = error?.message || '';
    if (message === 'popup_blocked') return 'auth.popupBlocked';
    if (message === 'redirect_uri_mismatch' || message === 'origin_mismatch' || message === 'invalid_request' || message === 'invalid_grant' || message === 'invalid_client' || message === 'unauthorized_client') return 'auth.originError';
    if (message === 'access_denied' || message === 'popup_closed') return 'auth.cancelled';
    return 'auth.networkError';
  }

  function renderStatus() {
    const button = byId('googleSignInButton');
    const label = byId('googleAuthActionText');
    const status = byId('googleAuthStatus');
    if (label) label.textContent = googleUser ? t('auth.signOut') : t('auth.signIn');
    if (button) {
      button.classList.toggle('connected', Boolean(googleUser));
      button.setAttribute('aria-label', googleUser ? t('auth.signOut') : t('auth.signIn'));
      button.disabled = false;
    }
    if (status) {
      status.textContent = googleUser
        ? t('auth.connected', { name: googleUser.name || googleUser.email || 'Google' })
        : t('auth.statusNotConnected');
    }
  }

  function notifyAuthState() {
    try { onAuthStateChange?.(googleUser); } catch { /* Keep the screen usable if a refresh callback fails. */ }
  }

  async function restore() {
    // The welcome screen is intentional on every refresh.
    googleUser = null;
    renderStatus();
    notifyAuthState();
  }

  function setAuthError(error) {
    const key = authErrorKey(error);
    showToast(key);
    const authError = byId('authError');
    if (authError) {
      authError.textContent = t(key);
      authError.hidden = false;
    }
    renderStatus();
  }

  async function completeSignInWithToken(token) {
    accessToken = token;
    const rawUser = await fetchGoogleUser(accessToken);
    googleUser = {
      sub: rawUser.sub || '',
      name: rawUser.name || rawUser.email || t('profile.defaultName'),
      email: rawUser.email || '',
      picture: rawUser.picture || ''
    };
    await saveGoogleUser(googleUser);
    const currentProfile = getProfile() || {};
    setProfile({
      ...currentProfile,
      name: currentProfile.name && currentProfile.name !== t('profile.defaultName') ? currentProfile.name : googleUser.name,
      avatar: currentProfile.avatar || googleUser.picture
    });
    await saveProfile();
    refreshProfile();
    renderStatus();
    notifyAuthState();
    showToast('auth.success', { name: googleUser.name });
  }

  async function completeSignIn(code, verifier) {
    const token = await exchangeCode(code, verifier);
    await completeSignInWithToken(token);
  }

  function verifierFromState(state) {
    const separator = typeof state === 'string' ? state.indexOf('.') : -1;
    return separator > 0 ? state.slice(separator + 1) : '';
  }

  async function handleCallback(payload) {
    const buttons = [byId('googleSignInButton'), byId('welcomeGoogleButton')].filter(Boolean);
    buttons.forEach((button) => { button.disabled = true; });
    try {
      if (payload?.error) throw new Error(payload.error);
      if (payload?.accessToken) {
        await completeSignInWithToken(payload.accessToken);
        return;
      }
      const verifier = verifierFromState(payload?.state);
      if (!payload?.code || !verifier) throw new Error('invalid_request');
      await completeSignIn(payload.code, verifier);
    } catch (error) {
      console.error('Google sign-in failed:', error);
      setAuthError(error);
    } finally {
      accessToken = accessToken || '';
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  async function exchangeCode(code, verifier) {
    const body = new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
      code_verifier: verifier
    });
    let response;
    try {
      response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });
    } catch {
      throw new Error('network');
    }
    let result = {};
    try { result = await response.json(); } catch { /* Use a friendly fallback below. */ }
    if (!response.ok) {
      console.error('Google token exchange failed:', result.error || response.status);
      throw new Error(result.error || 'token_exchange');
    }
    if (!result.access_token) throw new Error('missing_token');
    return result.access_token;
  }

  async function fetchGoogleUser(token) {
    const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) throw new Error('userinfo');
    return response.json();
  }

  async function signIn() {
    const buttons = [byId('googleSignInButton'), byId('welcomeGoogleButton')].filter(Boolean);
    buttons.forEach((button) => { button.disabled = true; });
    const verifier = randomValue(48);
    const state = `${randomValue(24)}.${verifier}`;
    try {
      const params = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: redirectUri(),
        // A browser app cannot safely depend on a client_secret. The token
        // response completes in this page and avoids a CORS token exchange.
        response_type: 'token',
        scope: 'openid profile email',
        state,
        prompt: 'select_account'
      });
      // A same-window redirect avoids popup blockers and cross-origin opener policies.
      window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
    } catch (error) {
      setAuthError(error);
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  function bind() {
    byId('googleSignInButton')?.addEventListener('click', () => signIn());
    renderStatus();
  }

  return { bind, restore, renderStatus, signIn, handleCallback };
}
