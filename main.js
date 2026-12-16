function setWorkspaceAccess(isAuthorized) {
  const gate = byId('signupGate');
  const appShell = byId('appShell');
  if (gate) gate.hidden = Boolean(isAuthorized);
  if (appShell) appShell.hidden = !isAuthorized;
  if (isAuthorized) showAuthMessage('');
}

async function handleAuthState(user) {
  if (!user || !user.emailVerified) {
    stopSubscriptions();
    stopCamera();
    state.user = null;
    state.profile = null;
    state.posts = []; state.articles = []; state.videos = []; state.logs = [];
    setWorkspaceAccess(false);
    updateAuthGates();
    return;
  }
  state.user = user;
  await loadProfile(user);
  if (state.user?.uid !== user.uid) return;
  setWorkspaceAccess(true);
  updateAuthGates();
  try {
    subscribeToData();
    renderProfile();
    renderAll();
  } catch (error) {
    console.error('Could not initialize workspace:', error);
  }
}
