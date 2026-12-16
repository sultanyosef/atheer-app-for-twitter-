import { bindAccountAuth } from './account-auth.js';
import { authErrorKey, initializeFirebase, keepAuthSession, resolveRedirectSignIn, signOut } from './firebase-auth.js';

const state = {
  user: null,
  profile: null,
  posts: [],
  articles: [],
  videos: [],
  logs: [],
  activeTab: 'posts',
  stream: null,
  recorder: null,
  chunks: [],
  recordingId: null,
  sessionVideos: new Map(),
  toastTimer: null,
  auth: null,
  db: null,
  storage: null,
  accountSetupInProgress: false,
  unsubscribers: []
};

const fallbackMessages = {
  'auth.firebaseError': 'تعذر إكمال تسجيل الدخول عبر Firebase. حاول مرة أخرى.',
  'auth.loginToContinue': 'سجّل الدخول أولاً لتتمكن من النشر أو التفاعل أو بدء البث.',
  'errors.recentLogin': 'انتهت جلسة الأمان. سجّل الدخول مرة أخرى ثم أعد المحاولة.',
  'errors.requiredCredentials': 'أدخل البريد الإلكتروني أو اسم المستخدم وكلمة المرور.',
  'errors.invalidUsername': 'اسم المستخدم يجب أن يكون من 3 إلى 32 حرفاً ومن دون مسافات.',
  'errors.invalidEmail': 'أدخل بريداً إلكترونياً صحيحاً.',
  'errors.weakPassword': 'كلمة المرور ضعيفة. استخدم 6 أحرف على الأقل.',
  'errors.usernameTaken': 'اسم المستخدم مستخدم بالفعل.',
  'errors.wrongCredentials': 'اسم المستخدم أو البريد أو كلمة المرور غير صحيحة.',
  'account.passwordRequired': 'أدخل كلمة مرور لإنشاء تسجيل الدخول.',
  'account.passwordMismatch': 'كلمتا المرور غير متطابقتين.'
};
let fallbackCatalog = {};
const readCatalogValue = (key) => key.split('.').reduce((value, part) => value?.[part], fallbackCatalog);
const interpolate = (message, values) => !values || typeof message !== 'string' ? message : message.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);

const t = (key, values) => {
  const translated = window.miniappI18n?.t?.(key, values);
  if (translated && translated !== key) return translated;
  const fallback = readCatalogValue(key) || fallbackMessages[key];
  return interpolate(fallback || key, values);
};

const byId = (id) => document.getElementById(id);
const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

function usernameKey(value) {
  return String(value || '').trim().toLocaleLowerCase('ar');
}

function validUsername(value) {
  return /^[\p{L}\p{N}][\p{L}\p{N}._-]{2,31}$/u.test(String(value || '').trim());
}

function showToast(key, values) {
  const toast = byId('toast');
  if (!toast) return;
  toast.textContent = t(key, values);
  toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

function showAuthMessage(message) {
  const node = byId('authError');
  if (!node) return;
  node.textContent = message || '';
  node.hidden = !message;
}

function setWorkspaceAccess(isAuthorized) {
  const authScreen = byId('authScreen');
  const appShell = byId('appShell');
  if (authScreen) authScreen.hidden = isAuthorized;
  if (appShell) appShell.hidden = !isAuthorized;
  if (isAuthorized) showAuthMessage('');
}

function showAuthView(view) {
  const activeId = ({ welcome: 'authWelcomeView', login: 'authLoginView', setup: 'authSetupView' })[view] || 'authWelcomeView';
  document.querySelectorAll('.auth-view').forEach((node) => { node.hidden = node.id !== activeId; });
  if (view !== 'setup') showAuthMessage('');
}

function isAuthenticated() { return Boolean(state.user); }

function requireAuthentication() {
  if (isAuthenticated()) return true;
  showToast('auth.loginToContinue');
  setWorkspaceAccess(false);
  showAuthView('login');
  byId('loginIdentifier')?.focus();
  return false;
}

function updateAuthGates() {
  const locked = !isAuthenticated();
  document.querySelectorAll('[data-requires-auth]').forEach((control) => {
    const targets = control.tagName === 'FORM'
      ? control.querySelectorAll('input, textarea, select, button')
      : [control];
    targets.forEach((target) => {
      target.disabled = locked;
      target.setAttribute('aria-disabled', String(locked));
    });
  });
}

function stopSubscriptions() {
  state.unsubscribers.forEach((unsubscribe) => {
    try { unsubscribe(); } catch { /* A closed listener needs no recovery. */ }
  });
  state.unsubscribers = [];
}

function currentAuthor() { return state.profile?.name || state.user?.displayName || t('profile.defaultName'); }
function handleFor(name) { return `@${String(name || '').trim().toLowerCase().replace(/\s+/g, '_').slice(0, 24)}`; }

function formatDate(value) {
  if (value === null || value === undefined || value === '') return '';
  try {
    const date = value?.toDate ? value.toDate() : new Date(value?.seconds ? value.seconds * 1000 : value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
  } catch {
    return '';
  }
}

function renderAvatar(item = {}, sizeClass = '') {
  const avatar = document.createElement('div');
  avatar.className = `avatar ${sizeClass}`.trim();
  const source = item.authorAvatar || item.avatar || '';
  if (source) {
    const image = document.createElement('img');
    image.src = source;
    image.alt = t('profile.avatarAlt');
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    avatar.append(image);
  } else {
    avatar.textContent = (String(item.author || currentAuthor()).trim().charAt(0) || 'أ').toUpperCase();
  }
  return avatar;
}

function makeCardShell(item, kind) {
  const card = document.createElement('article');
  card.className = 'feed-card';
  card.dataset.itemId = item.id;
  card.dataset.kind = kind;
  card.append(renderAvatar(item));
  const content = document.createElement('div');
  content.className = 'card-content';
  const head = document.createElement('div');
  head.className = 'card-head';
  const author = document.createElement('div');
  const name = document.createElement('span');
  name.className = 'author-name';
  name.textContent = item.author || t('profile.defaultName');
  const meta = document.createElement('span');
  meta.className = 'author-handle';
  meta.textContent = `  ${handleFor(item.author || t('profile.defaultName'))}`;
  author.append(name, meta);
  const actions = document.createElement('div');
  const time = document.createElement('span');
  time.className = 'timestamp';
  time.textContent = formatDate(item.createdAt);
  actions.append(time);
  if (item.ownerId === state.user?.uid) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'delete-button';
    del.dataset.action = 'delete';
    del.setAttribute('aria-label', t('actions.delete'));
    del.textContent = t('actions.delete');
    actions.append(del);
  }
  head.append(author, actions);
  content.append(head);
  card.append(content);
  return { card, content };
}

function renderPosts() {
  const feed = byId('postsFeed');
  if (!feed) return;
  feed.replaceChildren();
  state.posts.forEach((post) => {
    const { card, content } = makeCardShell(post, 'posts');
    const text = document.createElement('p');
    text.className = 'card-text';
    text.textContent = post.text || '';
    content.append(text);
    feed.append(card);
  });
  toggleEmpty('posts', state.posts.length === 0);
}

function renderArticles() {
  const feed = byId('articlesFeed');
  if (!feed) return;
  feed.replaceChildren();
  state.articles.forEach((article) => {
    const { card, content } = makeCardShell(article, 'articles');
    const title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = article.title || '';
    const body = document.createElement('p');
    body.className = 'card-text';
    body.textContent = article.content || '';
    content.append(title, body);
    feed.append(card);
  });
  toggleEmpty('articles', state.articles.length === 0);
}

function renderVideos() {
  const feed = byId('videosFeed');
  if (!feed) return;
  feed.replaceChildren();
  state.videos.forEach((video) => {
    const { card, content } = makeCardShell(video, 'videos');
    const title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = video.title || '';
    const link = document.createElement('a');
    link.className = 'video-link';
    link.textContent = video.url || '';
    link.href = /^https?:\/\//i.test(video.url || '') ? video.url : '#';
    link.target = '_blank';
    link.rel = 'noopener';
    content.append(title, link);
    feed.append(card);
  });
  toggleEmpty('videos', state.videos.length === 0);
}

function renderLogs() {
  const feed = byId('logsFeed');
  if (!feed) return;
  feed.replaceChildren();
  state.logs.forEach((log) => {
    const { card, content } = makeCardShell(log, 'logs');
    const title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = log.title || '';
    content.append(title);
    const videoUrl = log.videoUrl || state.sessionVideos.get(log.id);
    if (videoUrl) {
      const video = document.createElement('video');
      video.className = 'video-link';
      video.controls = true;
      video.src = videoUrl;
      content.append(video);
    } else {
      const hint = document.createElement('p');
      hint.className = 'helper-text';
      hint.textContent = t('logs.savedHint');
      content.append(hint);
    }
    feed.append(card);
  });
  toggleEmpty('logs', state.logs.length === 0);
}

function toggleEmpty(section, isEmpty) {
  const feed = byId(`${section}Feed`);
  const empty = byId(`${section}Empty`);
  if (feed) feed.hidden = isEmpty;
  if (empty) empty.hidden = !isEmpty;
}

function renderAll() {
  renderPosts();
  renderArticles();
  renderVideos();
  renderLogs();
}

function listenToCollection(kind, queryBuilder = (collection) => collection.orderBy('createdAt', 'desc').limit(50)) {
  const query = queryBuilder(state.db.collection(kind));
  const unsubscribe = query.onSnapshot((snapshot) => {
    state[kind] = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    if (kind === 'logs') state[kind].sort((a, b) => formatDate(b.createdAt).localeCompare(formatDate(a.createdAt)));
    renderAll();
  }, (error) => {
    console.error(`Could not load ${kind}:`, error);
    showToast('errors.load');
  });
  state.unsubscribers.push(unsubscribe);
}

function subscribeToData() {
  stopSubscriptions();
  listenToCollection('posts');
  listenToCollection('articles');
  listenToCollection('videos');
  listenToCollection('logs', (collection) => collection.where('ownerId', '==', state.user.uid).limit(100));
}

async function loadProfile(user) {
  const reference = state.db.collection('users').doc(user.uid);
  try {
    const snapshot = await reference.get();
    const fallback = {
      name: user.displayName || t('profile.defaultName'),
      bio: '',
      link: '',
      avatar: user.photoURL || '',
      username: ''
    };
    if (snapshot.exists) {
      state.profile = { ...fallback, ...snapshot.data() };
      return;
    }
    state.profile = fallback;
    await reference.set({ ...fallback, email: user.email || '', createdAt: window.firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
  } catch (error) {
    console.error('Could not load profile:', error);
    state.profile = { name: user.displayName || t('profile.defaultName'), bio: '', link: '', avatar: user.photoURL || '', username: '' };
    showToast('errors.load');
  }
}

async function registerWithEmail(event) {
  event.preventDefault();
  if (!state.auth || !state.db) {
    showAuthMessage(t('auth.firebaseMissing'));
    return;
  }
  const username = byId('registerUsername')?.value.trim() || '';
  const email = byId('registerEmail')?.value.trim().toLowerCase() || '';
  const password = byId('registerPassword')?.value || '';
  const confirmation = byId('registerPasswordConfirm')?.value || '';

  if (!validUsername(username)) {
    showAuthMessage(t('errors.invalidUsername'));
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showAuthMessage(t('errors.invalidEmail'));
    return;
  }
  if (password.length < 6) {
    showAuthMessage(t('errors.weakPassword'));
    return;
  }
  if (password !== confirmation) {
    showAuthMessage(t('account.passwordMismatch'));
    return;
  }

  const button = event.currentTarget.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  state.accountSetupInProgress = true;
  showAuthMessage('');

  const key = usernameKey(username);
  let createdUser = null;

  try {
    const aliasDoc = await state.db.collection('usernames').doc(key).get();
    if (aliasDoc.exists) {
      showAuthMessage(t('errors.usernameTaken'));
      showToast('errors.usernameTaken');
      return;
    }

    const credential = await state.auth.createUserWithEmailAndPassword(email, password);
    createdUser = credential.user;
    state.user = createdUser;

    const profileData = {
      name: username,
      username,
      usernameLower: key,
      email,
      bio: '',
      link: '',
      avatar: '',
      createdAt: window.firebase.firestore.FieldValue.serverTimestamp()
    };

    await state.db.collection('users').doc(createdUser.uid).set(profileData, { merge: true });
    await state.db.collection('usernames').doc(key).set({
      uid: createdUser.uid,
      email,
      username,
      usernameLower: key
    });

    state.profile = { ...profileData, createdAt: null };
    enterApplication();
  } catch (error) {
    console.error('Email registration failed:', error);
    const code = error?.code || '';
    let messageKey = authErrorKey(error);
    if (code === 'auth/email-already-in-use') messageKey = 'errors.emailExists';
    else if (code === 'auth/invalid-email') messageKey = 'errors.invalidEmail';
    else if (code === 'auth/weak-password') messageKey = 'errors.weakPassword';
    showAuthMessage(t(messageKey));
    showToast(messageKey);
  } finally {
    state.accountSetupInProgress = false;
    if (button) button.disabled = false;
  }
}

async function handleAuthState(user) {
  if (!user) {
    if (state.accountSetupInProgress) return;
    stopSubscriptions();
    stopCamera();
    state.user = null;
    state.profile = null;
    state.posts = []; state.articles = []; state.videos = []; state.logs = [];
    setWorkspaceAccess(false);
    showAuthView('welcome');
    updateAuthGates();
    return;
  }
  state.user = user;
  if (state.accountSetupInProgress) return;
  await loadProfile(user);
  if (state.accountSetupInProgress || state.user?.uid !== user.uid) return;
  if (!state.profile?.username) {
    setWorkspaceAccess(false);
    showAuthView('setup');
    updateAuthGates();
    return;
  }
  enterApplication();
}

function enterApplication() { if (!state.user) return; setWorkspaceAccess(true); updateAuthGates(); subscribeToData(); renderProfile(); renderAll(); }

async function createDocument(kind, data, successKey) {
  if (!requireAuthentication()) return false;
  try {
    await state.db.collection(kind).add({
      ...data,
      ownerId: state.user.uid,
      author: currentAuthor(),
      authorAvatar: state.profile?.avatar || state.user.photoURL || '',
      createdAt: window.firebase.firestore.FieldValue.serverTimestamp()
    });
    showToast(successKey);
    return true;
  } catch (error) {
    console.error(`Could not create ${kind}:`, error);
    showToast('errors.save');
    return false;
  }
}

async function submitPost(event) {
  event.preventDefault();
  const input = byId('postInput');
  const text = input?.value.trim();
  if (!text) return showToast('errors.requiredPost');
  if (await createDocument('posts', { text }, 'success.post')) {
    input.value = '';
    updateCounter();
  }
}

async function submitArticle(event) {
  event.preventDefault();
  const titleInput = byId('articleTitle');
  const contentInput = byId('articleContent');
  const title = titleInput?.value.trim();
  const content = contentInput?.value.trim();
  if (!title || !content) return showToast('errors.requiredArticle');
  if (await createDocument('articles', { title, content }, 'success.article')) {
    titleInput.value = '';
    contentInput.value = '';
  }
}

async function submitVideo(event) {
  event.preventDefault();
  const titleInput = byId('videoTitle');
  const urlInput = byId('videoUrl');
  const title = titleInput?.value.trim();
  const url = urlInput?.value.trim();
  if (!title || !url || !/^https?:\/\//i.test(url)) return showToast('errors.requiredVideo');
  if (await createDocument('videos', { title, url }, 'success.video')) {
    titleInput.value = '';
    urlInput.value = '';
  }
}

async function handleFeedAction(event) {
  const button = event.target.closest('[data-action="delete"]');
  if (!button) return;
  const card = button.closest('[data-item-id]');
  const kind = card?.dataset.kind;
  const id = card?.dataset.itemId;
  if (!kind || !id || !state.user) return;
  const item = state[kind].find((entry) => entry.id === id);
  if (!item || item.ownerId !== state.user.uid) return showToast('errors.delete');
  try {
    await state.db.collection(kind).doc(id).delete();
    showToast('success.deleted');
  } catch (error) {
    console.error(`Could not delete ${kind}:`, error);
    showToast('errors.delete');
  }
}

function renderProfile() {
  const profile = state.profile || {};
  const name = profile.name || profile.username || t('profile.defaultName');
  const profileName = byId('profileName');
  const profileHandle = byId('profileHandle');
  const profileBio = byId('profileBio');
  const link = byId('profileLink');
  if (profileName) profileName.textContent = name;
  if (profileHandle) profileHandle.textContent = handleFor(profile.username || name);
  if (profileBio) profileBio.textContent = profile.bio || t('profile.emptyBio');
  const validLink = typeof profile.link === 'string' && /^https?:\/\//i.test(profile.link);
  if (link) {
    link.hidden = !validLink;
    if (validLink) { link.href = profile.link; link.textContent = profile.link; }
  }
  const composerAvatar = byId('composerAvatar');
  const profileAvatar = byId('profileAvatar');
  [composerAvatar, profileAvatar].forEach((node) => {
    if (!node) return;
    const replacement = renderAvatar({ author: name, avatar: profile.avatar }, node.classList.contains('avatar-profile') ? 'avatar-profile' : 'avatar-large');
    replacement.id = node.id;
    node.replaceWith(replacement);
  });
  const nameInput = byId('profileNameInput');
  const bioInput = byId('profileBioInput');
  const linkInput = byId('profileLinkInput');
  const usernameInput = byId('accountUsername');
  if (nameInput) nameInput.value = name;
  if (bioInput) bioInput.value = profile.bio || '';
  if (linkInput) linkInput.value = profile.link || '';
  if (usernameInput) usernameInput.value = profile.username || '';
  const status = byId('emailAuthStatus');
  if (status && state.user) status.textContent = t('auth.connected', { name: state.user.displayName || state.user.email || '' });
}

async function submitProfile(event) {
  event.preventDefault();
  if (!requireAuthentication()) return;
  const name = byId('profileNameInput')?.value.trim() || t('profile.defaultName');
  const bio = byId('profileBioInput')?.value.trim() || '';
  const link = byId('profileLinkInput')?.value.trim() || '';
  if (link && !/^https?:\/\//i.test(link)) return showToast('errors.invalidLink');
  let avatar = state.profile?.avatar || state.user.photoURL || '';
  const file = byId('avatarInput')?.files?.[0];
  try {
    if (file) {
      const reference = state.storage.ref().child(`avatars/${state.user.uid}.jpg`);
      await reference.put(file, { contentType: file.type || 'image/jpeg' });
      avatar = await reference.getDownloadURL();
    }
    const nextProfile = { name, bio, link, avatar };
    await state.db.collection('users').doc(state.user.uid).set(nextProfile, { merge: true });
    state.profile = { ...state.profile, ...nextProfile };
    renderProfile();
    renderAll();
    showToast('success.profile');
  } catch (error) {
    console.error('Could not save profile:', error);
    showToast(file ? 'errors.upload' : 'errors.save');
  }
}

function updateCounter() {
  const input = byId('postInput');
  const counter = byId('postCounter');
  if (input && counter) counter.textContent = `${input.value.length}/500`;
}

async function enumerateCameras() {
  const select = byId('cameraSelect');
  if (!select || !navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter((device) => device.kind === 'videoinput');
    const currentValue = select.value;
    select.replaceChildren();
    const defaultOption = document.createElement('option');
    defaultOption.value = '';
    defaultOption.textContent = t('live.defaultCamera');
    select.append(defaultOption);
    cameras.forEach((camera, index) => {
      const option = document.createElement('option');
      option.value = camera.deviceId;
      option.textContent = camera.label || t('live.cameraNumber', { number: index + 1 });
      select.append(option);
    });
    if (currentValue && cameras.some((camera) => camera.deviceId === currentValue)) select.value = currentValue;
  } catch { /* Camera labels are optional. */ }
}

async function startCamera() {
  if (!requireAuthentication()) return;
  if (state.stream) return;
  const status = byId('liveStatus');
  if (!navigator.mediaDevices?.getUserMedia) return showToast('errors.camera');
  try {
    const cameraId = byId('cameraSelect')?.value;
    state.stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { deviceId: { exact: cameraId } } : true, audio: true });
    const video = byId('liveVideo');
    if (video) video.srcObject = state.stream;
    const placeholder = byId('previewPlaceholder');
    if (placeholder) placeholder.hidden = true;
    if (status) status.textContent = t('live.cameraReady');
    await enumerateCameras();
  } catch (error) {
    console.error('Camera error:', error);
    if (status) status.textContent = t('errors.camera');
    showToast('errors.camera');
  }
}

function stopCamera() {
  if (state.recorder && state.recorder.state !== 'inactive') state.recorder.stop();
  state.stream?.getTracks().forEach((track) => track.stop());
  state.stream = null;
  const video = byId('liveVideo');
  if (video) video.srcObject = null;
  const placeholder = byId('previewPlaceholder');
  if (placeholder) placeholder.hidden = false;
  const badge = byId('liveBadge');
  if (badge) badge.hidden = true;
  const toggle = byId('liveToggle');
  if (toggle) toggle.textContent = t('live.start');
  const status = byId('liveStatus');
  if (status) status.textContent = t('live.ready');
}

function toggleRecording() {
  if (!requireAuthentication()) return;
  if (!state.stream) return void startCamera();
  if (state.recorder && state.recorder.state === 'recording') return void state.recorder.stop();
  if (!globalThis.MediaRecorder) return showToast('errors.recorder');
  try { state.recorder = new MediaRecorder(state.stream); } catch { return showToast('errors.recorder'); }
  state.chunks = [];
  state.recordingId = uid();
  state.recorder.ondataavailable = (event) => { if (event.data.size) state.chunks.push(event.data); };
  state.recorder.onstop = finishRecording;
  state.recorder.start(800);
  byId('liveToggle').textContent = t('live.finish');
  byId('liveBadge').hidden = false;
  byId('liveStatus').textContent = t('live.recording');
}

async function finishRecording() {
  const blob = new Blob(state.chunks, { type: 'video/webm' });
  const id = state.recordingId || uid();
  const localUrl = URL.createObjectURL(blob);
  state.sessionVideos.set(id, localUrl);
  let videoUrl = '';
  try {
    const reference = state.storage.ref().child(`live-recordings/${state.user.uid}/${id}.webm`);
    await reference.put(blob, { contentType: 'video/webm' });
    videoUrl = await reference.getDownloadURL();
  } catch (error) {
    console.error('Could not upload recording:', error);
    showToast('errors.upload');
  }
  try {
    await state.db.collection('logs').doc(id).set({
      ownerId: state.user.uid,
      author: currentAuthor(),
      authorAvatar: state.profile?.avatar || state.user.photoURL || '',
      title: t('logs.recordTitle', { date: formatDate(Date.now()) }),
      videoUrl,
      createdAt: window.firebase.firestore.FieldValue.serverTimestamp()
    });
    showToast('success.live');
  } catch (error) {
    console.error('Could not save live log:', error);
    showToast('errors.save');
  }
  state.chunks = [];
  state.recordingId = null;
  state.recorder = null;
  byId('liveToggle').textContent = t('live.start');
  byId('liveBadge').hidden = true;
  byId('liveStatus').textContent = t('live.saved');
}

function switchTab(tab) {
  if (state.activeTab === 'live' && tab !== 'live') stopCamera();
  state.activeTab = tab;
  document.querySelectorAll('.content-section').forEach((section) => section.classList.toggle('active', section.dataset.section === tab));
  document.querySelectorAll('[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  if (tab === 'live' && isAuthenticated()) void startCamera();
  if (tab === 'profile') renderProfile();
}

function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));
  byId('openProfileButton')?.addEventListener('click', () => switchTab('profile'));
  byId('openLoginButton')?.addEventListener('click', () => showAuthView('login'));
  byId('backToWelcomeButton')?.addEventListener('click', () => showAuthView('welcome'));
  byId('authSetupSignOutButton')?.addEventListener('click', () => signOut(state, showToast));
  byId('authGuardButton')?.addEventListener('click', () => {
    setWorkspaceAccess(false);
    showAuthView('login');
  });
  byId('logoutButton')?.addEventListener('click', () => signOut(state, showToast));
  byId('emailRegisterForm')?.addEventListener('submit', registerWithEmail);
  byId('postForm')?.addEventListener('submit', submitPost);
  byId('articleForm')?.addEventListener('submit', submitArticle);
  byId('videoForm')?.addEventListener('submit', submitVideo);
  byId('profileForm')?.addEventListener('submit', submitProfile);
  byId('postInput')?.addEventListener('input', updateCounter);
  byId('cameraSelect')?.addEventListener('change', async () => { stopCamera(); await startCamera(); });
  byId('liveToggle')?.addEventListener('click', toggleRecording);
  byId('cameraStop')?.addEventListener('click', stopCamera);
  ['postsFeed', 'articlesFeed', 'videosFeed', 'logsFeed'].forEach((id) => byId(id)?.addEventListener('click', handleFeedAction));
  bindAccountAuth({ state, t, byId, showToast, showAuthMessage, requireAuthentication, renderProfile, authErrorKey, onAccountReady: enterApplication });
  updateAuthGates();
}

async function boot() {
  bindEvents();
  try {
    initializeFirebase(state);
    await keepAuthSession(state);
    state.auth.onAuthStateChanged((user) => { void handleAuthState(user); });
    await resolveRedirectSignIn(state, t, showAuthMessage, showToast);
  } catch (error) {
    console.error('Firebase initialization failed:', error);
    showAuthMessage(t('auth.firebaseMissing'));
    setWorkspaceAccess(false);
  }
  updateCounter();
}

void boot();
