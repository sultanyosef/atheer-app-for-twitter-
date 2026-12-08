import { firebaseConfig } from './firebase-config.js';

export function initializeFirebase(state) {
  if (!window.firebase?.initializeApp) throw new Error('firebase_missing');
  if (!window.firebase.apps.length) window.firebase.initializeApp(firebaseConfig);
  state.auth = window.firebase.auth();
  state.db = window.firebase.firestore();
  state.storage = window.firebase.storage();
}

export async function keepAuthSession(state) {
  try {
    await state.auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL);
  } catch (error) {
    console.warn('Firebase session persistence is unavailable:', error);
  }
}

export function authErrorKey(error) {
  const code = error?.code || error?.message || '';
  if (code === 'auth/invalid-api-key' || code === 'auth/invalid-app-credential' || code === 'auth/invalid-configuration') return 'auth.config';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'auth.cancelled';
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') return 'auth.popupBlocked';
  if (code === 'auth/network-request-failed' || code === 'network') return 'auth.networkError';
  if (code === 'auth/unauthorized-domain' || code === 'redirect_uri_mismatch' || code === 'origin_mismatch') return 'auth.originError';
  if (code === 'auth/operation-not-allowed') return 'errors.authDisabled';
  if (code === 'auth/wrong-password' || code === 'auth/user-not-found' || code === 'auth/invalid-login-credentials' || code === 'auth/invalid-credential') return 'errors.wrongCredentials';
  if (code === 'auth/weak-password') return 'errors.weakPassword';
  if (code === 'auth/email-already-in-use' || code === 'auth/provider-already-linked' || code === 'auth/credential-already-in-use') return 'errors.emailExists';
  if (code === 'auth/requires-recent-login') return 'errors.recentLogin';
  return 'auth.firebaseError';
}

function setGoogleButtonsBusy(busy, byId) {
  ['welcomeGoogleButton', 'authGuardButton'].forEach((id) => {
    const button = byId(id);
    if (button) button.disabled = busy;
  });
}

export async function signIn(state, t, byId, showAuthMessage, showToast) {
  if (!state.auth) {
    showAuthMessage(t('auth.firebaseMissing'));
    return;
  }
  setGoogleButtonsBusy(true, byId);
  showAuthMessage(t('auth.connecting'));
  try {
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    // Keep the app page mounted after Google returns. Firebase owns the popup flow;
    // no manual OAuth URL or client ID is used.
    const result = await state.auth.signInWithPopup(provider);
    if (result?.user) state.user = result.user;
  } catch (error) {
    console.error('Firebase Google redirect sign-in failed:', error);
    const key = authErrorKey(error);
    showAuthMessage(t(key));
    showToast(key);
    setGoogleButtonsBusy(false, byId);
  }
}

export async function resolveRedirectSignIn(state, t, showAuthMessage, showToast) {
  if (!state.auth) return;
  const params = new URLSearchParams(window.location.search);
  const pendingAction = params.get('reauth');
  try {
    await state.auth.getRedirectResult();
    if (pendingAction === 'delete' && typeof state.pendingReauthHandler === 'function') {
      params.delete('reauth');
      const nextQuery = params.toString();
      window.history.replaceState({}, document.title, `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`);
      await state.pendingReauthHandler('delete');
    } else if (window.location.hash) {
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
    }
    showAuthMessage('');
  } catch (error) {
    console.error('Firebase Google redirect result failed:', error);
    const key = authErrorKey(error);
    showAuthMessage(t(key));
    showToast(key);
    if (pendingAction === 'delete') {
      params.delete('reauth');
      const nextQuery = params.toString();
      window.history.replaceState({}, document.title, `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`);
    } else if (window.location.hash) {
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
    }
  }
}

export async function signOut(state, showToast) {
  try {
    await state.auth.signOut();
  } catch (error) {
    console.error('Firebase sign-out failed:', error);
    showToast('auth.firebaseError');
  }
}
