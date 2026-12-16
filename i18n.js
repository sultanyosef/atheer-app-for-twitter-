// أثير — العربية والإنجليزية
(() => {
  const KEY = 'atheerLang';
  let lang = 'ar';
  try { lang = localStorage.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch {}

  // نصوص الصفحة: العربي ← الإنجليزي
  const PAGE = {
    'أثير — منصتك الاجتماعية': 'Atheer — your social platform',
    'إنشاء حساب في أثير': 'Create your Atheer account',
    'أدخل بريدك الإلكتروني وسنرسل لك رابط توثيق.': 'Enter your email and we will send you a verification link.',
    'البريد الإلكتروني': 'Email',
    'إرسال رابط التوثيق': 'Send verification link',
    'لدي حساب مسبقاً': 'I already have an account',
    'تسجيل الدخول': 'Sign in',
    'ادخل بالبريد الإلكتروني أو اسم المستخدم.': 'Use your email or username.',
    'البريد الإلكتروني أو اسم المستخدم': 'Email or username',
    'كلمة المرور': 'Password',
    'إظهار كلمة المرور': 'Show password',
    'نسيت كلمة المرور؟': 'Forgot password?',
    'إنشاء حساب جديد': 'Create a new account',
    'نسيت كلمة المرور': 'Forgot password',
    'سنرسل رابط إعادة التعيين إلى بريدك.': 'We will email you a reset link.',
    'إرسال رابط إعادة التعيين': 'Send reset link',
    'العودة لتسجيل الدخول': 'Back to sign in',
    'وثّق بريدك': 'Verify your email',
    'افتح الرابط الذي وصلك، ثم عد إلى هنا واضغط متابعة.': 'Open the link we sent, then come back and press Continue.',
    'وثّقت بريدي، متابعة': 'I verified my email, continue',
    'إعادة إرسال الرسالة': 'Resend email',
    'استخدام بريد آخر': 'Use another email',
    'أنشئ بيانات دخولك': 'Create your sign-in details',
    'تم التحقق من بريدك. اختر اسم مستخدم وكلمة مرور.': 'Your email is verified. Choose a username and password.',
    'اسم المستخدم': 'Username',
    'كلمة المرور (8 أحرف على الأقل)': 'Password (at least 8 characters)',
    'تأكيد كلمة المرور': 'Confirm password',
    'المتابعة إلى أثير': 'Continue to Atheer',
    'مساحتك اليومية': 'Your daily space', 'أثير': 'Atheer', 'الملف الشخصي': 'Profile', 'التنقل الرئيسي': 'Main navigation',
    'المنشورات': 'Posts', 'المقالات': 'Articles', 'الفيديوهات': 'Videos', 'البث المباشر': 'Live', 'السجلات': 'Recordings',
    'أنت تتصفح كزائر': 'You are browsing as a guest', 'سجّل الدخول لتتمكن من النشر والتعليق والبث المباشر.': 'Sign in to post, comment and go live.',
    'مساحتك': 'Your space', 'ما الجديد لديك؟': "What's new?", 'اكتب منشوراً': 'Write a post', 'شارك فكرة أو لحظة...': 'Share a thought or a moment...',
    'نشر المنشور': 'Publish post', 'لا توجد منشورات بعد': 'No posts yet', 'ابدأ الحديث بفكرة صغيرة.': 'Start with a small idea.',
    'قراءة عميقة': 'Long reads', 'مقالات المجتمع': 'Community articles', 'عنوان المقال': 'Article title', 'عنوان واضح وجذاب': 'A clear, engaging title',
    'محتوى المقال': 'Article content', 'اكتب تجربتك أو معرفتك هنا...': 'Share your experience or knowledge...', 'نشر المقال': 'Publish article',
    'لا توجد مقالات': 'No articles', 'حوّل خبرتك إلى قصة مفيدة.': 'Turn your experience into a useful story.',
    'شاهد وشارك': 'Watch and share', 'مقاطع الفيديو': 'Videos', 'عنوان الفيديو': 'Video title', 'ما الذي سيشاهده الناس؟': 'What will people watch?',
    'رابط الفيديو': 'Video link', 'إضافة الفيديو': 'Add video', 'لا توجد فيديوهات': 'No videos', 'أضف رابطاً لمقطع يستحق المشاهدة.': 'Add a link worth watching.',
    'حضورك الآن': 'You, right now', 'استوديو البث': 'Live studio', 'مصدر الكاميرا': 'Camera source', 'الكاميرا الافتراضية': 'Default camera',
    'فعّل الكاميرا لمعاينة البث': 'Turn on the camera to preview', 'مباشر الآن': 'Live now', 'إيقاف الكاميرا': 'Stop camera',
    'ذكرياتك': 'Your memories', 'سجلات البث': 'Live recordings', 'السجل فارغ': 'Nothing here yet', 'ستظهر تسجيلاتك هنا بعد إنهاء بث مباشر.': 'Recordings appear here after a live session.',
    'هويتك الرقمية': 'Your digital identity', 'تسجيل الخروج': 'Sign out', 'دخولك الخاص': 'Your access', 'إدارة الحساب': 'Manage account',
    'حذف الحساب نهائياً': 'Delete account permanently', 'حدّث بياناتك': 'Update your details', 'اسم العرض': 'Display name', 'النبذة': 'Bio',
    'رابطك الشخصي': 'Your link', 'الصورة الشخصية': 'Profile picture', 'حفظ التعديلات': 'Save changes',
    'سياسة الخصوصية': 'Privacy policy', 'اتصل بنا': 'Contact us'
  };

  // الرسائل التي يعرضها main.js
  const EN = {
    'auth.firebaseError': 'Something went wrong. Please try again.', 'auth.firebaseMissing': 'Could not reach the sign-in service.',
    'auth.loginToContinue': 'Sign in first to post or go live.', 'auth.connected': 'Signed in: {name}',
    'errors.recentLogin': 'Your session is old. Sign out, sign in again and retry.', 'errors.load': 'Could not load data.',
    'errors.save': 'Could not save.', 'errors.delete': 'Could not delete.', 'errors.accountDelete': 'Could not delete the account.',
    'errors.upload': 'Could not upload the file.', 'errors.camera': 'Could not start the camera.', 'errors.recorder': 'Recording is not supported in this browser.',
    'errors.requiredPost': 'Write your post first.', 'errors.requiredArticle': 'Enter a title and content.', 'errors.requiredVideo': 'Enter a title and a valid link.',
    'errors.invalidLink': 'Invalid link.', 'success.post': 'Post published.', 'success.article': 'Article published.', 'success.video': 'Video added.',
    'success.deleted': 'Deleted.', 'success.profile': 'Profile saved.', 'success.live': 'Recording saved.',
    'account.deleteConfirm': 'Delete your account permanently?', 'account.deleted': 'Account deleted.', 'actions.delete': 'Delete',
    'profile.defaultName': 'Atheer user', 'profile.avatarAlt': 'Profile picture', 'profile.emptyBio': 'No bio yet.',
    'logs.savedHint': 'Recording unavailable.', 'logs.recordTitle': 'Live {date}',
    'live.start': 'Go live', 'live.finish': 'End live', 'live.ready': 'Ready. The recording is saved when you finish.',
    'live.recording': 'Recording...', 'live.saved': 'Recording saved.', 'live.cameraReady': 'Camera ready.',
    'live.defaultCamera': 'Default camera', 'live.cameraNumber': 'Camera {number}'
  };

  // عناصر يتغير نصها من الكود فلا نلمسها
  const SKIP = '#profileName,#profileBio,#profileHandle,#liveStatus,#liveToggle,#authError,#toast,#composerAvatar,#profileAvatar,script,style,[data-lang-toggle]';
  const items = [];

  function collect() {
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const ar = node.nodeValue.trim();
      if (PAGE[ar] && !node.parentElement.closest(SKIP)) {
        const raw = node.nodeValue;
        items.push((l) => { node.nodeValue = l === 'en' ? raw.replace(ar, PAGE[ar]) : raw; });
      }
    }
    document.querySelectorAll('[placeholder],[aria-label]').forEach((el) => {
      ['placeholder', 'aria-label'].forEach((name) => {
        const ar = el.getAttribute(name);
        if (PAGE[ar]) items.push((l) => el.setAttribute(name, l === 'en' ? PAGE[ar] : ar));
      });
    });
  }

  function apply() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    items.forEach((update) => update(lang));
    document.querySelectorAll('[data-lang-toggle]').forEach((b) => { b.textContent = lang === 'en' ? 'العربية' : 'English'; });
    document.querySelectorAll('[data-only]').forEach((el) => { el.hidden = el.dataset.only !== lang; });
  }

  window.miniappI18n = {
    get lang() { return lang; },
    t(key, values) {
      const text = lang === 'en' ? EN[key] : null;
      if (!text) return key;
      return text.replace(/\{(\w+)\}/g, (match, name) => values?.[name] ?? match);
    }
  };

  collect();
  apply();
  document.querySelectorAll('[data-lang-toggle]').forEach((button) => button.addEventListener('click', () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    try { localStorage.setItem(KEY, lang); } catch {}
    apply();
    window.dispatchEvent(new Event('langchange'));
  }));
})();
