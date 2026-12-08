function usernameKey(value) {
  return String(value || '').trim().toLocaleLowerCase('ar');
}

function validUsername(value) {
  return /^[\p{L}\p{N}][\p{L}\p{N}._-]{2,31}$/u.test(String(value || '').trim());
}

export function bindAccountAuth({ state, t, byId, showToast, showAuthMessage, requireAuthentication, renderProfile, authErrorKey, onAccountReady }) {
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
    const input = byId('loginIdentifier');
    const identifier = input?.value.trim() || '';
    if (!identifier) {
      showAuthMessage(t('auth.resetPasswordPrompt'));
      input?.focus();
      return;
    }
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
    button.classList.toggle('is-visible', !visible);
    const key = visible ? 'auth.showPassword' : 'auth.hidePassword';
    button.setAttribute('aria-label', t(key));
  }

  function fieldsFor(form) {
    const setup = form?.id === 'accountSetupAuthForm';
    return {
      username: byId(setup ? 'authAccountUsername' : 'accountUsername'),
      password: byId(setup ? 'authAccountPassword' : 'accountPassword'),
      confirmation: byId(setup ? 'authAccountPasswordConfirm' : 'accountPasswordConfirm')
    };
  }

  async function saveAccountCredentials(event) {
    event.preventDefault();
    const currentUser = state.auth?.currentUser || state.user;
    if (!currentUser) {
      requireAuthentication();
      return;
    }
    // Firebase may refresh the user object while returning from Google. Always use
    // the current user so the setup button works after the redirect as well.
    state.user = currentUser;
    const form = event.currentTarget;
    const fields = fieldsFor(form);
    const username = fields.username?.value.trim() || '';
    const password = fields.password?.value || '';
    const confirmation = fields.confirmation?.value || '';
    const hasPasswordProvider = currentUser.providerData?.some((provider) => provider.providerId === 'password');
    if (!validUsername(username)) return showToast('errors.invalidUsername');
    if (!hasPasswordProvider && !password) return showToast('account.passwordRequired');
    if (password && password.length < 6) return showToast('errors.weakPassword');
    if (password && password !== confirmation) return showToast('account.passwordMismatch');
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    state.accountSetupInProgress = true;
    try {
      if (password) {
        if (hasPasswordProvider) {
          // The setup screen may be submitted again after a previous redirect.
          // The password was already linked in that case; do not force a
          // second password update and trigger Firebase's recent-login gate.
          if (form.id !== 'accountSetupAuthForm') await currentUser.updatePassword(password);
        } else {
          try {
            await currentUser.linkWithCredential(window.firebase.auth.EmailAuthProvider.credential(currentUser.email, password));
          } catch (linkError) {
            // A previous click may have linked the password before Firestore
            // finished. Treat that state as success and continue saving the name.
            if (linkError?.code !== 'auth/provider-already-linked') throw linkError;
          }
        }
      }
      const key = usernameKey(username);
      const userReference = state.db.collection('users').doc(currentUser.uid);
      const usernameReference = state.db.collection('usernames').doc(key);
      const previousKey = usernameKey(state.profile?.username);
      try {
        await state.db.runTransaction(async (transaction) => {
          const existing = await transaction.get(usernameReference);
          if (existing.exists && existing.data()?.uid !== currentUser.uid) throw new Error('username_taken');
          if (previousKey && previousKey !== key) transaction.delete(state.db.collection('usernames').doc(previousKey));
          transaction.set(usernameReference, { uid: currentUser.uid, email: currentUser.email || '', username, usernameLower: key, updatedAt: window.firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
          transaction.set(userReference, { username, usernameLower: key, email: currentUser.email || '' }, { merge: true });
        });
      } catch (aliasError) {
        // Some Firebase projects do not yet allow the optional username alias
        // collection. Keep the account usable by saving the profile directly.
        if (aliasError?.message === 'username_taken') throw aliasError;
        console.warn('Username alias could not be saved; keeping the profile username:', aliasError);
        await userReference.set({ username, usernameLower: key, email: currentUser.email || '' }, { merge: true });
      }
      state.profile = { ...state.profile, username };
      renderProfile();
      if (fields.password) fields.password.value = '';
      if (fields.confirmation) fields.confirmation.value = '';
      showToast(form.id === 'accountSetupAuthForm' ? 'auth.setupComplete' : 'account.saved');
      if (form.id === 'accountSetupAuthForm') {
        // Leave the guard before switching screens so a pending auth callback
        // cannot immediately reopen the setup view.
        state.accountSetupInProgress = false;
        await onAccountReady?.();
      }
    } catch (error) {
      console.error('Could not save account credentials:', error);
      const key = credentialErrorKey(error);
      showAuthMessage(t(key));
      showToast(key);
    } finally {
      state.accountSetupInProgress = false;
      if (button) button.disabled = false;
    }
  }

  async function deleteAccount(afterReauthentication = false) {
    if (!state.user || (!afterReauthentication && !window.confirm(t('account.deleteConfirm')))) return;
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
      if (error?.code === 'auth/requires-recent-login' && !afterReauthentication) {
        const provider = state.user.providerData?.find((item) => item.providerId === 'google.com');
        if (provider && state.user.reauthenticateWithRedirect) {
          const params = new URLSearchParams(window.location.search);
          params.set('reauth', 'delete');
          const nextQuery = params.toString();
          window.history.replaceState({}, document.title, `${window.location.pathname}?${nextQuery}${window.location.hash}`);
          try {
            const googleProvider = new window.firebase.auth.GoogleAuthProvider();
            googleProvider.setCustomParameters({ prompt: 'select_account' });
            await state.user.reauthenticateWithRedirect(googleProvider);
            return;
          } catch (reauthError) {
            console.error('Recent Google sign-in failed:', reauthError);
            const key = authErrorKey(reauthError);
            showToast(key);
            return;
          }
        }
      }
      showToast(error?.code === 'auth/requires-recent-login' ? 'errors.recentLogin' : 'errors.accountDelete');
    }
  }

  byId('credentialsLoginForm')?.addEventListener('submit', signInWithPassword);
  byId('forgotPasswordButton')?.addEventListener('click', sendPasswordReset);
  document.querySelectorAll('[data-password-toggle]').forEach((button) => button.addEventListener('click', togglePasswordVisibility));
  byId('accountSetupForm')?.addEventListener('submit', saveAccountCredentials);
  byId('accountSetupAuthForm')?.addEventListener('submit', saveAccountCredentials);
  byId('deleteAccountButton')?.addEventListener('click', deleteAccount);
  state.pendingReauthHandler = async (action) => {
    if (action === 'delete') await deleteAccount(true);
  };
}
