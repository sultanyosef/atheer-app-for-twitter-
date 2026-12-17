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
    if (['username_not_found', 'username_lookup'].includes(error?.message)) return 'errors.wrongCredentials';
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
    button.setAttribute('aria-label', t(visible ? 'auth.showPassword' : 'auth.hidePassword'));
  }

  function fieldsFor(form) {
    const setup = form?.id === 'accountSetupAuthForm';
    return {
      username: byId(setup ? 'authAccountUsername' : 'accountUsername'),
      password: byId(setup ? 'authAccountPassword' : 'accountPassword'),
      confirmation: byId(setup ? 'authAccountPasswordConfirm' : 'accountPasswordConfirm')
    };
  }

  async function saveUsername(user, username) {
    const key = usernameKey(username);
    const userReference = state.db.collection('users').doc(user.uid);
    const previousKey = usernameKey(state.profile?.username);
    const aliasReference = state.db.collection('usernames').doc(key);
    const existing = await aliasReference.get();
    if (existing.exists && existing.data()?.uid !== user.uid) {
      throw new Error('username_taken');
    }

    const profileData = {
      name: state.profile?.name || username,
      username,
      usernameLower: key,
      email: (user.email || '').toLowerCase()
    };

    await userReference.set(profileData, { merge: true });

    if (previousKey && previousKey !== key) {
      await state.db.collection('usernames').doc(previousKey).delete().catch(() => {});
    }

    await aliasReference.set({
      uid: user.uid,
      email: (user.email || '').toLowerCase(),
      username,
      usernameLower: key
    }, { merge: true });
  }

  async function saveAccountCredentials(event) {
    event.preventDefault();
    const user = state.auth?.currentUser || state.user;
    if (!user) {
      requireAuthentication();
      return;
    }
    state.user = user;
    const form = event.currentTarget;
    const fields = fieldsFor(form);
    const username = fields.username?.value.trim() || '';
    const password = fields.password?.value || '';
    const confirmation = fields.confirmation?.value || '';
    const isSetup = form.id === 'accountSetupAuthForm';
    const hasPasswordProvider = user.providerData?.some((provider) => provider.providerId === 'password');

    if (!validUsername(username)) return showAuthMessage(t('errors.invalidUsername'));
    if (!password && !hasPasswordProvider) return showAuthMessage(t('account.passwordRequired'));
    if (password.length > 0 && password.length < 6) return showAuthMessage(t('errors.weakPassword'));
    if (password && password !== confirmation) return showAuthMessage(t('account.passwordMismatch'));

    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    state.accountSetupInProgress = true;
    showAuthMessage('');

    try {
      if (password && !hasPasswordProvider) {
        const credential = window.firebase.auth.EmailAuthProvider.credential(user.email, password);
        try {
          await user.linkWithCredential(credential);
        } catch (error) {
          if (error?.code === 'auth/provider-already-linked') {
            await user.updatePassword(password);
          } else if (error?.code === 'auth/requires-recent-login') {
            showAuthMessage(t('errors.recentLogin'));
            showToast('errors.recentLogin');
            return;
          } else {
            throw error;
          }
        }
      } else if (password && !isSetup && hasPasswordProvider) {
        try {
          await user.updatePassword(password);
        } catch (error) {
          if (error?.code === 'auth/requires-recent-login') {
            showAuthMessage(t('errors.recentLogin'));
            showToast('errors.recentLogin');
            return;
          }
          throw error;
        }
      }

      await saveUsername(user, username);
      state.profile = {
        ...(state.profile || {}),
        name: state.profile?.name || username,
        username,
        usernameLower: usernameKey(username),
        email: (user.email || '').toLowerCase()
      };
      renderProfile();
      if (fields.password) fields.password.value = '';
      if (fields.confirmation) fields.confirmation.value = '';
      showToast(isSetup ? 'auth.setupComplete' : 'account.saved');
      if (isSetup) await onAccountReady?.();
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

  async function deleteAccount() {
    const user = state.auth?.currentUser || state.user;
    if (!user || !window.confirm(t('account.deleteConfirm'))) return;
    try {
      // Firebase يشترط دخولاً حديثاً للحذف، فنتحقق قبل حذف أي بيانات
      const lastSignIn = Date.parse(user.metadata?.lastSignInTime) || 0;
      if (Date.now() - lastSignIn > 4 * 60 * 1000) {
        showToast('errors.recentLogin');
        return;
      }

      // نحذف البيانات والمستخدم ما زال مسجلاً حتى تسمح القواعد بذلك
      const userReference = state.db.collection('users').doc(user.uid);
      const profile = await userReference.get();
      const key = usernameKey(profile.data()?.username || state.profile?.username);
      const batch = state.db.batch();
      if (key) {
        const aliasReference = state.db.collection('usernames').doc(key);
        const alias = await aliasReference.get();
        if (alias.exists && alias.data()?.uid === user.uid) batch.delete(aliasReference);
      }
      batch.delete(userReference);
      batch.delete(state.db.collection('profiles').doc(user.uid));
      await batch.commit();

      await user.delete();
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
  byId('accountSetupAuthForm')?.addEventListener('submit', saveAccountCredentials);
  byId('deleteAccountButton')?.addEventListener('click', deleteAccount);
}
