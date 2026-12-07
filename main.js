import { createGoogleAuth } from './google-auth.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  doc,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDVjR1knAFnh5AYqHmbU8p1bqSffi8EHgQ",
  authDomain: "atheer-app-98a15.firebaseapp.com",
  projectId: "atheer-app-98a15",
  storageBucket: "atheer-app-98a15.firebasestorage.app",
  messagingSenderId: "222114611427",
  appId: "1:222114611427:web:52af994c8c88c3d67b85d6",
  measurementId: "G-CPT67VQNLX"
};

const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);

const APP_KEYS = {
  profile: 'atheer.profile',
  posts: 'atheer.posts',
  articles: 'atheer.articles',
  videos: 'atheer.videos',
  logs: 'atheer.logs',
  entryMode: 'atheer.entryMode',
  credentials: 'atheer.credentials'
};

const state = {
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
  googleAuth: null,
  currentGoogleUser: null,
  entryMode: 'auth'
};

const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
const byId = (id) => document.getElementById(id);
const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

function showToast(key, values) {
  const toast = byId('toast');
  if (!toast) return;
  const translated = t(key, values);
  toast.textContent = translated === key ? key : translated;
  toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

function showAuthMessage(message) {
  const authError = byId('authError');
  if (!authError) return;
  authError.textContent = message || '';
  authError.hidden = !message;
}

function showSetupError(message) {
  const errEl = byId('setupError');
  if (!errEl) return;
  errEl.textContent = message || '';
  errEl.hidden = !message;
}

async function hashPassword(password) {
  const data = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function getCredentialsStore() {
  try {
    const raw = window.localStorage?.getItem(APP_KEYS.credentials);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCredentialsStore(data) {
  try {
    window.localStorage?.setItem(APP_KEYS.credentials, JSON.stringify(data));
  } catch {
    showToast('errors.save');
  }
}

async function readStore(key, fallback, seed) {
  try {
    const raw = window.miniappsAI?.storage?.getItem
      ? await window.miniappsAI.storage.getItem(key)
      : window.localStorage?.getItem(key);
    if (raw === null || raw === undefined) {
      if (window.miniappsAI?.storage?.setItem) await window.miniappsAI.storage.setItem(key, JSON.stringify(seed));
      else window.localStorage?.setItem(key, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(fallback)
      ? (Array.isArray(parsed) ? parsed : fallback)
      : (parsed && typeof parsed === 'object' ? parsed : fallback);
  } catch (error) {
    console.error(`Could not read ${key}`, error);
    showToast('errors.load');
    return fallback;
  }
}

async function saveStore(key, value) {
  try {
    if (window.miniappsAI?.storage?.setItem) await window.miniappsAI.storage.setItem(key, JSON.stringify(value));
    else window.localStorage?.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Could not save ${key}`, error);
    showToast('errors.save');
    return false;
  }
}

async function readEntryMode() {
  try {
    const raw = window.miniappsAI?.storage?.getItem
      ? await window.miniappsAI.storage.getItem(APP_KEYS.entryMode)
      : window.localStorage?.getItem(APP_KEYS.entryMode);
    return raw === 'google' || raw === 'guest' ? raw : 'auth';
  } catch {
    return 'auth';
  }
}

async function saveEntryMode(mode) {
  try {
    if (window.miniappsAI?.storage?.setItem) await window.miniappsAI.storage.setItem(APP_KEYS.entryMode, mode);
    else window.localStorage?.setItem(APP_KEYS.entryMode, mode);
  } catch {
    showToast('errors.save');
  }
}

function setWorkspaceAccess(isAuthorized) {
  const authScreen = byId('authScreen');
  const setupOverlay = byId('accountSetupOverlay');
  const appShell = byId('appShell');
  if (authScreen) authScreen.hidden = isAuthorized;
  if (setupOverlay && isAuthorized) setupOverlay.hidden = true;
  if (appShell) appShell.hidden = !isAuthorized;
  if (isAuthorized) showAuthMessage('');
}

function openAccountSetup(googleUser) {
  state.currentGoogleUser = googleUser;
  const authScreen = byId('authScreen');
  const setupOverlay = byId('accountSetupOverlay');
  const appShell = byId('appShell');
  const infoEl = byId('setupGoogleInfo');
  const usernameInput = byId('setupUsernameInput');

  if (authScreen) authScreen.hidden = true;
  if (appShell) appShell.hidden = true;
  if (setupOverlay) setupOverlay.hidden = false;

  if (infoEl) {
    infoEl.textContent = `تم تسجيل الدخول عبر Google (${googleUser.email || googleUser.name}). أنشئ اسم مستخدم وكلمة مرور لحسابك:`;
  }

  const credsMap = getCredentialsStore();
  const userKey = googleUser.sub || googleUser.email || 'google_user';
  const existing = credsMap[userKey];

  if (usernameInput && !usernameInput.value) {
    const suggested = (existing?.username || googleUser.email?.split('@')[0] || '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 20);
    usernameInput.value = suggested;
  }
  showSetupError('');
}

async function handleAccountSetupSubmit(event) {
  event.preventDefault();
  const usernameRaw = byId('setupUsernameInput')?.value.trim().toLowerCase() || '';
  const password = byId('setupPasswordInput')?.value || '';
  const confirmPassword = byId('setupConfirmPasswordInput')?.value || '';

  if (!/^[a-z0-9_]{3,24}$/.test(usernameRaw)) {
    showSetupError('اسم المستخدم يجب أن يكون من 3 إلى 24 حرفاً (أحرف إنجليزية، أرقام، أو _).');
    return;
  }
  if (password.length < 6) {
    showSetupError('كلمة المرور يجب أن تتكون من 6 أحرف على الأقل.');
    return;
  }
  if (password !== confirmPassword) {
    showSetupError('كلمتا المرور غير متطابقتين.');
    return;
  }

  const passwordHash = await hashPassword(password);
  const googleUser = state.currentGoogleUser || {};
  const userKey = googleUser.sub || googleUser.email || 'google_user';
  const credsMap = getCredentialsStore();

  credsMap[userKey] = {
    username: usernameRaw,
    passwordHash,
    email: googleUser.email || '',
    updatedAt: Date.now()
  };
  saveCredentialsStore(credsMap);

  state.profile = {
    ...(state.profile || {}),
    username: usernameRaw,
    name: state.profile?.name && state.profile.name !== t('profile.defaultName')
      ? state.profile.name
      : (googleUser.name || usernameRaw)
  };
  await saveStore(APP_KEYS.profile, state.profile);

  const passEl = byId('setupPasswordInput');
  const confirmEl = byId('setupConfirmPasswordInput');
  if (passEl) passEl.value = '';
  if (confirmEl) confirmEl.value = '';

  state.entryMode = 'google';
  await saveEntryMode('google');
  setWorkspaceAccess(true);
  updateAuthGates();
  renderProfile();
  await loadFirestorePosts();
  renderAll();
  showToast('auth.success', { name: state.profile.name });
}

function isAuthenticated() { return state.entryMode === 'google'; }

function requireAuthentication() {
  if (isAuthenticated()) return true;
  showToast('سجّل الدخول بحساب Google أولاً للنشر أو التعليق.');
  byId('authGuardButton')?.focus();
  return false;
}

function updateAuthGates() {
  const guest = !isAuthenticated();
  const guard = byId('authGuard');
  if (guard) guard.hidden = !guest;
  document.querySelectorAll('[data-requires-auth]').forEach((control) => {
    const targets = control.tagName === 'FORM'
      ? control.querySelectorAll('input, textarea, select, button')
      : [control];
    targets.forEach((target) => {
      target.disabled = guest;
      target.setAttribute('aria-disabled', String(guest));
    });
  });
}

function handleAuthStateChange(user) {
  if (user) {
    state.currentGoogleUser = user;
    openAccountSetup(user);
    return;
  }
  state.currentGoogleUser = null;
  if (state.stream || state.recorder) stopCamera();
  if (state.entryMode === 'google') {
    state.entryMode = 'auth';
    void saveEntryMode('auth');
  }
  const setupOverlay = byId('accountSetupOverlay');
  if (setupOverlay) setupOverlay.hidden = true;
  setWorkspaceAccess(state.entryMode === 'guest');
  updateAuthGates();
  void loadFirestorePosts();
}

async function continueAsGuest() {
  state.entryMode = 'guest';
  await saveEntryMode('guest');
  setWorkspaceAccess(true);
  updateAuthGates();
  renderProfile();
  await loadFirestorePosts();
  showToast('أنت الآن في وضع التصفح.');
}

async function triggerGoogleSignIn() {
  showAuthMessage('');
  if (state.googleAuth?.signIn) {
    try {
      await state.googleAuth.signIn();
      return;
    } catch (err) {
      console.error('Google signIn error:', err);
    }
  }
  // دخول مباشر إلى التطبيق كزائر إذا لم يتم إتمام نافذة Google
  await continueAsGuest();
}

function seedData() {
  return {
    profile: { name: t('profile.defaultName'), username: 'atheer_user', bio: t('profile.defaultBio'), link: '', avatar: '' },
    posts: [],
    articles: [],
    videos: [],
    logs: []
  };
}

// جلب المنشورات من Firestore (متاح للزائر وللمسجل)
async function loadFirestorePosts() {
  try {
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(25));
    const snap = await getDocs(q);
    state.posts = snap.docs.map((d) => {
      const data = d.data();
      const createdAtMs = data.createdAt?.toMillis ? data.createdAt.toMillis() : (data.createdAt || Date.now());
      return {
        id: d.id,
        author: data.authorName || data.author || t('profile.defaultName'),
        authorId: data.authorId || '',
        text: data.text || '',
        createdAt: createdAtMs,
        fromFirestore: true
      };
    });
  } catch (err) {
    console.error('Firestore loadPosts error:', err);
  }
  renderPosts();
}

// جلب وعرض تعليقات منشور محدد من Firestore
async function loadFirestoreComments(postId, listEl) {
  listEl.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'helper-text';
  loading.textContent = 'جاري تحميل التعليقات...';
  listEl.append(loading);

  try {
    const q = query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(30));
    const snap = await getDocs(q);
    listEl.replaceChildren();
    if (snap.empty) {
      const empty = document.createElement('p');
      empty.className = 'helper-text';
      empty.textContent = 'لا توجد تعليقات بعد.';
      listEl.append(empty);
      return;
    }
    snap.forEach((cDoc) => {
      const c = cDoc.data();
      const row = document.createElement('div');
      row.className = 'comment-item';
      const who = document.createElement('strong');
      who.textContent = `${c.authorName || 'مستخدم'}: `;
      const body = document.createElement('span');
      body.textContent = c.text || '';
      row.append(who, body);
      listEl.append(row);
    });
  } catch (err) {
    console.error('Firestore loadComments error:', err);
    listEl.replaceChildren();
    const errMsg = document.createElement('p');
    errMsg.className = 'helper-text';
    errMsg.textContent = 'تعذر تحميل التعليقات.';
    listEl.append(errMsg);
  }
}

async function boot(oauthPayload = null) {
  const seed = seedData();
  state.entryMode = await readEntryMode();
  state.profile = await readStore(APP_KEYS.profile, {}, seed.profile);
  state.articles = await readStore(APP_KEYS.articles, [], seed.articles);
  state.videos = await readStore(APP_KEYS.videos, [], seed.videos);
  state.logs = await readStore(APP_KEYS.logs, [], seed.logs);

  state.googleAuth = createGoogleAuth({
    t,
    byId,
    showToast,
    getProfile: () => state.profile,
    setProfile: (profile) => { state.profile = profile; },
    saveProfile: () => saveStore(APP_KEYS.profile, state.profile),
    refreshProfile: renderProfile,
    onAuthStateChange: handleAuthStateChange
  });

  bindEvents();
  try {
    await state.googleAuth.restore();
  } catch (error) {
    console.error('Google restore error:', error);
    showAuthMessage(t('errors.auth'));
  }

  if (oauthPayload) {
    try {
      await state.googleAuth.handleCallback(oauthPayload);
    } catch (error) {
      console.error('OAuth callback error:', error);
      showAuthMessage(error?.message || t('errors.auth'));
    }
  }

  if (!state.currentGoogleUser) {
    setWorkspaceAccess(state.entryMode === 'guest');
  }
  updateAuthGates();
  renderProfile();
  await loadFirestorePosts();
  renderAll();
  updateCounter();
}

function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));
  byId('openProfileButton')?.addEventListener('click', () => switchTab('profile'));
  byId('welcomeGoogleButton')?.addEventListener('click', triggerGoogleSignIn);
  byId('authGuardButton')?.addEventListener('click', triggerGoogleSignIn);
  byId('guestButton')?.addEventListener('click', continueAsGuest);
  byId('accountSetupForm')?.addEventListener('submit', handleAccountSetupSubmit);
  byId('postForm')?.addEventListener('submit', submitPost);
  byId('articleForm')?.addEventListener('submit', submitArticle);
  byId('videoForm')?.addEventListener('submit', submitVideo);
  byId('profileForm')?.addEventListener('submit', submitProfile);
  byId('postInput')?.addEventListener('input', updateCounter);
  byId('cameraSelect')?.addEventListener('change', async () => {
    stopCamera();
    await startCamera();
  });
  byId('liveToggle')?.addEventListener('click', toggleRecording);
  byId('cameraStop')?.addEventListener('click', stopCamera);

  // إظهار / إخفاء كلمة المرور
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = byId(btn.dataset.togglePassword) || byId('setupPasswordInput') || byId('profilePasswordInput');
      if (!input) return;
      const hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      btn.textContent = hidden ? 'إخفاء' : 'إظهار';
    });
  });

  // نسيت كلمة المرور؟
  byId('forgotPasswordBtn')?.addEventListener('click', () => {
    const googleUser = state.currentGoogleUser || {};
    const userKey = googleUser.sub || googleUser.email || 'google_user';
    const credsMap = getCredentialsStore();
    if (credsMap[userKey]) {
      delete credsMap[userKey];
      saveCredentialsStore(credsMap);
    }
    const passEl = byId('setupPasswordInput') || byId('profilePasswordInput');
    const confirmEl = byId('setupConfirmPasswordInput');
    if (passEl) {
      passEl.value = '';
      passEl.focus();
    }
    if (confirmEl) confirmEl.value = '';
    showSetupError('تمت إعادة تعيين كلمة المرور، أدخل كلمة مرور جديدة.');
  });

  state.googleAuth?.bind();
  ['postsFeed', 'articlesFeed', 'videosFeed', 'logsFeed'].forEach((id) => byId(id)?.addEventListener('click', handleFeedAction));
  updateAuthGates();
}

function switchTab(tab) {
  if (state.activeTab === 'live' && tab !== 'live') stopCamera();
  state.activeTab = tab;
  document.querySelectorAll('.content-section').forEach((section) => section.classList.toggle('active', section.dataset.section === tab));
  document.querySelectorAll('[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  if (tab === 'posts') void loadFirestorePosts();
  if (tab === 'live' && isAuthenticated()) void startCamera();
  if (tab === 'profile') renderProfile();
}

function updateCounter() {
  const input = byId('postInput');
  const counter = byId('postCounter');
  if (input && counter) counter.textContent = `${input.value.length}/500`;
}

function currentAuthor() { return state.profile?.name || t('profile.defaultName'); }
function handleFor(name) {
  if (state.profile?.username) return `@${state.profile.username}`;
  return `@${String(name || '').trim().toLowerCase().replace(/\s+/g, '_').slice(0, 24)}`;
}
function formatDate(value) {
  try {
    return new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
  } catch {
    return '';
  }
}

function renderAvatar(sizeClass = '') {
  const avatar = document.createElement('div');
  avatar.className = `avatar ${sizeClass}`.trim();
  if (state.profile?.avatar) {
    const image = document.createElement('img');
    image.src = state.profile.avatar;
    image.alt = t('profile.avatarAlt');
    avatar.append(image);
  } else {
    avatar.textContent = (currentAuthor().trim().charAt(0) || 'أ').toUpperCase();
  }
  return avatar;
}

function makeCardShell(item, kind) {
  const card = document.createElement('article');
  card.className = 'feed-card';
  card.dataset.itemId = item.id;
  card.dataset.kind = kind;
  card.append(renderAvatar());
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
  meta.textContent = `  ${handleFor(item.author || currentAuthor())}`;
  author.append(name, meta);
  const actions = document.createElement('div');
  const time = document.createElement('span');
  time.className = 'timestamp';
  time.textContent = formatDate(item.createdAt);
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'delete-button';
  del.dataset.action = 'delete';
  del.setAttribute('aria-label', t('actions.delete'));
  del.textContent = t('actions.delete');
  actions.append(time, del);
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

    // قسم التعليقات لكل منشور (متاح قراءته للجميع)
    const commentsBox = document.createElement('div');
    commentsBox.className = 'comments-box';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'secondary-button';
    toggleBtn.textContent = 'التعليقات';

    const commentsList = document.createElement('div');
    commentsList.className = 'comments-list';
    commentsList.hidden = true;

    const commentForm = document.createElement('form');
    commentForm.className = 'panel-form comment-form';
    commentForm.hidden = true;

    const commentInput = document.createElement('input');
    commentInput.type = 'text';
    commentInput.maxLength = 300;
    commentInput.placeholder = 'اكتب تعليقاً...';
    commentInput.required = true;

    const commentSubmit = document.createElement('button');
    commentSubmit.type = 'submit';
    commentSubmit.className = 'primary-button';
    commentSubmit.textContent = 'إرسال التعليق';

    commentForm.append(commentInput, commentSubmit);
    commentsBox.append(toggleBtn, commentsList, commentForm);
    content.append(commentsBox);

    toggleBtn.addEventListener('click', async () => {
      const opening = commentsList.hidden;
      commentsList.hidden = !opening;
      commentForm.hidden = !opening || !isAuthenticated();
      if (opening && post.fromFirestore) {
        await loadFirestoreComments(post.id, commentsList);
      }
    });

    commentForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireAuthentication()) return;
      const bodyText = commentInput.value.trim();
      if (!bodyText) return;
      try {
        await addDoc(collection(db, 'posts', post.id, 'comments'), {
          text: bodyText,
          authorId: state.currentGoogleUser?.sub || state.currentGoogleUser?.email || 'user',
          authorName: currentAuthor(),
          createdAt: serverTimestamp()
        });
        commentInput.value = '';
        await loadFirestoreComments(post.id, commentsList);
      } catch (err) {
        console.error('Firestore addComment error:', err);
        showToast('errors.save');
      }
    });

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
    const sessionUrl = state.sessionVideos.get(log.id);
    if (sessionUrl) {
      const video = document.createElement('video');
      video.className = 'video-link';
      video.controls = true;
      video.src = sessionUrl;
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

async function submitPost(event) {
  event.preventDefault();
  if (!requireAuthentication()) return;
  const input = byId('postInput');
  const text = input?.value.trim();
  if (!text) return showToast('errors.requiredPost');

  try {
    await addDoc(collection(db, 'posts'), {
      text,
      authorId: state.currentGoogleUser?.sub || state.currentGoogleUser?.email || 'user',
      authorName: currentAuthor(),
      createdAt: serverTimestamp()
    });
    input.value = '';
    updateCounter();
    await loadFirestorePosts();
    showToast('success.post');
  } catch (err) {
    console.error('Firestore submitPost error:', err);
    showToast('errors.save');
  }
}

async function submitArticle(event) {
  event.preventDefault();
  if (!requireAuthentication()) return;
  const titleInput = byId('articleTitle');
  const contentInput = byId('articleContent');
  const title = titleInput?.value.trim();
  const content = contentInput?.value.trim();
  if (!title || !content) return showToast('errors.requiredArticle');
  state.articles.unshift({ id: uid(), author: currentAuthor(), title, content, createdAt: Date.now() });
  if (await saveStore(APP_KEYS.articles, state.articles)) {
    titleInput.value = '';
    contentInput.value = '';
    renderArticles();
    showToast('success.article');
  }
}

async function submitVideo(event) {
  event.preventDefault();
  if (!requireAuthentication()) return;
  const titleInput = byId('videoTitle');
  const urlInput = byId('videoUrl');
  const title = titleInput?.value.trim();
  const url = urlInput?.value.trim();
  if (!title || !url || !/^https?:\/\//i.test(url)) return showToast('errors.requiredVideo');
  state.videos.unshift({ id: uid(), author: currentAuthor(), title, url, createdAt: Date.now() });
  if (await saveStore(APP_KEYS.videos, state.videos)) {
    titleInput.value = '';
    urlInput.value = '';
    renderVideos();
    showToast('success.video');
  }
}

async function handleFeedAction(event) {
  const button = event.target.closest('[data-action="delete"]');
  if (!button) return;
  const card = button.closest('[data-item-id]');
  const kind = card?.dataset.kind;
  const id = card?.dataset.itemId;
  if (!kind || !id) return;

  if (kind === 'posts') {
    if (!requireAuthentication()) return;
    try {
      await deleteDoc(doc(db, 'posts', id));
      await loadFirestorePosts();
      showToast('success.deleted');
    } catch (err) {
      console.error('Firestore deletePost error:', err);
      showToast('errors.save');
    }
    return;
  }

  const key = APP_KEYS[kind];
  if (!key || !Array.isArray(state[kind])) return;
  state[kind] = state[kind].filter((item) => item.id !== id);
  if (await saveStore(key, state[kind])) {
    renderAll();
    showToast('success.deleted');
  }
}

function renderProfile() {
  const profile = state.profile || {};
  const name = profile.name || t('profile.defaultName');
  const profileName = byId('profileName');
  const profileHandle = byId('profileHandle');
  const profileBio = byId('profileBio');
  const link = byId('profileLink');
  if (profileName) profileName.textContent = name;
  if (profileHandle) profileHandle.textContent = handleFor(name);
  if (profileBio) profileBio.textContent = profile.bio || t('profile.emptyBio');
  const validLink = typeof profile.link === 'string' && /^https?:\/\//i.test(profile.link);
  if (link) {
    link.hidden = !validLink;
    if (validLink) {
      link.href = profile.link;
      link.textContent = profile.link;
    }
  }
  state.googleAuth?.renderStatus();
  const composerAvatar = byId('composerAvatar');
  const profileAvatar = byId('profileAvatar');
  [composerAvatar, profileAvatar].forEach((node) => {
    if (!node) return;
    const replacement = renderAvatar(node.classList.contains('avatar-profile') ? 'avatar-profile' : 'avatar-large');
    replacement.id = node.id;
    node.replaceWith(replacement);
  });
  const nameInput = byId('profileNameInput');
  const bioInput = byId('profileBioInput');
  const linkInput = byId('profileLinkInput');
  if (nameInput) nameInput.value = name;
  if (bioInput) bioInput.value = profile.bio || '';
  if (linkInput) linkInput.value = profile.link || '';
}

async function readAvatar(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('file'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('image'));
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 240;
        const side = Math.min(image.width, image.height);
        const x = (image.width - side) / 2;
        const y = (image.height - side) / 2;
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('canvas'));
        context.drawImage(image, x, y, side, side, 0, 0, 240, 240);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function submitProfile(event) {
  event.preventDefault();
  const name = byId('profileNameInput')?.value.trim() || t('profile.defaultName');
  const bio = byId('profileBioInput')?.value.trim() || '';
  const link = byId('profileLinkInput')?.value.trim() || '';
  if (link && !/^https?:\/\//i.test(link)) return showToast('errors.invalidLink');
  let avatar = state.profile?.avatar || '';
  const file = byId('avatarInput')?.files?.[0];
  if (file) {
    try {
      avatar = await readAvatar(file);
    } catch {
      return showToast('errors.avatar');
    }
  }
  state.profile = { ...(state.profile || {}), name, bio, link, avatar };
  if (await saveStore(APP_KEYS.profile, state.profile)) {
    renderProfile();
    renderAll();
    showToast('success.profile');
  }
}

async function enumerateCameras() {
  const select = byId('cameraSelect');
  if (!select || !navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter((device) => device.kind === 'videoinput');
    const currentValue = select.value;
    select.replaceChildren();
    cameras.forEach((camera, index) => {
      const option = document.createElement('option');
      option.value = camera.deviceId;
      option.textContent = camera.label || t('live.cameraNumber', { number: index + 1 });
      select.append(option);
    });
    if (currentValue && cameras.some((camera) => camera.deviceId === currentValue)) select.value = currentValue;
  } catch {
    // Camera labels are optional.
  }
}

async function startCamera() {
  if (!requireAuthentication()) return;
  if (state.stream) return;
  const status = byId('liveStatus');
  if (!navigator.mediaDevices?.getUserMedia) {
    if (status) status.textContent = t('errors.camera');
    showToast('errors.camera');
    return;
  }
  try {
    const cameraId = byId('cameraSelect')?.value;
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: cameraId ? { deviceId: { exact: cameraId } } : true,
      audio: true
    });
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
  if (state.recorder && state.recorder.state === 'recording') {
    state.recorder.stop();
    return;
  }
  if (!globalThis.MediaRecorder) return showToast('errors.recorder');
  try {
    state.recorder = new MediaRecorder(state.stream);
  } catch {
    return showToast('errors.recorder');
  }
  state.chunks = [];
  state.recordingId = uid();
  state.recorder.ondataavailable = (event) => {
    if (event.data.size) state.chunks.push(event.data);
  };
  state.recorder.onstop = finishRecording;
  state.recorder.start(800);
  const toggle = byId('liveToggle');
  if (toggle) toggle.textContent = t('live.finish');
  const badge = byId('liveBadge');
  if (badge) badge.hidden = false;
  const status = byId('liveStatus');
  if (status) status.textContent = t('live.recording');
}

async function finishRecording() {
  const blob = new Blob(state.chunks, { type: 'video/webm' });
  const id = state.recordingId || uid();
  state.sessionVideos.set(id, URL.createObjectURL(blob));
  const log = {
    id,
    author: currentAuthor(),
    title: t('logs.recordTitle', { date: formatDate(Date.now()) }),
    createdAt: Date.now()
  };
  state.logs.unshift(log);
  await saveStore(APP_KEYS.logs, state.logs);
  state.chunks = []; state.recordingId = null; state.recorder = null;
  const toggle = byId('liveToggle');
  if (toggle) toggle.textContent = t('live.start');
  const badge = byId('liveBadge');
  if (badge) badge.hidden = true;
  const status = byId('liveStatus');
  if (status) status.textContent = t('live.ready');
  renderLogs();
}

boot();
