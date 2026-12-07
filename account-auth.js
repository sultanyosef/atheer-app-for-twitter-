function usernameKey(value) {
  return String(value || '').trim().toLocaleLowerCase('ar');
}

function validUsername(value) {
  return /^[\p{L}\p{N}][\p{L}\p{N}._-]{2,31}$/u.test(String(value || '').trim());
}

export function bindAccountAuth({ state, t, byId, showToast, showAuthMessage, requireAuthentication, renderProfile, authErrorKey }) {
  async function resolveLoginEmail(identifier) {
    const value = String(identifier || '').trim();
    if (value.includes('@')) return value.toLowerCase();
    const key = usernameKey(value);
    if (!key) throw new Error('username_missing');
    try {
      const alias = await state.db.collection('usernames').doc(key).get();
      if (alias.exists && alias.data()?.email) return alias.data().email;
      const snapshot = await state.db.collection('users').where('usernameLower', '==', key).limit(1).get();
      if (!snapshot.empty && snapshot.docs[0].data()?.email) return snapshot.docs[0].data().email;
    } catch (error) {
      console.error('Could not resolve username:', error);
      throw new Error('username_lookup');
    }
    throw new Error('username_not_found');
  }

  function credentialErrorKey(error) {
    if (error?.message === 'username_not_found' || error?.message === 'username_lookup') return 'errors.wrongCredentials';
    if (error?.message === 'username_missing') return 'errors.requiredCredentials';
    if (error?.message === 'username_taken') return 'errors.usernameTaken';
    return authErrorKey(error);
  }

  async function signInWithPassword(event) {
    event.preventDefault();
    const identifier = byId('loginIdentifier')?.value.trim();
    const password = byId('loginPassword')?.value || '';
    if (!identifier || !password) return showAuthMessage(t('errors.requiredCredentials'));
    const button = event.currentTarget.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    showAuthMessage('');
    try {
      const email = await resolveLoginEmail(identifier);
      const result = await state.auth.signInWithEmailAndPassword(email, password);
      showToast('auth.passwordLoginSuccess', { name: result.user.displayName || identifier });
    } catch (error) {
      console.error('Password sign-in failed:', error);
      const key = credentialErrorKey(error);
      showAuthMessage(t(key));
      showToast(key);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function sendPasswordReset() {
    let identifier = byId('loginIdentifier')?.value.trim() || '';
    if (!identifier) identifier = window.prompt(t('auth.resetPasswordPrompt'))?.trim() || '';
    if (!identifier) return;
    try {
      const email = await resolveLoginEmail(identifier);
      await state.auth.sendPasswordResetEmail(email);
      showAuthMessage(t('auth.resetPasswordSent'));
      showToast('auth.resetPasswordSent');
    } catch (error) {
      console.error('Password reset failed:', error);
      const key = error?.message === 'username_not_found' ? 'errors.resetMissing' : credentialErrorKey(error);
      showAuthMessage(t(key));
      showToast(key);
    }
  }

  function togglePasswordVisibility(event) {
    const button = event.currentTarget;
    const input = byId(button.dataset.target);
    if (!input) return;
    const visible = input.type === 'text';
    input.type = visible ? 'password' : 'text';
    const key = visible ? 'auth.showPassword' : 'auth.hidePassword';
    button.textContent = t(key);
    button.setAttribute('aria-label', t(key));
  }

  async function saveAccountCredentials(event) {
    event.preventDefault();
    if (!requireAuthentication()) return;
    const username = byId('accountUsername')?.value.trim() || '';
    const password = byId('accountPassword')?.value || '';
    const confirmation = byId('accountPasswordConfirm')?.value || '';
    const hasPasswordProvider = state.user.providerData?.some((provider) => provider.providerId === 'password');
    if (!validUsername(username)) return showToast('errors.invalidUsername');
    if (!hasPasswordProvider && !password) return showToast('account.passwordRequired');
    if (password && password.length < 6) return showToast('errors.weakPassword');
    if (password && password !== confirmation) return showToast('account.passwordMismatch');
    const button = event.currentTarget.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      const key = usernameKey(username);
      const userReference = state.db.collection('users').doc(state.user.uid);
      const usernameReference = state.db.collection('usernames').doc(key);
      const previousKey = usernameKey(state.profile?.username);
      await state.db.runTransaction(async (transaction) => {
        const existing = await transaction.get(usernameReference);
        if (existing.exists && existing.data()?.uid !== state.user.uid) throw new Error('username_taken');
        if (previousKey && previousKey !== key) transaction.delete(state.db.collection('usernames').doc(previousKey));
        transaction.set(usernameReference, { uid: state.user.uid, email: state.user.email || '', username, usernameLower: key, updatedAt: window.firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
        transaction.set(userReference, { username, usernameLower: key, email: state.user.email || '' }, { merge: true });
      });
      if (password) {
        if (hasPasswordProvider) await state.user.updatePassword(password);
        else await state.user.linkWithCredential(window.firebase.auth.EmailAuthProvider.credential(state.user.email, password));
      }
      state.profile = { ...state.profile, username };
      renderProfile();
      byId('accountPassword').value = '';
      byId('accountPasswordConfirm').value = '';
      showToast('account.saved');
    } catch (error) {
      console.error('Could not save account credentials:', error);
      showToast(credentialErrorKey(error));
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function deleteAccount() {
    if (!state.user || !window.confirm(t('account.deleteConfirm'))) return;
    const uidToDelete = state.user.uid;
    const oldUsername = usernameKey(state.profile?.username);
    try {
      await state.user.delete();
      try {
        if (oldUsername) await state.db.collection('usernames').doc(oldUsername).delete();
        await state.db.collection('users').doc(uidToDelete).delete();
      } catch (cleanupError) {
        console.warn('Account cleanup completed partially:', cleanupError);
      }
      showToast('account.deleted');
    } catch (error) {
      console.error('Could not delete account:', error);
      showToast(error?.code === 'auth/requires-recent-login' ? 'errors.recentLogin' : 'errors.accountDelete');
    }
  }

  byId('credentialsLoginForm')?.addEventListener('submit', signInWithPassword);
  byId('forgotPasswordButton')?.addEventListener('click', sendPasswordReset);
  document.querySelectorAll('[data-password-toggle]').forEach((button) => button.addEventListener('click', togglePasswordVisibility));
  byId('accountSetupForm')?.addEventListener('submit', saveAccountCredentials);
  byId('deleteAccountButton')?.addEventListener('click', deleteAccount);
}
