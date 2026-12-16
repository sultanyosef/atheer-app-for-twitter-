(function () {
  // ضع هنا بريدك الإلكتروني كمدير لتفعيل لوحة الإدارة لك فقط
  const ADMIN_EMAIL = 'admin@yourdomain.com';

  const db = () => window.firebase?.firestore?.();
  const auth = () => window.firebase?.auth?.();

  const LIKES_KEY = 'atheer_likes';
  const FOLLOWS_KEY = 'atheer_follows';
  const BLOCKED_KEY = 'atheer_blocked_users';

  const getStore = (key) => {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
  };
  const setStore = (key, val) => localStorage.setItem(key, JSON.stringify(val));

  function toast(msg) {
    const el = document.getElementById('toast');
    if (el) {
      el.textContent = msg;
      el.hidden = false;
      setTimeout(() => (el.hidden = true), 3500);
    } else {
      alert(msg);
    }
  }

  // --- 1. التحقق من حالة الحساب (موقوف/محظور) وإظهار لوحة الإدارة للمدير ---
  function initAuthChecks() {
    if (!auth()) return;
    auth().onAuthStateChanged(async (user) => {
      if (!user) return;

      // فحص إذا كان الحساب محظوراً أو معلقاً من الإدارة
      if (db()) {
        try {
          const snap = await db().collection('user_statuses').doc(user.uid).get();
          if (snap.exists) {
            const st = snap.data().status;
            if (st === 'banned' || st === 'suspended') {
              alert(st === 'banned' ? 'تم حظر حسابك نهائياً لمخالفة الشروط.' : 'تم تعليق حسابك مؤقتاً من قبل الإدارة.');
              await auth().signOut();
              return;
            }
          }
        } catch (e) { console.error(e); }
      }

      // إظهار لوحة الإدارة للمدير فقط
      const panel = document.getElementById('adminPanel');
      if (panel && user.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        panel.hidden = false;
        loadAdminReports();
      }
    });
  }

  // --- 2. أزرار لايك / تعليق / متابعة / إبلاغ / حظر لكل منشور وفيديو ومقال ---
  function attachSocialBar(card, index, feedType) {
    const itemId = card.dataset.id || `${feedType}_${index}`;
    const authorId = card.dataset.authorId || card.dataset.uid || `${feedType}_user_${index}`;
    const authorName = (card.querySelector('strong, h3, h4, .author-name')?.textContent || '').trim() || 'مستخدم';

    // إخفاء محتوى المستخدمين المحظورين محلياً
    if (getStore(BLOCKED_KEY).some((u) => u.id === authorId)) {
      card.style.display = 'none';
      return;
    } else {
      card.style.display = '';
    }

    if (card.querySelector('.social-actions-bar')) return;

    const likes = getStore(LIKES_KEY);
    const follows = getStore(FOLLOWS_KEY);
    const isLiked = likes.includes(itemId);
    const isFollowing = follows.includes(authorId);

    const bar = document.createElement('div');
    bar.className = 'social-actions-bar';
    bar.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);font-size:13px;';

    // زر اللايك
    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.className = 'text-button';
    likeBtn.textContent = isLiked ? '❤️ أعجبني' : '🤍 إعجاب';
    likeBtn.addEventListener('click', () => {
      let arr = getStore(LIKES_KEY);
      if (arr.includes(itemId)) {
        arr = arr.filter((x) => x !== itemId);
        likeBtn.textContent = '🤍 إعجاب';
      } else {
        arr.push(itemId);
        likeBtn.textContent = '❤️ أعجبني';
        if (db() && auth()?.currentUser) {
          db().collection('likes').doc(`${itemId}_${auth().currentUser.uid}`).set({
            itemId, feedType, userId: auth().currentUser.uid, createdAt: new Date().toISOString()
          }).catch(() => {});
        }
      }
      setStore(LIKES_KEY, arr);
    });

    // زر التعليق
    const commentBtn = document.createElement('button');
    commentBtn.type = 'button';
    commentBtn.className = 'text-button';
    commentBtn.textContent = '💬 تعليق';

    const commentsWrap = document.createElement('div');
    commentsWrap.hidden = true;
    commentsWrap.style.cssText = 'width:100%;margin-top:8px;display:grid;gap:6px;';
    commentsWrap.innerHTML = `
      <div class="comments-list" style="display:grid;gap:4px;font-size:13px;"></div>
      <form class="comment-form" style="display:flex;gap:6px;">
        <input type="text" placeholder="اكتب تعليقاً..." required maxlength="250" style="flex:1;padding:7px 10px;border-radius:8px;background:#07131b;color:#fff;border:1px solid rgba(255,255,255,0.2);">
        <button type="submit" class="primary-button" style="padding:6px 12px;font-size:12px;">إرسال</button>
      </form>
    `;

    commentBtn.addEventListener('click', () => {
      commentsWrap.hidden = !commentsWrap.hidden;
    });

    commentsWrap.querySelector('.comment-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = e.target.querySelector('input');
      const text = input.value.trim();
      if (!text) return;

      const listEl = commentsWrap.querySelector('.comments-list');
      const row = document.createElement('div');
      row.style.cssText = 'padding:6px 10px;border-radius:8px;background:rgba(255,255,255,0.05);';
      row.textContent = text;
      listEl.appendChild(row);
      input.value = '';

      if (db() && auth()?.currentUser) {
        try {
          await db().collection('comments').add({
            itemId, feedType, text, authorId: auth().currentUser.uid, createdAt: new Date().toISOString()
          });
        } catch (err) { console.error(err); }
      }
      toast('تم إضافة تعليقك.');
    });

    // زر المتابعة
    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = 'text-button';
    followBtn.textContent = isFollowing ? '✅ متابَع' : '➕ متابعة';
    followBtn.addEventListener('click', () => {
      let arr = getStore(FOLLOWS_KEY);
      if (arr.includes(authorId)) {
        arr = arr.filter((x) => x !== authorId);
        followBtn.textContent = '➕ متابعة';
        toast('تم إلغاء المتابعة.');
      } else {
        arr.push(authorId);
        followBtn.textContent = '✅ متابَع';
        toast(`أصبحت تتابع ${authorName}`);
        if (db() && auth()?.currentUser) {
          db().collection('follows').doc(`${auth().currentUser.uid}_${authorId}`).set({
            followerId: auth().currentUser.uid, targetId: authorId, createdAt: new Date().toISOString()
          }).catch(() => {});
        }
      }
      setStore(FOLLOWS_KEY, arr);
    });

    // زر الإبلاغ
    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.className = 'text-button';
    reportBtn.textContent = '🚩 إبلاغ';
    reportBtn.addEventListener('click', () => {
      const dialog = document.getElementById('reportDialog');
      window.__atheerReportTarget = { itemId, feedType, authorId, authorName };
      if (dialog && dialog.showModal) dialog.showModal();
    });

    // زر الحظر
    const blockBtn = document.createElement('button');
    blockBtn.type = 'button';
    blockBtn.className = 'text-button';
    blockBtn.style.color = '#ff8b8b';
    blockBtn.textContent = '🚫 حظر';
    blockBtn.addEventListener('click', () => {
      if (confirm(`هل تريد حظر "${authorName}" وإخفاء محتواه؟`)) {
        const list = getStore(BLOCKED_KEY);
        if (!list.some((u) => u.id === authorId)) {
          list.push({ id: authorId, name: authorName });
          setStore(BLOCKED_KEY, list);
        }
        applyAllFeeds();
        toast('تم حظر المستخدم بنجاح.');
      }
    });

    bar.append(likeBtn, commentBtn, followBtn, reportBtn, blockBtn, commentsWrap);
    card.appendChild(bar);
  }

  function applyAllFeeds() {
    [
      { id: 'postsFeed', type: 'post' },
      { id: 'articlesFeed', type: 'article' },
      { id: 'videosFeed', type: 'video' }
    ].forEach(({ id, type }) => {
      const el = document.getElementById(id);
      if (!el) return;
      Array.from(el.children).forEach((card, i) => attachSocialBar(card, i, type));
    });
  }

  // --- 3. دوال لوحة الإدارة (تعليق / حظر / تفعيل حساب + عرض البلاغات) ---
  async function setAccountStatus(status) {
    const target = document.getElementById('adminTargetUid')?.value.trim();
    if (!target) return toast('أدخل معرّف المستخدم (UID) أولاً.');
    if (!db()) return toast('Firestore غير متصل.');

    try {
      await db().collection('user_statuses').doc(target).set({
        status,
        updatedBy: auth()?.currentUser?.email || 'admin',
        updatedAt: new Date().toISOString()
      });
      toast(`تم تحديث حالة الحساب إلى: ${status}`);
    } catch (err) {
      console.error(err);
      toast('تعذّر تحديث الحالة؛ تأكد من قواعد Firestore.');
    }
  }

  async function loadAdminReports() {
    const listEl = document.getElementById('adminReportsList');
    if (!listEl || !db()) return;
    try {
      const snap = await db().collection('reports').orderBy('createdAt', 'desc').limit(20).get();
      if (snap.empty) {
        listEl.innerHTML = '<p class="helper-text">لا توجد بلاغات جديدة.</p>';
        return;
      }
      listEl.innerHTML = '';
      snap.forEach((doc) => {
        const d = doc.data();
        const row = document.createElement('div');
        row.style.cssText = 'padding:10px;border-radius:10px;background:rgba(255,255,255,0.05);font-size:13px;display:grid;gap:4px;';
        row.innerHTML = `
          <strong>السبب: ${d.reason || '—'}</strong>
          <span>المُبلّغ عنه: ${d.authorName || d.authorId || '—'}</span>
          <span>التفاصيل: ${d.details || 'لا توجد'}</span>
          <button type="button" class="secondary-button" style="justify-self:start;padding:4px 10px;font-size:12px;">إغلاق البلاغ</button>
        `;
        row.querySelector('button').addEventListener('click', async () => {
          await db().collection('reports').doc(doc.id).delete();
          row.remove();
          toast('تم إغلاق البلاغ.');
        });
        listEl.appendChild(row);
      });
    } catch (err) {
      listEl.innerHTML = '<p class="helper-text">تعذر جلب البلاغات (تحقق من قواعد Firestore للمدير).</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initAuthChecks();
    applyAllFeeds();

    ['postsFeed', 'articlesFeed', 'videosFeed'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) new MutationObserver(applyAllFeeds).observe(el, { childList: true });
    });

    document.getElementById('adminSuspendBtn')?.addEventListener('click', () => setAccountStatus('suspended'));
    document.getElementById('adminBanBtn')?.addEventListener('click', () => setAccountStatus('banned'));
    document.getElementById('adminActivateBtn')?.addEventListener('click', () => setAccountStatus('active'));
  });
})();
