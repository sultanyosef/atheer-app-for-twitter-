import { firebaseConfig } from './firebase-config.js';

const GOOGLE_CLIENT_ID = '221470112197-060q74bci2nqsce3es5gchrbiqb49kqb.apps.googleusercontent.com';

function redirectUri() {
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') return 'http://localhost:5500';
  if (window.location.hostname === 'atheer.gleeze.com') return 'https://atheer.gleeze.com';
  return window.location.origin;
}

function clearOAuthResponse() {
  if (!window.location.hash) return;
  window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
}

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
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || code === 'access_denied') return 'auth.cancelled';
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

function setButtonBusy(button, busy) {
  if (button) button.disabled = busy;
}

function startGoogleOAuthRedirect() {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: 'openid profile email',
    include_granted_scopes: 'true',
    prompt: 'select_account'
  });
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

export async function signIn(state, t, byId, showAuthMessage, showToast) {
  const button = byId('welcomeGoogleButton');
  setButtonBusy(button, true);
  showAuthMessage(t('auth.connecting'));
  try {
    // Direct OAuth returns to the current page and avoids the Firebase popup
    // helper, which is blocked by some iframe CSP policies.
    startGoogleOAuthRedirect();
  } catch (error) {
    console.error('Google redirect could not start:', error);
    showAuthMessage(t(authErrorKey(error)));
    showToast(authErrorKey(error));
    setButtonBusy(button, false);
  }
}

export async function resolveRedirectSignIn(state, t, showAuthMessage, showToast) {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const accessToken = hash.get('access_token');
  const error = hash.get('error');
  if (!accessToken && !error) return;
  clearOAuthResponse();
  if (error) {
    const mapped = authErrorKey(error);
    showAuthMessage(t(mapped));
    showToast(mapped);
    return;
  }
  try {
    const provider = new window.firebase.auth.GoogleAuthProvider();
    const credential = provider.credential(null, accessToken);
    await state.auth.signInWithCredential(credential);
  } catch (signInError) {
    console.error('Google credential sign-in failed:', signInError);
    const mapped = authErrorKey(signInError);
    showAuthMessage(t(mapped));
    showToast(mapped);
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
