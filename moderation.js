(function () {
  // بريد المدير الذي ستظهر له لوحة الإدارة المخفية وتصله نسخ البلاغات
  const ADMIN_EMAIL = 'sula62011@gmail.com';
  const ADMIN_RECEIVE_EMAIL = 'sula62011@gmail.com';

  const db = () => window.firebase?.firestore?.();
  const auth = () => window.firebase?.auth?.();

  const LIKES_KEY = 'atheer_likes';
  const FOLLOWS_KEY = 'atheer_follows';
  const BLOCKED_KEY = 'atheer_blocked_users';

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

  function renderBlockedUsersList() {
    const container = document.getElementById('blockedUsersList');
    if (!container) return;
    const blocked = getStore(BLOCKED_KEY);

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
        const updated = getStore(BLOCKED_KEY).filter((u) => u.id !== id);
        setStore(BLOCKED_KEY, updated);
        renderBlockedUsersList();
        applyAllFeeds();
        toast('تم إلغاء حظر المستخدم.');
      });
    });
  }

  function blockUser(userId, userName) {
    if (!userId) return;
    const list = getStore(BLOCKED_KEY);
    if (!list.some((u) => u.id === userId)) {
      list.push({ id: userId, name: userName || userId, blockedAt: Date.now() });
      setStore(BLOCKED_KEY, list);
    }

    const uid = auth()?.currentUser?.uid;
    if (db() && uid) {
      db()
        .collection('blocks')
        .doc(`${uid}_${userId}`)
        .set({
          blockerId: uid,
          blockedId: userId,
          blockedName: userName || userId,
          createdAt: new Date().toISOString()
        })
        .catch(() => {});
    }

    renderBlockedUsersList();
    applyAllFeeds();
    toast('تم حظر المستخدم وإخفاء جميع محتوياته.');
  }

  function attachSocialBar(card, index, feedType) {
    const itemId = card.dataset.id || `${feedType}_${index}`;
    const authorId =
      card.dataset.authorId ||
      card.dataset.uid ||
      (card.querySelector('[data-author]')?.textContent || '').trim() ||
      `${feedType}_user_${index}`;
    const authorName =
      (card.querySelector('strong, h3, h4, .author-name')?.textContent || '').trim() || 'مستخدم';

    if (getStore(BLOCKED_KEY).some((u) => u.id === authorId)) {
      card.style.display = 'none';
      return;
    } else {
      card.style.display = '';
    }

    if (card.querySelector('.social-actions-bar')) return;

    const isLiked = getStore(LIKES_KEY).includes(itemId);
    const isFollowing = getStore(FOLLOWS_KEY).includes(authorId);

    const bar = document.createElement('div');
    bar.className = 'social-actions-bar';
    bar.style.cssText =
      'display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);font-size:13px;';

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
        if (db() && uid) {
          db().collection('likes').doc(`${itemId}_${uid}`).delete().catch(() => {});
        }
      } else {
        arr.push(itemId);
        likeBtn.textContent = '❤️ أعجبني';
        if (db() && uid) {
          db()
            .collection('likes')
            .doc(`${itemId}_${uid}`)
            .set({
              itemId,
              feedType,
              userId: uid,
              createdAt: new Date().toISOString()
            })
            .catch(() => {});
        }
      }
      setStore(LIKES_KEY, arr);
    });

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

      const uid = auth()?.currentUser?.uid;
      if (db() && uid) {
        try {
          await db().collection('comments').add({
            itemId,
            feedType,
            text,
            authorId: uid,
            createdAt: new Date().toISOString()
          });
        } catch (err) {
          console.error('Comment error:', err);
        }
      }
      toast('تم إضافة تعليقك.');
    });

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
        if (db() && uid) {
          db().collection('follows').doc(`${uid}_${authorId}`).delete().catch(() => {});
        }
      } else {
        arr.push(authorId);
        followBtn.textContent = '✅ متابَع';
        toast(`أصبحت تتابع ${authorName}`);
        if (db() && uid) {
          db()
            .collection('follows')
            .doc(`${uid}_${authorId}`)
            .set({
              followerId: uid,
              targetId: authorId,
              createdAt: new Date().toISOString()
            })
            .catch(() => {});
        }
      }
      setStore(FOLLOWS_KEY, arr);
    });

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
      if (dialog && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    });

    const blockBtn = document.createElement('button');
    blockBtn.type = 'button';
    blockBtn.className = 'text-button';
    blockBtn.style.color = '#ff8b8b';
    blockBtn.textContent = '🚫 حظر';
    blockBtn.addEventListener('click', () => {
      if (confirm(`هل تريد حظر "${authorName}" وإخفاء جميع محتوياته؟`)) {
        blockUser(authorId, authorName);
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

  function initReportModal() {
    const cancelBtn = document.getElementById('cancelReportBtn');
    const dialog = document.getElementById('reportDialog');
    if (cancelBtn && dialog) {
      cancelBtn.addEventListener('click', () => dialog.close());
    }

    const reportForm = document.getElementById('reportForm');
    if (!reportForm) return;

    reportForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const target = window.__atheerReportTarget || currentReportTarget;
      if (!target) return;

      const reason = document.getElementById('reportReason')?.value || 'other';
      const details = document.getElementById('reportDetails')?.value.trim() || '';
      const reporter = auth()?.currentUser;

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
        if (db()) {
          await db().collection('reports').add(reportPayload);
        }
      } catch (err) {
        console.error('Firestore report error:', err);
      }

      try {
        await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(ADMIN_RECEIVE_EMAIL)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            _subject: `بلاغ جديد في تطبيق أثير (${reason})`,
            نوع_المحتوى: reportPayload.feedType,
            المُبلّغ_عنه: `${reportPayload.authorName} (${reportPayload.authorId})`,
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
      if (dialog && typeof dialog.close === 'function') {
        dialog.close();
      }
      toast('تم إرسال البلاغ بنجاح إلى الإدارة.');
      if (auth()?.currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        loadAdminReports();
      }
    });
  }

  async function setAccountStatus(status) {
    const target = document.getElementById('adminTargetUid')?.value.trim();
    if (!target) return toast('أدخل معرّف المستخدم (UID) أولاً.');
    if (!db()) return toast('Firestore غير متصل.');

    try {
      await db()
        .collection('user_statuses')
        .doc(target)
        .set({
          status,
          updatedBy: auth()?.currentUser?.email || ADMIN_EMAIL,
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
          <span>المُبلّغ عنه: ${d.authorName || '—'} (${d.authorId || '—'})</span>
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
      if (el) {
        new MutationObserver(applyAllFeeds).observe(el, { childList: true });
      }
    });

    document.getElementById('adminSuspendBtn')?.addEventListener('click', () => setAccountStatus('suspended'));
    document.getElementById('adminBanBtn')?.addEventListener('click', () => setAccountStatus('banned'));
    document.getElementById('adminActivateBtn')?.addEventListener('click', () => setAccountStatus('active'));
  });
})();
