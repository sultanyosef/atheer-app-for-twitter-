// أثير — رفع الصور والفيديو، كاميرا بفلاتر، قسم الصور، والبحث
const L = (ar, en) => (window.miniappI18n?.lang === 'en' ? en : ar);
const MB = 1024 * 1024;

// فلاتر تعمل بأوضاع الدمج، فتعمل على أغلب المتصفحات بما فيها آيفون
const FILTERS = [
  { ar: 'بدون', en: 'None', layers: [] },
  { ar: 'أبيض وأسود', en: 'B&W', layers: [['saturation', '#808080']] },
  { ar: 'قديم', en: 'Vintage', layers: [['saturation', '#808080'], ['multiply', '#e8c99a']] },
  { ar: 'دافئ', en: 'Warm', layers: [['soft-light', '#ff8a00']] },
  { ar: 'بارد', en: 'Cool', layers: [['soft-light', '#0077ff']] },
  { ar: 'وردي', en: 'Rose', layers: [['soft-light', '#ff2d95']] },
  { ar: 'مضيء', en: 'Glow', layers: [['screen', '#2b2b2b']] }
];
const STICKERS = ['', '😎', '✨', '❤️', '🔥', '🌙', '🎉'];

export const extractTags = (text) => [...new Set((String(text || '').match(/#[\p{L}\p{M}\p{N}_]+/gu) || [])
  .map((tag) => tag.slice(1).toLocaleLowerCase('ar')))].slice(0, 10);

export function createMedia({ state, byId, social, createDocument, setPostsFilter, switchTab, stopCamera }) {
  let photosUnsubscribe = null;
  let postFile = null;

  const element = (tag, className = '', text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, onClick, className = 'social-button') => {
    const node = element('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  };
  // نص ثنائي اللغة يتحدث عند تغيير اللغة
  const bilingual = (node, ar, en, property = 'textContent') => {
    const update = () => { node[property] = L(ar, en); };
    window.addEventListener('langchange', update);
    update();
    return node;
  };

  // ---------- الرفع ----------
  async function upload(file) {
    const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : null;
    if (!type) throw Object.assign(new Error('type'), { userMessage: L('اختر صورة أو فيديو.', 'Choose an image or video.') });
    const limit = type === 'image' ? 10 : 50;
    if (file.size > limit * MB) throw Object.assign(new Error('size'), { userMessage: L(`الحد الأقصى ${limit} ميجابايت.`, `Maximum ${limit} MB.`) });
    const extension = (file.type.split('/')[1] || 'bin').split(';')[0].replace(/[^a-z0-9]/gi, '');
    const mediaPath = `media/${state.user.uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
    const reference = state.storage.ref().child(mediaPath);
    social.notify(L('جارٍ الرفع...', 'Uploading...'));
    await reference.put(file, { contentType: file.type.split(';')[0] });
    return { mediaUrl: await reference.getDownloadURL(), mediaType: type, mediaPath };
  }

  const removeFile = (path) => (path ? state.storage.ref().child(path).delete().catch((e) => console.warn('Could not delete file:', e)) : Promise.resolve());

  function report(error) {
    console.error(error);
    social.notify(error.userMessage || L('تعذر الرفع. تأكد من تفعيل التخزين وقواعده.', 'Upload failed. Check Storage and its rules.'));
  }

  // ينشر صورة كمنشور، والفيديو في قسم الفيديوهات
  async function publish(file, caption) {
    if (!social.canWrite()) return false;
    let media;
    try {
      media = await upload(file);
    } catch (error) {
      report(error);
      return false;
    }
    const tags = extractTags(caption);
    const ok = media.mediaType === 'image'
      ? await createDocument('posts', { text: caption, tags, ...media }, 'success.post')
      : await createDocument('videos', { title: caption || L('فيديو', 'Video'), url: media.mediaUrl, tags, ...media }, 'success.video');
    if (!ok) await removeFile(media.mediaPath);
    return ok;
  }

  function filePicker(accept, onPick, capture) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (capture) input.capture = capture;
    input.addEventListener('change', () => { if (input.files[0]) onPick(input.files[0]); });
    input.click();
  }

  // ---------- الاستوديو: كاميرا وفلاتر ----------
  async function openStudio(sourceFile) {
    if (!social.canWrite()) return;
    stopCamera();
    let filter = 0;
    let sticker = 0;
    let facing = 'user';
    let stream = null;
    let image = null;
    let recorder = null;
    let timer = null;
    let result = null;
    let closed = false;
    let frame = 0;

    const overlay = element('div', 'studio');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const canvas = element('canvas', 'studio-view');
    canvas.width = 720;
    canvas.height = 960;
    const preview = element('div', 'studio-preview');
    const caption = document.createElement('input');
    caption.maxLength = 100;
    caption.placeholder = L('اكتب تعليقاً أو #هاشتاق', 'Caption or #hashtag');
    const filters = element('div', 'studio-row');
    const controls = element('div', 'studio-row');
    const context = canvas.getContext('2d');
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;

    function close() {
      closed = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (recorder?.state === 'recording') { recorder.onstop = null; recorder.stop(); }
      stream?.getTracks().forEach((t) => t.stop());
      preview.querySelectorAll('[src]').forEach((n) => URL.revokeObjectURL(n.src));
      overlay.remove();
    }

    function draw() {
      if (closed) return;
      const source = image || video;
      const width = image ? image.naturalWidth : video.videoWidth;
      const height = image ? image.naturalHeight : video.videoHeight;
      if (width && height) {
        const scale = Math.max(canvas.width / width, canvas.height / height);
        context.save();
        context.globalCompositeOperation = 'source-over';
        if (!image && facing === 'user') { context.translate(canvas.width, 0); context.scale(-1, 1); }
        context.drawImage(source, (canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2, width * scale, height * scale);
        context.restore();
        context.save();
        FILTERS[filter].layers.forEach(([mode, color]) => {
          context.globalCompositeOperation = mode;
          context.fillStyle = color;
          context.fillRect(0, 0, canvas.width, canvas.height);
        });
        context.restore();
        context.textAlign = 'center';
        if (STICKERS[sticker]) { context.font = '130px sans-serif'; context.fillText(STICKERS[sticker], canvas.width / 2, 170); }
        const text = caption.value.trim();
        if (text) {
          context.fillStyle = 'rgba(0,0,0,.5)';
          context.fillRect(0, canvas.height - 170, canvas.width, 80);
          context.fillStyle = '#fff';
          context.font = '40px Tajawal, sans-serif';
          context.fillText(text, canvas.width / 2, canvas.height - 116, canvas.width - 40);
        }
      }
      frame = requestAnimationFrame(draw);
    }

    async function startStream() {
      stream?.getTracks().forEach((t) => t.stop());
      try {
        const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: true });
        if (closed) return next.getTracks().forEach((t) => t.stop());
        stream = next;
        video.srcObject = stream;
        await video.play();
      } catch (error) {
        console.error(error);
        social.notify(L('تعذر تشغيل الكاميرا. اسمح بالوصول إليها.', 'Could not start the camera.'));
      }
    }

    function review(blob) {
      result = blob;
      const isVideo = blob.type.startsWith('video/');
      const node = document.createElement(isVideo ? 'video' : 'img');
      node.src = URL.createObjectURL(blob);
      if (isVideo) { node.controls = true; node.playsInline = true; }
      preview.replaceChildren(node);
      canvas.hidden = true;
      filters.hidden = true;
      controls.replaceChildren(
        button(L('نشر', 'Publish'), async (event) => {
          event.target.disabled = true;
          if (await publish(result, caption.value.trim())) close();
          else event.target.disabled = false;
        }, 'social-button on'),
        button(L('حفظ في الجهاز', 'Save'), () => {
          const link = element('a');
          link.href = node.src;
          link.download = `atheer.${blob.type.split('/')[1].split(';')[0]}`;
          link.click();
        }),
        button(L('إعادة', 'Retake'), () => { result = null; preview.replaceChildren(); canvas.hidden = false; filters.hidden = false; showControls(); }),
        button(L('إغلاق', 'Close'), close));
    }

    function takePhoto() {
      if (!image && !video.videoWidth) return;
      canvas.toBlob((blob) => { if (blob && !closed) review(blob); }, 'image/jpeg', 0.9);
    }

    function record(event) {
      if (recorder?.state === 'recording') return recorder.stop();
      if (!video.videoWidth || !window.MediaRecorder || !canvas.captureStream) return social.notify(L('تسجيل الفيديو غير مدعوم هنا.', 'Recording is not supported.'));
      const mime = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
      const mixed = canvas.captureStream(30);
      stream.getAudioTracks().forEach((t) => mixed.addTrack(t));
      const chunks = [];
      recorder = new MediaRecorder(mixed, { mimeType: mime, videoBitsPerSecond: 2500000 });
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => { clearTimeout(timer); if (!closed) review(new Blob(chunks, { type: mime.split(';')[0] })); };
      recorder.start(500);
      timer = setTimeout(() => recorder.state === 'recording' && recorder.stop(), 60000);
      event.target.textContent = L('⏹ إيقاف', '⏹ Stop');
    }

    function showControls() {
      controls.replaceChildren(button(L('📷 التقاط', '📷 Photo'), takePhoto, 'social-button on'));
      if (!image) {
        controls.append(button(L('⏺ تسجيل', '⏺ Record'), record),
          button(L('🔄 قلب', '🔄 Flip'), () => { if (recorder?.state !== 'recording') { facing = facing === 'user' ? 'environment' : 'user'; startStream(); } }));
      }
      controls.append(button(L('ملصق', 'Sticker'), () => { sticker = (sticker + 1) % STICKERS.length; }), button(L('إغلاق', 'Close'), close));
    }

    FILTERS.forEach((item, index) => {
      const chip = button(L(item.ar, item.en), () => {
        filter = index;
        filters.querySelectorAll('button').forEach((n, i) => n.classList.toggle('on', i === index));
      }, index ? 'social-button' : 'social-button on');
      filters.append(chip);
    });
    overlay.append(canvas, preview, caption, filters, controls);
    document.body.append(overlay);

    if (sourceFile) {
      const url = URL.createObjectURL(sourceFile);
      image = new Image();
      image.onload = () => URL.revokeObjectURL(url);
      image.onerror = () => { social.notify(L('تعذر فتح الصورة.', 'Could not open the image.')); close(); };
      image.src = url;
    }
    showControls();
    draw();
    if (!sourceFile) await startStream();
  }

  const pickImage = () => filePicker('image/*', (file) => openStudio(file));
  const pickVideo = () => filePicker('video/*', async (file) => {
    const caption = window.prompt(L('عنوان الفيديو (يمكن إضافة #هاشتاق):', 'Video title:'), '');
    if (caption !== null && await publish(file, caption.trim().slice(0, 100))) switchTab('videos');
  });

  // ---------- أزرار الرفع ----------
  function toolbar(...items) {
    const bar = element('div', 'social-actions');
    items.forEach(([ar, en, action]) => bar.append(bilingual(button('', action), ar, en)));
    return bar;
  }

  const attached = element('span', 'social-note');
  function setPostFile(file) {
    postFile = file;
    attached.textContent = file ? `📎 ${file.name}` : '';
  }

  // ---------- قسم الصور والبحث ----------
  function addSection(name, ar, en) {
    const tab = bilingual(button('', () => switchTab(name), 'tab-button'), ar, en);
    tab.dataset.tab = name;
    document.querySelector('.tab-bar').append(tab);
    const section = element('section', 'content-section');
    section.id = `${name}Section`;
    section.dataset.section = name;
    section.append(bilingual(element('h2'), ar, en));
    document.querySelector('main').append(section);
    return section;
  }

  const photos = addSection('photos', 'الصور', 'Photos');
  const grid = element('div', 'photo-grid');
  photos.append(toolbar(['📷 الكاميرا', '📷 Camera', () => openStudio()], ['🖼 رفع صورة', '🖼 Upload photo', pickImage]), grid);

  const search = addSection('search', 'بحث', 'Search');
  const form = element('form', 'social-editor');
  const input = document.createElement('input');
  input.maxLength = 40;
  bilingual(input, 'اسم مستخدم أو #هاشتاق', 'Username or #hashtag', 'placeholder');
  const go = bilingual(element('button', 'social-button'), 'بحث', 'Search');
  go.type = 'submit';
  const results = element('div');
  form.append(input, go);
  search.append(form, results);

  const banner = element('div', 'social-actions');
  function showFilter(filter, label) {
    setPostsFilter(filter);
    banner.replaceChildren();
    if (filter) banner.append(element('strong', '', label), button(L('عرض الكل', 'Show all'), () => showFilter(null)));
  }
  function openTag(tag) {
    showFilter({ field: 'tags', op: 'array-contains', value: tag }, `#${tag}`);
    switchTab('posts');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    if (value.startsWith('#')) {
      const [tag] = extractTags(value);
      if (tag) openTag(tag);
      return;
    }
    const key = value.replace(/^@/, '').toLocaleLowerCase('ar');
    results.replaceChildren(element('p', '', L('جارٍ البحث...', 'Searching...')));
    try {
      const snapshot = await state.db.collection('profiles').orderBy('usernameLower').startAt(key).endAt(`${key}\uf8ff`).limit(20).get();
      const found = snapshot.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => !social.isBlocked(p.id));
      results.replaceChildren();
      if (!found.length) results.append(element('p', '', L('لا توجد نتائج.', 'No results.')));
      found.forEach((person) => {
        const row = element('div', 'social-actions');
        row.append(element('strong', '', person.name || person.username), element('span', 'social-note', `@${person.username}`));
        if (person.id !== state.user.uid) {
          const label = () => (social.isFollowing(person.id) ? L('إلغاء المتابعة', 'Unfollow') : L('متابعة', 'Follow'));
          const followButton = button(label(), async () => { await social.follow(person.id); followButton.textContent = label(); });
          row.append(followButton);
        }
        row.append(button(L('منشوراته', 'Posts'), () => {
          showFilter({ field: 'ownerId', op: '==', value: person.id }, `@${person.username}`);
          switchTab('posts');
        }));
        results.append(row);
      });
    } catch (error) {
      console.error(error);
      results.replaceChildren(element('p', '', L('تعذر البحث.', 'Search failed.')));
    }
  });

  byId('postForm')?.after(toolbar(
    ['📷 الكاميرا', '📷 Camera', () => openStudio()],
    ['📎 صورة أو فيديو', '📎 Photo or video', () => filePicker('image/*,video/*', setPostFile)],
    ['✕ إزالة المرفق', '✕ Remove', () => setPostFile(null)]), attached, banner);
  byId('videoForm')?.before(toolbar(['🎥 تصوير بفلاتر', '🎥 Record with filters', () => openStudio()], ['⬆ رفع فيديو من الجهاز', '⬆ Upload video', pickVideo]));

  function renderPhotos(items) {
    grid.replaceChildren();
    items.filter((p) => !p.hidden && !social.isBlocked(p.ownerId))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
      .forEach((post) => {
        const image = document.createElement('img');
        image.src = post.mediaUrl;
        image.alt = post.text || '';
        image.loading = 'lazy';
        const cell = button('', () => {
          const viewer = element('div', 'studio');
          const large = image.cloneNode();
          large.className = 'studio-view';
          viewer.append(large, element('p', '', `${post.author}: ${post.text || ''}`), button(L('إغلاق', 'Close'), () => viewer.remove()));
          document.body.append(viewer);
        }, 'photo-cell');
        cell.append(image);
        grid.append(cell);
      });
    if (!grid.children.length) grid.append(element('p', '', L('لا توجد صور بعد.', 'No photos yet.')));
  }

  function start() {
    stop();
    photosUnsubscribe = state.db.collection('posts').where('mediaType', '==', 'image').limit(100).onSnapshot(
      (snapshot) => renderPhotos(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.error('Could not load photos:', error));
  }

  function stop() {
    photosUnsubscribe?.();
    photosUnsubscribe = null;
    grid.replaceChildren();
    results.replaceChildren();
    input.value = '';
    banner.replaceChildren();
    setPostFile(null);
    document.querySelectorAll('.studio').forEach((node) => node.querySelector('.studio-row:last-child button:last-child, button:last-child')?.click());
  }

  const style = document.createElement('style');
  style.textContent = `
    .studio{position:fixed;inset:0;z-index:1000;background:#000;color:#fff;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px;overflow:auto}
    .studio-view,.studio-preview img,.studio-preview video{max-width:100%;max-height:60vh;border-radius:16px}
    .studio-view[hidden],.studio-row[hidden]{display:none}
    .studio input{width:min(420px,100%);font:inherit;padding:8px;border-radius:10px}
    .studio-row{display:flex;gap:6px;flex-wrap:wrap;justify-content:center}
    .photo-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-top:10px}
    .photo-cell{border:0;padding:0;background:none;aspect-ratio:1;cursor:pointer}
    .photo-cell img{width:100%;height:100%;object-fit:cover;border-radius:8px}
    .card-media{display:block;max-width:100%;max-height:480px;border-radius:14px;margin-top:8px}
    .hashtag{font:inherit;background:none;border:0;padding:0;color:#2dd4bf;cursor:pointer}`;
  document.head.append(style);

  return { start, stop, upload, removeFile, openTag, takePostFile: () => postFile, clearPostFile: () => setPostFile(null), report };
}
