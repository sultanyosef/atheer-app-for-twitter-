import { createSocial } from './social.js';
import { bindAccountAuth } from './account-auth.js';
import { authErrorKey, initializeFirebase, keepAuthSession, signOut } from './firebase-auth.js';
import { bindEmailAuth, showView, usedPassword } from './auth.js';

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
  unsubscribers: []
};

const fallbackMessages = {
  'auth.firebaseError': 'تعذر إكمال العملية. حاول مرة أخرى.',
  'auth.firebaseMissing': 'تعذر الاتصال بخدمة الدخول.',
  'auth.loginToContinue': 'سجّل الدخول أولاً لتتمكن من النشر أو التفاعل أو بدء البث.',
  'auth.connected': 'متصل: {name}',
  'errors.recentLogin': 'انتهت جلسة الأمان. سجّل الخروج ثم الدخول وأعد المحاولة.',
  'errors.load': 'تعذر تحميل البيانات.',
  'errors.save': 'تعذر الحفظ.',
  'errors.delete': 'تعذر الحذف.',
  'errors.accountDelete': 'تعذر حذف الحساب.',
  'errors.upload': 'تعذر رفع الملف.',
  'errors.camera': 'تعذر تشغيل الكاميرا.',
  'errors.recorder': 'التسجيل غير مدعوم في هذا المتصفح.',
  'errors.requiredPost': 'اكتب المنشور أولاً.',
  'errors.requiredArticle': 'أدخل عنوان المقال ومحتواه.',
  'errors.requiredVideo': 'أدخل عنواناً ورابطاً صحيحاً.',
  'errors.invalidLink': 'الرابط غير صحيح.',
  'success.post': 'نُشر المنشور.',
  'success.article': 'نُشر المقال.',
  'success.video': 'أُضيف الفيديو.',
  'success.deleted': 'تم الحذف.',
  'success.profile': 'حُفظ الملف الشخصي.',
  'success.live': 'حُفظ البث في السجلات.',
  'account.deleteConfirm': 'هل تريد حذف حسابك نهائياً؟',
  'account.deleted': 'تم حذف الحساب.',
  'actions.delete': 'حذف',
  'profile.defaultName': 'مستخدم أثير',
  'profile.avatarAlt': 'الصورة الشخصية',
  'profile.emptyBio': 'لا توجد نبذة بعد.',
  'logs.savedHint': 'التسجيل غير متاح.',
  'logs.recordTitle': 'بث {date}',
  'live.start': 'بدء البث',
  'live.finish': 'إنهاء البث',
  'live.ready': 'جاهز للبث. سيُحفظ التسجيل في السجلات عند الإنهاء.',
  'live.recording': 'جارٍ التسجيل...',
  'live.saved': 'تم حفظ التسجيل.',
  'live.cameraReady': 'الكاميرا جاهزة.',
  'live.defaultCamera': 'الكاميرا الافتراضية',
  'live.cameraNumber': 'كاميرا {number}'
};

const interpolate = (message, values) =>
  !values || typeof message !== 'string'
    ? message
    : message.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);

const t = (key, values) => {
  const translated = window.miniappI18n?.t?.(key, values);
  if (translated && translated !== key) return translated;
  return interpolate(fallbackMessages[key] || key, values);
};

const byId = (id) => document.getElementById(id);
let social;

const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

function showToast(key, values) {
  const toast = byId('toast');
  if (!toast) return;
  toast.textContent = t(key, values);
  toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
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

function isAuthenticated() {
  return Boolean(state.user);
}

function requireAuthentication() {
  if (isAuthenticated()) return true;
  showToast('auth.loginToContinue');
  return false;
}

function updateAuthGates() {
  const locked = !isAuthenticated();
  document.querySelectorAll('[data-requires-auth]').forEach((control) => {
    const targets = control.tagName === 'FORM' ? control.querySelectorAll('input, textarea, select, button') : [control];
    targets.forEach((target) => {
      target.disabled = locked;
      target.setAttribute('aria-disabled', String(locked));
    });
  });
}

function stopSubscriptions() {
  state.unsubscribers.forEach((unsubscribe) => {
    try {
      unsubscribe();
    } catch {
      /* A closed listener needs no recovery. */
    }
  });
  state.unsubscribers = [];
}

function currentAuthor() {
  return state.profile?.name || state.user?.displayName || t('profile.defaultName');
}

function handleFor(name) {
  return `@${String(name || '').trim().toLowerCase().replace(/\s+/g, '_').slice(0, 24)}`;
}

function toTimestamp(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatDate(value) {
  const ms = toTimestamp(value);
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat(window.miniappI18n?.lang || 'ar', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(ms));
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
  meta.textContent = ` ${handleFor(item.author || t('profile.defaultName'))}`;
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
  const items = social.visible('posts');
  items.forEach((post) => {
    const { card, content } = makeCardShell(post, 'posts');
    const text = document.createElement('p');
    text.className = 'card-text';
    text.textContent = post.text || '';
    content.append(text);
    social.decorate(content, post, 'posts');
    feed.append(card);
  });
  toggleEmpty('posts', items.length === 0);
}

function renderArticles() {
  const feed = byId('articlesFeed');
  if (!feed) return;
  feed.replaceChildren();
  const items = social.visible('articles');
  items.forEach((article) => {
    const { card, content } = makeCardShell(article, 'articles');
    const title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = article.title || '';
    const body = document.createElement('p');
    body.className = 'card-text';
    body.textContent = article.content || '';
    content.append(title, body);
    social.decorate(content, article, 'articles');
    feed.append(card);
  });
  toggleEmpty('articles', items.length === 0);
}

function renderVideos() {
  const feed = byId('videosFeed');
  if (!feed) return;
  feed.replaceChildren();
  const items = social.visible('videos');
  items.forEach((video) => {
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
    social.decorate(content, video, 'videos');
    feed.append(card);
  });
  toggleEmpty('videos', items.length === 0);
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
