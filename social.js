// أثير — المتابعة والإعجاب وإعادة النشر والتعليقات والحظر والإبلاغ والإدارة
import { extractTags } from './media.js';

// مفتاح Web3Forms نفسه المستخدم في صفحة اتصل بنا
const REPORT_KEY = 'b469a45c-552c-47b5-9e05-c8deb8ff3dbd';
const KINDS = ['posts', 'articles', 'videos'];
const L = (ar, en) => (window.miniappI18n?.lang === 'en' ? en : ar);
const stamp = () => window.firebase.firestore.FieldValue.serverTimestamp();
const millis = (v) => v?.toMillis?.() ?? (v?.seconds ? v.seconds * 1000 : Number(v) || 0);

export function createSocial({ state, byId, switchTab, renderAll, onBanned, onTag }) {
  const mediaNodes = new Map();
  let data;
  let unsubscribers = [];
  let targetUnsubscribers = [];

  function reset() {
    data = {
      likes: {}, reposts: {}, comments: {}, following: new Set(), followers: 0,
      blocked: new Map(), admin: false, status: null, reports: [], moderated: [],
      openThreads: new Set(), drafts: new Map(), editing: null, idsKey: '', followingOnly: false
    };
  }
  reset();

  const me = () => state.user?.uid;
  const col = (name) => state.db.collection(name);
  const myName = () => state.profile?.name || state.profile?.username || L('مستخدم أثير', 'Atheer user');
  const suspended = () => data.status?.status === 'suspended' && millis(data.status.until) > Date.now();
  const banned = () => data.status?.status === 'banned';

  function notify(text) {
    const toast = byId('toast');
    if (!toast) return;
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
  }

  function canWrite() {
    if (!banned() && !suspended()) return true;
    notify(L('حسابك موقوف ولا يمكنك النشر أو التفاعل.', 'Your account is suspended.'));
    return false;
  }

  async function run(task, done) {
    try {
      await task();
      if (done) notify(done);
    } catch (error) {
      console.error(error);
      notify(error.code === 'permission-denied' ? L('غير مسموح بهذا الإجراء.', 'Not allowed.') : L('تعذر تنفيذ الإجراء.', 'Action failed.'));
    }
  }

  function listen(list, query, apply) {
    list.push(query.onSnapshot((snapshot) => { apply(snapshot); refresh(); }, (error) => console.error('Social listener failed:', error)));
  }

  const docs = (snapshot) => snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));

  // ---------- الاشتراكات ----------
  function start() {
    stop();
    const uid = me();
    publishProfile();
    listen(unsubscribers, col('follows').where('followerId', '==', uid), (s) => { data.following = new Set(docs(s).map((f) => f.followedId)); });
    listen(unsubscribers, col('follows').where('followedId', '==', uid), (s) => { data.followers = s.docs.length; });
    listen(unsubscribers, col('blocks').where('blockerId', '==', uid), (s) => { data.blocked = new Map(docs(s).map((b) => [b.blockedId, b.blockedName])); });
    unsubscribers.push(col('moderation').doc(uid).onSnapshot((doc) => {
      data.status = doc.exists ? doc.data() : null;
      if (banned()) onBanned();
      else refresh();
    }, (error) => console.error(error)));
    // المشرف وحده تسمح له القواعد بقراءة البلاغات
    col('reports').limit(1).get().then(() => {
      if (me() !== uid) return;
      data.admin = true;
      buildAdmin();
      listen(unsubscribers, col('reports').orderBy('createdAt', 'desc').limit(100), (s) => { data.reports = docs(s); });
      listen(unsubscribers, col('moderation'), (s) => { data.moderated = docs(s); });
      refresh();
    }).catch((error) => { if (error.code !== 'permission-denied') console.warn('Admin check failed:', error); });
  }

  // ملف عام للبحث: الاسم واسم المستخدم فقط، دون البريد
  function publishProfile() {
    const { username, name, avatar } = state.profile || {};
    if (!me() || !username) return;
    col('profiles').doc(me()).set({ username, usernameLower: username.toLocaleLowerCase('ar'), name: name || username, avatar: avatar || '' })
      .catch((error) => console.warn('Could not publish profile:', error));
  }

  // حذف المحتوى مع ملفه المرفوع
  async function removeContent(kind, id) {
    const ref = col(kind).doc(id);
    const path = (await ref.get()).data()?.mediaPath;
    await ref.delete();
    if (path) await state.storage.ref().child(path).delete().catch((e) => console.warn(e));
  }

  function stop() {
    mediaNodes.clear();
    [...unsubscribers, ...targetUnsubscribers].forEach((u) => u());
    unsubscribers = [];
    targetUnsubscribers = [];
    reset();
    byId('adminSection')?.remove();
    byId('adminTab')?.remove();
  }

  // الإعجابات والتعليقات للمنشورات المعروضة فقط
  function sync() {
    if (!me()) return;
    const ids = KINDS.flatMap((kind) => state[kind].map((item) => item.id)).sort();
    if (ids.join() === data.idsKey) return;
    data.idsKey = ids.join();
    targetUnsubscribers.forEach((u) => u());
    targetUnsubscribers = [];
    const chunks = [];
    for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
    ['likes', 'reposts', 'comments'].forEach((name) => {
      data[name] = {};
      chunks.forEach((chunk) => {
        listen(targetUnsubscribers, col(name).where('targetId', 'in', chunk), (s) => {
          chunk.forEach((id) => { data[name][id] = []; });
          docs(s).forEach((entry) => data[name][entry.targetId]?.push(entry));
        });
      });
    });
  }

  let queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!me()) return;
      const focused = document.activeElement?.dataset?.draft;
      renderAll();
      renderProfileExtras();
      renderAdmin();
      if (focused) document.querySelector(`[data-draft="${focused}"]`)?.focus();
    });
  }

  // ---------- ما يظهر في الصفحة ----------
  function visible(kind) {
    let items = state[kind].filter((item) => !data.blocked.has(item.ownerId) && (data.admin || !item.hidden));
    if (kind !== 'posts') return items;
    if (data.followingOnly) {
      items = items.filter((item) => item.ownerId === me() || data.following.has(item.ownerId)
        || (data.reposts[item.id] || []).some((r) => data.following.has(r.uid)));
    }
    // إعادة النشر ترفع المنشور إلى الأعلى
    const latest = (item) => Math.max(millis(item.createdAt), ...(data.reposts[item.id] || [])
      .filter((r) => r.uid === me() || data.following.has(r.uid)).map((r) => millis(r.createdAt)));
    return [...items].sort((a, b) => latest(b) - latest(a));
  }

  function button(text, onClick, className = '') {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = `social-button ${className}`.trim();
    node.textContent = text;
    node.addEventListener('click', onClick);
    return node;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function toggle(name, item, kind) {
    if (!canWrite()) return;
    const ref = col(name).doc(`${item.id}_${me()}`);
    const exists = (data[name][item.id] || []).some((e) => e.uid === me());
    run(() => (exists ? ref.delete() : ref.set({ targetId: item.id, targetKind: kind, targetOwnerId: item.ownerId, uid: me(), name: myName(), createdAt: stamp() })));
  }

  function follow(userId) {
    if (!canWrite()) return;
    const ref = col('follows').doc(`${me()}_${userId}`);
    return run(() => (data.following.has(userId) ? ref.delete() : ref.set({ followerId: me(), followedId: userId, createdAt: stamp() })));
  }

  function block(userId, name) {
    if (!window.confirm(L(`حظر ${name}؟ لن ترى منشوراته ولن يستطيع التفاعل معك.`, `Block ${name}?`))) return;
    run(async () => {
      await col('blocks').doc(`${me()}_${userId}`).set({ blockerId: me(), blockedId: userId, blockedName: name, createdAt: stamp() });
      await col('follows').doc(`${me()}_${userId}`).delete().catch(() => {});
      await col('follows').doc(`${userId}_${me()}`).delete().catch(() => {});
    }, L('تم الحظر.', 'Blocked.'));
  }

  function report(type, targetId, targetOwnerId, text) {
    const reason = window.prompt(L('سبب الإبلاغ:', 'Reason for reporting:'))?.trim();
    if (!reason) return;
    col('reports').doc(`${type}_${targetId}_${me()}`)
      .set({ type, targetId, targetOwnerId, text: String(text || '').slice(0, 300), reason: reason.slice(0, 300), reporterId: me(), createdAt: stamp() })
      .then(() => {
        notify(L('وصل بلاغك.', 'Report sent.'));
        emailReport(type, targetId, reason, text);
      })
      .catch((error) => {
        console.error(error);
        notify(error.code === 'permission-denied' ? L('سبق أن أبلغت عنه، أو غير مسموح.', 'Already reported or not allowed.') : L('تعذر الإبلاغ.', 'Could not report.'));
      });
  }

  // تنبيه المشرف بالبريد. فشله لا يلغي البلاغ المحفوظ في قاعدة البيانات
  function emailReport(type, targetId, reason, text) {
    fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        access_key: REPORT_KEY,
        subject: 'بلاغ جديد في أثير',
        message: `النوع: ${type}\nالمعرّف: ${targetId}\nالسبب: ${reason}\nالمحتوى: ${String(text || '').slice(0, 300)}`
      })
    }).catch((error) => console.warn('Report email failed:', error));
  }

  // ---------- الإدارة ----------
  function moderate(userId, status, name = '') {
    if (userId === me()) return notify(L('لا يمكنك إيقاف حسابك.', 'You cannot suspend yourself.'));
    const ref = col('moderation').doc(userId);
    if (!status) return run(() => ref.delete(), L('أُلغي الإيقاف.', 'Restored.'));
    const entry = { status, name, updatedAt: stamp() };
    if (status === 'suspended') {
      const days = Number(window.prompt(L('مدة التعليق بالأيام:', 'Suspend for how many days?'), '7'));
      if (!(days > 0)) return;
      entry.until = window.firebase.firestore.Timestamp.fromMillis(Date.now() + days * 86400000);
    } else if (!window.confirm(L(`حظر الحساب ${name} نهائياً؟`, `Ban ${name}?`))) return;
    run(() => ref.set(entry), L('تم.', 'Done.'));
  }

  const setHidden = (kind, id, hidden) => run(() => col(kind).doc(id).update({ hidden }), L('تم.', 'Done.'));

  function adminButtons(kind, item, name) {
    return [
      button(item.hidden ? L('إظهار', 'Unhide') : L('تعليق (إخفاء)', 'Hide'), () => setHidden(kind, item.id, !item.hidden), 'admin'),
      button(L('تعليق الحساب', 'Suspend user'), () => moderate(item.ownerId, 'suspended', name), 'admin'),
      button(L('حظر الحساب', 'Ban user'), () => moderate(item.ownerId, 'banned', name), 'admin')
    ];
  }

  // ---------- التعديل ----------
  const FIELDS = { posts: [['text', 500]], articles: [['title', 100], ['content', 3000]], videos: [['title', 120], ['url', 500]] };

  function editor(kind, item) {
    const form = element('form', 'social-editor');
    FIELDS[kind].forEach(([field, max]) => {
      const key = `edit_${item.id}_${field}`;
      const input = document.createElement(field === 'text' || field === 'content' ? 'textarea' : 'input');
      input.maxLength = max;
      input.required = !(field === 'text' && item.mediaUrl);
      input.name = field;
      input.dataset.draft = key;
      input.value = data.drafts.get(key) ?? item[field] ?? '';
      input.addEventListener('input', () => data.drafts.set(key, input.value));
      form.append(input);
    });
    const close = () => {
      FIELDS[kind].forEach(([field]) => data.drafts.delete(`edit_${item.id}_${field}`));
      data.editing = null;
      refresh();
    };
    const save = element('button', 'social-button', L('حفظ', 'Save'));
    save.type = 'submit';
    form.append(save, button(L('إلغاء', 'Cancel'), close));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!canWrite()) return;
      const changes = Object.fromEntries(FIELDS[kind].map(([field]) => [field, form.elements[field].value.trim()]));
      if (Object.entries(changes).some(([field, v]) => !v && !(field === 'text' && item.mediaUrl))) return;
      if (kind === 'posts') changes.tags = extractTags(changes.text);
      if (changes.url && !/^https?:\/\//i.test(changes.url)) return notify(L('الرابط غير صحيح.', 'Invalid link.'));
      run(async () => {
        await col(kind).doc(item.id).update({ ...changes, editedAt: stamp() });
        close();
      });
    });
    return form;
  }

  // ---------- التعليقات ----------
  function thread(kind, item) {
    const box = element('div', 'social-thread');
    const list = (data.comments[item.id] || [])
      .filter((c) => !data.blocked.has(c.uid) && (data.admin || !c.hidden))
      .sort((a, b) => millis(a.createdAt) - millis(b.createdAt));
    list.forEach((comment) => {
      const row = element('div', comment.hidden ? 'social-comment is-hidden' : 'social-comment');
      row.append(element('strong', '', comment.name), element('p', '', comment.text));
      const actions = element('div', 'social-actions');
      const mine = comment.uid === me();
      if (mine) {
        actions.append(button(L('تعديل', 'Edit'), () => {
          const text = window.prompt(L('عدّل تعليقك:', 'Edit comment:'), comment.text)?.trim();
          if (text && canWrite()) run(() => col('comments').doc(comment.id).update({ text: text.slice(0, 300), editedAt: stamp() }));
        }));
      }
      if (mine || item.ownerId === me() || data.admin) {
        actions.append(button(L('حذف', 'Delete'), () => {
          if (window.confirm(L('حذف التعليق؟', 'Delete comment?'))) run(() => col('comments').doc(comment.id).delete());
        }));
      }
      if (!mine) {
        actions.append(
          button(L('إبلاغ', 'Report'), () => report('comments', comment.id, comment.uid, comment.text)),
          button(L('حظر', 'Block'), () => block(comment.uid, comment.name)));
        if (data.admin) actions.append(...adminButtons('comments', { ...comment, ownerId: comment.uid }, comment.name));
      }
      row.append(actions);
      box.append(row);
    });
    const form = element('form', 'social-editor');
    const input = document.createElement('input');
    input.maxLength = 300;
    input.placeholder = L('اكتب تعليقاً...', 'Write a comment...');
    input.dataset.draft = `comment_${item.id}`;
    input.value = data.drafts.get(input.dataset.draft) || '';
    input.addEventListener('input', () => data.drafts.set(input.dataset.draft, input.value));
    const send = element('button', 'social-button', L('إرسال', 'Send'));
    send.type = 'submit';
    form.append(input, send);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || !canWrite()) return;
      data.drafts.delete(input.dataset.draft);
      input.value = '';
      run(() => col('comments').add({ targetId: item.id, targetKind: kind, targetOwnerId: item.ownerId, uid: me(), name: myName(), text, createdAt: stamp() }));
    });
    box.append(form);
    return box;
  }

  // الهاشتاقات قابلة للضغط
  function linkTags(node, text) {
    node.replaceChildren(...String(text || '').split(/(#[\p{L}\p{M}\p{N}_]+)/u).map((part) => {
      if (!/^#[\p{L}\p{M}\p{N}_]+$/u.test(part)) return document.createTextNode(part);
      const tag = button(part, () => onTag(part.slice(1).toLocaleLowerCase('ar')));
      tag.className = 'hashtag';
      return tag;
    }));
  }

  // نعيد استخدام العنصر نفسه حتى لا يتوقف الفيديو عند تحديث الصفحة
  function showMedia(content, item) {
    if (!item.mediaUrl || !/^https?:\/\//i.test(item.mediaUrl)) return;
    let node = mediaNodes.get(item.id);
    if (!node) {
      node = document.createElement(item.mediaType === 'video' ? 'video' : 'img');
      node.className = 'card-media';
      node.src = item.mediaUrl;
      if (item.mediaType === 'video') { node.controls = true; node.playsInline = true; node.preload = 'metadata'; }
      else node.alt = item.text || '';
      mediaNodes.set(item.id, node);
    }
    content.querySelector('.video-link')?.remove();
    content.append(node);
  }

  // يضاف أسفل كل منشور ومقال وفيديو
  function decorate(content, item, kind) {
    content.querySelectorAll('.card-text, .card-title').forEach((node) => linkTags(node, node.textContent));
    showMedia(content, item);
    if (!me()) return;
    const mine = item.ownerId === me();
    if (item.hidden) content.append(element('p', 'social-note', L('مخفي من الإدارة', 'Hidden by admin')));
    if (item.editedAt) content.append(element('p', 'social-note', L('(مُعدّل)', '(edited)')));
    const reposters = (data.reposts[item.id] || []).filter((r) => data.following.has(r.uid) || r.uid === me());
    if (reposters.length) content.prepend(element('p', 'social-note', `⟲ ${L('أعاد نشره', 'Reposted by')} ${reposters[0].name}`));
    if (data.editing === item.id) content.append(editor(kind, item));

    const likes = data.likes[item.id] || [];
    const reposts = data.reposts[item.id] || [];
    const comments = (data.comments[item.id] || []).filter((c) => !c.hidden && !data.blocked.has(c.uid));
    const bar = element('div', 'social-actions');
    bar.append(
      button(`♥ ${likes.length}`, () => toggle('likes', item, kind), likes.some((e) => e.uid === me()) ? 'on' : ''),
      button(`⟲ ${reposts.length}`, () => toggle('reposts', item, kind), reposts.some((e) => e.uid === me()) ? 'on' : ''),
      button(`💬 ${comments.length}`, () => {
        if (!data.openThreads.delete(item.id)) data.openThreads.add(item.id);
        refresh();
      }));
    if (mine) {
      bar.append(button(L('تعديل', 'Edit'), () => { data.editing = item.id; refresh(); }));
    } else {
      const name = item.author || '';
      bar.append(
        button(data.following.has(item.ownerId) ? L('إلغاء المتابعة', 'Unfollow') : L('متابعة', 'Follow'), () => follow(item.ownerId)),
        button(L('إبلاغ', 'Report'), () => report(kind, item.id, item.ownerId, item.text || item.title)),
        button(L('حظر', 'Block'), () => block(item.ownerId, name)));
      if (data.admin) {
        bar.append(...adminButtons(kind, item, name), button(L('حذف', 'Delete'), () => {
          if (window.confirm(L('حذف نهائي؟', 'Delete permanently?'))) run(() => removeContent(kind, item.id));
        }, 'admin'));
      }
    }
    content.append(bar);
    if (data.openThreads.has(item.id)) content.append(thread(kind, item));
  }

  // ---------- الملف الشخصي: الأعداد والمحظورون ----------
  function renderProfileExtras() {
    const host = byId('profileSection')?.querySelector('.profile-card');
    if (!host) return;
    let box = byId('socialProfile');
    if (!box) {
      box = element('div', '');
      box.id = 'socialProfile';
      host.append(box);
    }
    box.replaceChildren(element('p', '', `${data.following.size} ${L('أتابعهم', 'Following')} · ${data.followers} ${L('متابِع', 'Followers')}`));
    data.blocked.forEach((name, userId) => {
      const row = element('div', 'social-actions');
      row.append(element('span', '', `${L('محظور', 'Blocked')}: ${name}`),
        button(L('إلغاء الحظر', 'Unblock'), () => run(() => col('blocks').doc(`${me()}_${userId}`).delete())));
      box.append(row);
    });
  }

  // ---------- قسم الإدارة (يظهر للمشرف فقط) ----------
  function buildAdmin() {
    if (byId('adminSection')) return;
    const tab = element('button', 'tab-button', L('الإدارة', 'Admin'));
    tab.id = 'adminTab';
    tab.type = 'button';
    tab.dataset.tab = 'admin';
    tab.addEventListener('click', () => switchTab('admin'));
    document.querySelector('.tab-bar').append(tab);
    const section = element('section', 'content-section');
    section.id = 'adminSection';
    section.dataset.section = 'admin';
    const form = element('form', 'social-editor');
    const input = document.createElement('input');
    input.placeholder = L('ابحث باسم المستخدم', 'Find by username');
    const find = element('button', 'social-button', L('بحث', 'Search'));
    find.type = 'submit';
    const result = element('div', 'social-actions');
    form.append(input, find);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const key = input.value.trim().toLocaleLowerCase('ar');
      if (!key || key.includes('/')) return;
      run(async () => {
        const doc = await col('usernames').doc(key).get();
        result.replaceChildren();
        if (!doc.exists) return result.append(element('span', '', L('لا يوجد حساب بهذا الاسم.', 'No such user.')));
        const { uid } = doc.data();
        result.append(element('strong', '', key),
          button(L('تعليق', 'Suspend'), () => moderate(uid, 'suspended', key)),
          button(L('حظر', 'Ban'), () => moderate(uid, 'banned', key)),
          button(L('إلغاء الإيقاف', 'Restore'), () => moderate(uid, null)));
      });
    });
    const lists = element('div', '');
    lists.id = 'adminLists';
    section.append(form, result, lists);
    document.querySelector('main').append(section);
  }

  function renderAdmin() {
    const lists = byId('adminLists');
    if (!data.admin || !lists) return;
    lists.replaceChildren(element('h3', '', `${L('البلاغات', 'Reports')} (${data.reports.length})`));
    data.reports.forEach((r) => {
      const row = element('div', 'social-comment');
      row.append(element('strong', '', `${r.type}: ${r.reason}`), element('p', '', r.text));
      const actions = element('div', 'social-actions');
      const dismiss = () => col('reports').doc(r.id).delete();
      actions.append(
        button(L('إخفاء المحتوى', 'Hide content'), () => setHidden(r.type, r.targetId, true)),
        button(L('حذف المحتوى', 'Delete content'), () => {
          if (window.confirm(L('حذف نهائي؟', 'Delete permanently?'))) run(async () => { await removeContent(r.type, r.targetId); await dismiss(); });
        }),
        button(L('تعليق الحساب', 'Suspend user'), () => moderate(r.targetOwnerId, 'suspended')),
        button(L('حظر الحساب', 'Ban user'), () => moderate(r.targetOwnerId, 'banned')),
        button(L('تجاهل البلاغ', 'Dismiss'), () => run(dismiss)));
      row.append(actions);
      lists.append(row);
    });
    lists.append(element('h3', '', L('الحسابات الموقوفة', 'Suspended and banned')));
    data.moderated.forEach((m) => {
      const row = element('div', 'social-actions');
      const label = m.status === 'banned' ? L('محظور', 'Banned') : `${L('معلّق حتى', 'Suspended until')} ${new Date(millis(m.until)).toLocaleDateString()}`;
      row.append(element('span', '', `${m.name || m.id} — ${label}`), button(L('إلغاء الإيقاف', 'Restore'), () => moderate(m.id, null)));
      lists.append(row);
    });
  }

  // تبويب "للجميع / أتابعهم"
  const feedSwitch = element('div', 'social-actions');
  const all = button('', () => choose(false));
  const followed = button('', () => choose(true));
  function choose(value) {
    data.followingOnly = value;
    label();
    refresh();
  }
  function label() {
    all.textContent = L('للجميع', 'For you');
    followed.textContent = L('أتابعهم', 'Following');
    all.classList.toggle('on', !data.followingOnly);
    followed.classList.toggle('on', data.followingOnly);
  }
  feedSwitch.append(all, followed);
  byId('postsFeed')?.before(feedSwitch);
  label();
  window.addEventListener('langchange', () => {
    label();
    const tab = byId('adminTab');
    if (tab) tab.textContent = L('الإدارة', 'Admin');
    refresh();
  });

  const style = document.createElement('style');
  style.textContent = `
    .social-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}
    .social-button{font:inherit;font-size:13px;background:transparent;color:inherit;border:1px solid rgba(128,160,170,.35);border-radius:999px;padding:4px 12px;cursor:pointer}
    .social-button.on{background:#5eead4;border-color:#5eead4;color:#07131b;font-weight:700}
    .social-button.admin{border-color:#f59e0b}
    .social-editor{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    .social-editor input,.social-editor textarea{flex:1 1 200px;min-width:0;font:inherit;padding:8px;border-radius:10px}
    .social-thread,.social-comment{margin-top:10px;border-inline-start:2px solid rgba(128,160,170,.3);padding-inline-start:10px}
    .social-comment p{margin:4px 0;overflow-wrap:anywhere}.social-comment.is-hidden{opacity:.5}
    .social-note{font-size:12px;opacity:.7;margin:4px 0}`;
  document.head.append(style);

  return { start, stop, sync, visible, decorate, canWrite, renderProfileExtras, publishProfile, notify, follow,
    isFollowing: (id) => data.following.has(id), isBlocked: (id) => data.blocked.has(id) };
}
