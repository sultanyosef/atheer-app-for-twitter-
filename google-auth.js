import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyDVjR1knAFnh5AYqHmbU8p1bqSffi8EHgQ",
  authDomain: "atheer-app-98a15.firebaseapp.com",
  projectId: "atheer-app-98a15",
  storageBucket: "atheer-app-98a15.firebasestorage.app",
  messagingSenderId: "222114611427",
  appId: "1:222114611427:web:52af994c8c88c3d67b85d6",
  measurementId: "G-CPT67VQNLX"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export function createGoogleAuth({ t, byId, showToast, getProfile, setProfile, saveProfile, refreshProfile, onAuthStateChange }) {
  let googleUser = null;

  function formatUser(fbUser) {
    if (!fbUser) return null;
    return {
      sub: fbUser.uid,
      uid: fbUser.uid,
      name: fbUser.displayName || fbUser.email || t('profile.defaultName'),
      email: fbUser.email || '',
      picture: fbUser.photoURL || ''
    };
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
    try {
      onAuthStateChange?.(googleUser);
    } catch {
      // Keep the screen usable if a refresh callback fails.
    }
  }

  async function restore() {
    googleUser = null;
    renderStatus();
    notifyAuthState();
  }

  async function signIn() {
    const buttons = [byId('googleSignInButton'), byId('welcomeGoogleButton'), byId('authGuardButton')].filter(Boolean);
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const result = await signInWithPopup(auth, googleProvider);
      googleUser = formatUser(result.user);

      const currentProfile = getProfile() || {};
      setProfile({
        ...currentProfile,
        name: currentProfile.name && currentProfile.name !== t('profile.defaultName')
          ? currentProfile.name
          : googleUser.name,
        avatar: currentProfile.avatar || googleUser.picture
      });
      await saveProfile();
      refreshProfile();
      renderStatus();
      notifyAuthState();
      showToast('auth.success', { name: googleUser.name });
    } catch (error) {
      console.error('Firebase Google sign-in failed:', error);
      showToast('errors.auth');
      const authError = byId('authError');
      if (authError) {
        authError.textContent = t('errors.auth');
        authError.hidden = false;
      }
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }

  async function signOutUser() {
    await signOut(auth);
    googleUser = null;
    renderStatus();
    notifyAuthState();
  }

  function bind() {
    byId('googleSignInButton')?.addEventListener('click', () => {
      if (googleUser) void signOutUser();
      else void signIn();
    });
    onAuthStateChanged(auth, (fbUser) => {
      if (fbUser && !googleUser) {
        googleUser = formatUser(fbUser);
        renderStatus();
      }
    });
    renderStatus();
  }

  async function handleCallback() {
    return googleUser;
  }

  return { bind, restore, renderStatus, signIn, signOut: signOutUser, handleCallback };
}
