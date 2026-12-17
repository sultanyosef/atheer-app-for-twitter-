(function () {
  const ADMIN_EMAIL = 'sula62011@gmail.com';
  const ADMIN_RECEIVE_EMAIL = 'sula62011@gmail.com';

  const db = () => window.firebase?.firestore?.();
  const auth = () => window.firebase?.auth?.();

  const LIKES_KEY = 'atheer_likes';
  const RETWEETS_KEY = 'atheer_retweets';
  const FOLLOWS_KEY = 'atheer_follows';
  const BLOCKED_USERS_KEY = 'atheer_blocked_users';
  const BLOCKED_POSTS_KEY = 'atheer_blocked_posts';
  const BLOCKED_COMMENTS_KEY = 'atheer_blocked_comments';

  let currentReportTarget = null;

  function getStore(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || '[]');
    } catch {
      return [];
    }
  }

  function setStore(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    if (el) {
      el.textContent = msg;
      el.hidden = false;
      clearTimeout(toast._timer);
      toast._timer = setTimeout(() => {
        el.hidden = true;
      }, 3500);
    } else {
      alert(msg);
    }
  }

  // التحقق هل هذا المنشور يخص المستخدم الحالي (نفسه)
  function isOwnContent(card, authorId, authorName) {
    const user = auth()?.currentUser;
    if (!user) return false;

    if (authorId && authorId === user.uid) return true;
    if (card.dataset.authorId && card.dataset.authorId === user.uid) return true;
    if (card.dataset.uid && card.dataset.uid === user.uid) return true;

    // مقارنة اسم العرض أو البريد احتياطاً إذا لم يضع main.js السمة data-author-id
    const myName = (document.getElementById('profileName')?.textContent || '').trim();
    const myEmailPrefix = user.email ? user.email.split('@')[0] : '';
    if (authorName && myName && authorName === myName) return true;
    if (authorName && user.displayName && authorName === user.displayName) return true;
    if (authorName && myEmailPrefix && authorName.toLowerCase() === myEmailPrefix.toLowerCase()) return true;

    return false;
  }

  // --- المستخدمون المحظورون من قِبل المستخدم ---
  function renderBlockedUsersList() {
    const container = document.getElementById('blockedUsersList');
    if (!container) return;
    const blocked = getStore(BLOCKED_USERS_KEY);

    if (!blocked.length) {
      container.innerHTML = '<p class="helper-text">لا يوجد مستخدمون محظورون حالياً.</p>';
      return;
    }

    container.innerHTML = blocked
      .map(
        (u) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-radius:10px;background:rgba(255,255,255,0.05);">
        <span>${u.name || u.id}</span>
        <button type="button" class="secondary-button" data-unblock-id="${u.id}" style="padding:4px 10px;font-size:13px;">إلغاء الحظر</button>
      </div>
    `
      )
      .join('');

    container.querySelectorAll('[data-unblock-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-unblock-id');
        setStore(
          BLOCKED_USERS_KEY,
          getStore(BLOCKED_USERS_KEY).filter((u) => u.id !== id)
        );
        renderBlockedUsersList();
        applyAllFeeds();
        toast('تم إلغاء حظر المستخدم.');
      });
    });
  }

  function blockUserByUser(userId, userName) {
    const me = auth()?.currentUser;
    if (!userId || (me && userId === me.uid)) {
      return toast('لا يمكنك حظر نفسك.');
    }

    const list = getStore(BLOCKED_USERS_KEY);
    if (!list.some((u) => u.id === userId)) {
      list.push({ id: userId, name: userName || userId, blockedAt: Date.now() });
      setStore(BLOCKED_USERS_KEY, list);
    }

    if (db() && me?.uid) {
      db()
        .collection('blocks')
        .doc(`${me.uid}_${userId}`)
        .set({
          blockerId: me.uid,
          blockedId: userId,
          blockedName: userName || userId,
          createdAt: new Date().toISOString()
        })
        .catch(() => {});
    }

    renderBlockedUsersList();
    applyAllFeeds();
    toast('تم حظر المستخدم وإخفاء محتواه.');
  }

  // --- شريط التفاعل بنظام تويتر ---
  function attachUserBar(card, index, feedType) {
    const itemId = card.dataset.id || `${feedType}_${index}`;
    const authorId =
      card.dataset.authorId ||
      card.dataset.uid ||
      (card.querySelector('[data-author]')?.textContent || '').trim() ||
      `${feedType}_user_${index}`;
    const authorName =
      (card.querySelector('strong, h3, h4, .author-name')?.textContent || '').trim() || 'مستخدم';

    // إخفاء التغريدة/المنشور إذا حظرته الإدارة
    if (getStore(BLOCKED_POSTS_KEY).includes(itemId)) {
      card.style.display = 'none';
      return;
    }

    // إخفاء محتوى المستخدم إذا حظره المستخدم الحالي (وليس نفسه)
    const isSelf = isOwnContent(card, authorId, authorName);
    if (!isSelf && getStore(BLOCKED_USERS_KEY).some((u) => u.id === authorId)) {
      card.style.display = 'none';
      return;
    }

    card.style.display = '';

    // إزالة الشريط القديم لإعادة بنائه بدقة إذا تغيرت حالة تسجيل الدخول
    const oldBar = card.querySelector('.user-social-bar');
    if (oldBar && oldBar.dataset.isSelf === String(isSelf)) return;
    if (oldBar) oldBar.remove();

    const isLiked = getStore(LIKES_KEY).includes(itemId);
    const isRetweeted = getStore(RETWEETS_KEY).includes(itemId);
    const isFollowing = getStore(FOLLOWS_KEY).includes(authorId);

    const bar = document.createElement('div');
    bar.className = 'user-social-bar';
    bar.dataset.isSelf = String(isSelf);
    bar.style.cssText =
      'display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);font-size:13px;';

    // 1. إعجاب (لايك) — متاح للجميع
    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.className = 'text-button';
    likeBtn.textContent = isLiked ? '❤️ أعجبني' : '🤍 إعجاب';
    likeBtn.addEventListener('click', () => {
      let arr = getStore(LIKES_KEY);
      const uid = auth()?.currentUser?.uid;
      if (arr.includes(itemId)) {
        arr = arr.filter((x) => x !== itemId);
        likeBtn.textContent = '🤍 إعجاب';
        if (db() && uid) db().collection('likes').doc(`${itemId}_${uid}`).delete().catch(() => {});
      } else {
        arr.push(itemId);
        likeBtn.textContent = '❤️ أعجبني';
        if (db() && uid) {
          db()
            .collection('likes')
            .doc(`${itemId}_${uid}`)
            .set({ itemId, feedType, userId: uid, createdAt: new Date().toISOString() })
            .catch(() => {});
        }
      }
      setStore(LIKES_KEY, arr);
    });

    // 2. رتويت — متاح للجميع
    const retweetBtn = document.createElement('button');
    retweetBtn.type = 'button';
    retweetBtn.className = 'text-button';
    retweetBtn.textContent = isRetweeted ? '🔁 تم الرتويت' : '🔁 رتويت';
    retweetBtn.addEventListener('click', () => {
      let arr = getStore(RETWEETS_KEY);
      const uid = auth()?.currentUser?.uid;
      if (arr.includes(itemId)) {
        arr = arr.filter((x) => x !== itemId);
        retweetBtn.textContent = '🔁 رتويت';
        toast('تم التراجع عن الرتويت.');
        if (db() && uid) db().collection('retweets').doc(`${itemId}_${uid}`).delete().catch(() => {});
      } else {
        arr.push(itemId);
        retweetBtn.textContent = '🔁 تم الرتويت';
        toast('تم إعادة نشر التغريدة.');
        if (db() && uid) {
          db()
            .collection('retweets')
            .doc(`${itemId}_${uid}`)
            .set({ itemId, feedType, userId: uid, createdAt: new Date().toISOString() })
            .catch(() => {});
        }
      }
      setStore(RETWEETS_KEY, arr);
    });

    bar.append(likeBtn, retweetBtn);

    // إذا كان المنشور يخص المستخدم نفسه: لا تظهر متابعة ولا إبلاغ ولا حظر (نظام تويتر)
    if (!isSelf) {
      // 3. متابعة
      const followBtn = document.createElement('button');
      followBtn.type = 'button';
      followBtn.className = 'text-button';
      followBtn.textContent = isFollowing ? '✅ متابَع' : '➕ متابعة';
      followBtn.addEventListener('click', () => {
        let arr = getStore(FOLLOWS_KEY);
        const uid = auth()?.currentUser?.uid;
        if (arr.includes(authorId)) {
          arr = arr.filter((x) => x !== authorId);
          followBtn.textContent = '➕ متابعة';
          toast('تم إلغاء المتابعة.');
          if (db() && uid) db().collection('follows').doc(`${uid}_${authorId}`).delete().catch(() => {});
        } else {
          arr.push(authorId);
          followBtn.textContent = '✅ متابَع';
          toast(`أصبحت تتابع ${authorName}`);
          if (db() && uid) {
            db()
              .collection('follows')
              .doc(`${uid}_${authorId}`)
              .set({ followerId: uid, targetId: authorId, createdAt: new Date().toISOString() })
              .catch(() => {});
          }
        }
        setStore(FOLLOWS_KEY, arr);
      });

      // 4. إبلاغ
      const reportBtn = document.createElement('button');
      reportBtn.type = 'button';
      reportBtn.className = 'text-button';
      reportBtn.textContent = '🚩 إبلاغ';
      reportBtn.addEventListener('click', () => {
        currentReportTarget = {
          itemId,
          feedType,
          authorId,
          authorName,
          preview: (card.textContent || '').slice(0, 140)
        };
        window.__atheerReportTarget = currentReportTarget;
        const dialog = document.getElementById('reportDialog');
        if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
      });

      // 5. حظر المستخدم
      const blockBtn = document.createElement('button');
      blockBtn.type = 'button';
      blockBtn.className = 'text-button';
      blockBtn.style.color = '#ff8b8b';
      blockBtn.textContent = '🚫 حظر';
      blockBtn.addEventListener('click', () => {
        if (confirm(`هل تريد حظر "${authorName}" وإخفاء محتواه؟`)) {
          blockUserByUser(authorId, authorName);
        }
      });

      bar.append(followBtn, reportBtn, blockBtn);
    }

    card.appendChild(bar);
  }

  function applyBlockedComments() {
    const blockedComments = new Set(getStore(BLOCKED_COMMENTS_KEY));
    if (!blockedComments.size) return;
    document.querySelectorAll('[data-comment-id]').forEach((el) => {
      if (blockedComments.has(el.getAttribute('data-comment-id'))) {
        el.style.display = 'none';
      }
    });
  }

  function applyAllFeeds() {
    [
      { id: 'postsFeed', type: 'post' },
      { id: 'articlesFeed', type: 'article' },
      { id: 'videosFeed', type: 'video' }
    ].forEach(({ id, type }) => {
      const el = document.getElementById(id);
      if (!el) return;
      Array.from(el.children).forEach((card, i) => attachUserBar(card, i, type));
    });
    applyBlockedComments();
  }

  // --- إرسال البلاغ إلى الإدارة والبريد الإلكتروني ---
  function initReportModal() {
    const cancelBtn = document.getElementById('cancelReportBtn');
    const dialog = document.getElementById('reportDialog');
    if (cancelBtn && dialog) cancelBtn.addEventListener('click', () => dialog.close());

    const reportForm = document.getElementById('reportForm');
    if (!reportForm) return;

    reportForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const target = window.__atheerReportTarget || currentReportTarget;
      if (!target) return;

      const reporter = auth()?.currentUser;
      if (reporter && target.authorId === reporter.uid) {
        return toast('لا يمكنك الإبلاغ عن نفسك.');
      }

      const reason = document.getElementById('reportReason')?.value || 'other';
      const details = document.getElementById('reportDetails')?.value.trim() || '';

      const reportPayload = {
        ...target,
        reason,
        details,
        reportedByUid: reporter?.uid || 'anonymous',
        reportedByEmail: reporter?.email || 'غير مسجل',
        createdAt: new Date().toISOString(),
        status: 'pending'
      };

      try {
        if (db()) await db().collection('reports').add(reportPayload);
      } catch (err) {
        console.error('Firestore report error:', err);
      }

      try {
        await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(ADMIN_RECEIVE_EMAIL)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            _subject: `بلاغ جديد في أثير (${reason})`,
            المُبلّغ_عنه: `${reportPayload.authorName} (${reportPayload.authorId})`,
            معرّف_المحتوى: reportPayload.itemId,
            سبب_البلاغ: reason,
            التفاصيل: details || 'لا توجد تفاصيل إضافية',
            المُبلّغ: `${reportPayload.reportedByEmail} (${reportPayload.reportedByUid})`,
            الوقت: reportPayload.createdAt
          })
        });
      } catch (mailErr) {
        console.error('Email notification error:', mailErr);
      }

      reportForm.reset();
      currentReportTarget = null;
      window.__atheerReportTarget = null;
      if (dialog && typeof dialog.close === 'function') dialog.close();
      toast('تم إرسال البلاغ بنجاح إلى الإدارة.');
      if (auth()?.currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        loadAdminReports();
      }
    });
  }

  // --- دوال قسم الإدارة المخفي ---
  async function setAccountStatus(status) {
    const target = document.getElementById('adminTargetUid')?.value.trim();
    if (!target) return toast('أدخل معرّف الحساب (UID) أولاً.');
    if (!db()) return toast('Firestore غير متصل.');

    try {
      await db()
        .collection('user_statuses')
        .doc(target)
        .set({
          status,
          updatedBy: ADMIN_EMAIL,
          updatedAt: new Date().toISOString()
        });
      toast(`تم تحديث حالة الحساب إلى: ${status}`);
    } catch (err) {
      console.error(err);
      toast('تعذّر تحديث حالة الحساب؛ تحقق من قواعد Firestore.');
    }
  }

  async function adminBlockPost() {
    const postId = document.getElementById('adminBlockPostId')?.value.trim();
    if (!postId) return toast('أدخل معرّف التغريدة أو المنشور أولاً.');

    const list = getStore(BLOCKED_POSTS_KEY);
    if (!list.includes(postId)) {
      list.push(postId);
      setStore(BLOCKED_POSTS_KEY, list);
    }

    if (db()) {
      try {
        await db()
          .collection('blocked_posts')
          .doc(postId)
          .set({ postId, blockedBy: ADMIN_EMAIL, blockedAt: new Date().toISOString() });
      } catch (err) {
        console.error(err);
      }
    }

    document.getElementById('adminBlockPostId').value = '';
    applyAllFeeds();
    toast('تم حظر التغريدة/المنشور.');
  }

  async function adminBlockComment() {
    const commentId = document.getElementById('adminBlockCommentId')?.value.trim();
    if (!commentId) return toast('أدخل معرّف التعليق أولاً.');

    const list = getStore(BLOCKED_COMMENTS_KEY);
    if (!list.includes(commentId)) {
      list.push(commentId);
      setStore(BLOCKED_COMMENTS_KEY, list);
    }

    if (db()) {
      try {
        await db()
          .collection('blocked_comments')
          .doc(commentId)
          .set({ commentId, blockedBy: ADMIN_EMAIL, blockedAt: new Date().toISOString() });
      } catch (err) {
        console.error(err);
      }
    }

    document.getElementById('adminBlockCommentId').value = '';
    applyBlockedComments();
    toast('تم حظر التعليق.');
  }

  async function loadAdminReports() {
    const listEl = document.getElementById('adminReportsList');
    if (!listEl || !db()) return;

    try {
      const snap = await db().collection('reports').orderBy('createdAt', 'desc').limit(25).get();
      if (snap.empty) {
        listEl.innerHTML = '<p class="helper-text">لا توجد بلاغات جديدة.</p>';
        return;
      }

      listEl.innerHTML = '';
      snap.forEach((doc) => {
        const d = doc.data();
        const row = document.createElement('div');
        row.style.cssText =
          'padding:10px;border-radius:10px;background:rgba(255,255,255,0.05);font-size:13px;display:grid;gap:4px;';
        row.innerHTML = `
          <strong>السبب: ${d.reason || '—'}</strong>
          <span>الحساب: ${d.authorName || '—'} (${d.authorId || '—'})</span>
          <span>معرّف المحتوى: ${d.itemId || '—'}</span>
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
      listEl.innerHTML = '<p class="helper-text">تعذر جلب البلاغات؛ تحقق من صلاحيات المدير في Firestore.</p>';
    }
  }

  function initAuthAndAdmin() {
    if (!auth()) return;
    auth().onAuthStateChanged(async (user) => {
      applyAllFeeds(); // إعادة تحديث الأزرار بمجرد معرفة المستخدم الحالي

      if (!user) return;

      if (db()) {
        try {
          const snap = await db().collection('user_statuses').doc(user.uid).get();
          if (snap.exists) {
            const st = snap.data().status;
            if (st === 'banned' || st === 'suspended') {
              alert(
                st === 'banned'
                  ? 'تم حظر حسابك نهائياً لمخالفة شروط الاستخدام.'
                  : 'تم تعليق حسابك مؤقتاً من قبل الإدارة.'
              );
              await auth().signOut();
              return;
            }
          }
        } catch (e) {
          console.error(e);
        }
      }

      const panel = document.getElementById('adminPanel');
      if (panel && user.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        panel.hidden = false;
        loadAdminReports();
      } else if (panel) {
        panel.hidden = true;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    renderBlockedUsersList();
    applyAllFeeds();
    initReportModal();
    initAuthAndAdmin();

    ['postsFeed', 'articlesFeed', 'videosFeed'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) new MutationObserver(applyAllFeeds).observe(el, { childList: true });
    });

    document.getElementById('adminSuspendBtn')?.addEventListener('click', () => setAccountStatus('suspended'));
    document.getElementById('adminBanBtn')?.addEventListener('click', () => setAccountStatus('banned'));
    document.getElementById('adminActivateBtn')?.addEventListener('click', () => setAccountStatus('active'));
    document.getElementById('adminBlockPostBtn')?.addEventListener('click', adminBlockPost);
    document.getElementById('adminBlockCommentBtn')?.addEventListener('click', adminBlockComment);
  });
})();
