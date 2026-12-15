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
  if (
    code === 'auth/invalid-api-key' ||
    code === 'auth/invalid-app-credential' ||
    code === 'auth/invalid-configuration'
  ) {
    return 'auth.config';
  }
  if (code === 'auth/network-request-failed' || code === 'network') return 'auth.networkError';
  if (code === 'auth/unauthorized-domain') return 'auth.originError';
  if (code === 'auth/operation-not-allowed') return 'errors.authDisabled';
  if (
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-login-credentials' ||
    code === 'auth/invalid-credential'
  ) {
    return 'errors.wrongCredentials';
  }
  if (code === 'auth/invalid-email') return 'errors.invalidEmail';
  if (code === 'auth/weak-password') return 'errors.weakPassword';
  if (
    code === 'auth/email-already-in-use' ||
    code === 'auth/provider-already-linked' ||
    code === 'auth/credential-already-linked' ||
    code === 'auth/credential-already-in-use'
  ) {
    return 'errors.emailExists';
  }
  if (code === 'auth/too-many-requests') return 'errors.tooManyRequests';
  if (code === 'auth/requires-recent-login') return 'errors.recentLogin';
  return 'auth.firebaseError';
}

export async function resolveRedirectSignIn() {
  return null;
}

export async function signOut(state, showToast) {
  try {
    await state.auth.signOut();
  } catch (error) {
    console.error('Firebase sign-out failed:', error);
    showToast?.('auth.firebaseError');
  }
}
