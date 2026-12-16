// أثير — التسجيل والدخول بالبريد الإلكتروني (Firebase compat)
let auth;
let db;
let onReady;

const $ = (id) => document.getElementById(id);
const EMAIL_KEY = 'atheerSignupEmail';
// نفس قواعد الملف القديم: تقبل العربية والنقطة والشرطة
const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}._-]{2,31}$/u;
const usernameKey = (v) => String(v || '').trim().toLocaleLowerCase('ar');
let completingLink = false;
export const isLinkPending = () => completingLink;

const remember = {
  get() { try { return localStorage.getItem(EMAIL_KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(EMAIL_KEY, v); } catch {} },
  clear() { try { localStorage.removeItem(EMAIL_KEY); } catch {} }
};

export function showView(id) {
  document.querySelectorAll('#authScreen .auth-view').forEach((v) => { v.hidden = v.id !== id; });
  message('');
}

function message(text) {
  $('authError').textContent = text;
  $('authError').hidden = !text;
}

const ERRORS = {
  'auth/invalid-email': 'البريد الإلكتروني غير صحيح.',
  'auth/invalid-credential': 'بيانات الدخول غير صحيحة.',
  'auth/wrong-password': 'بيانات الدخول غير صحيحة.',
  'auth/user-not-found': 'بيانات الدخول غير صحيحة.',
  'auth/invalid-action-code': 'الرابط منتهي أو استُخدم من قبل. اطلب رابطاً جديداً.',
  'auth/expired-action-code': 'انتهت صلاحية الرابط. اطلب رابطاً جديداً.',
  'auth/weak-password': 'كلمة المرور ضعيفة.',
  'auth/too-many-requests': 'محاولات كثيرة. حاول لاحقاً.',
  'auth/network-request-failed': 'تعذر الاتصال بالشبكة.',
  'auth/operation-not-allowed': 'طريقة الدخول غير مفعّلة في Firebase.',
  'auth/unauthorized-continue-uri': 'نطاق الموقع غير مضاف في Firebase.',
  'auth/requires-recent-login': 'انتهت الجلسة. سجّل الخروج ثم اطلب رابطاً جديداً.'
};

function onSubmit(formId, handler) {
  $(formId).addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.target.querySelector('[type="submit"]');
    button.disabled = true;
    message('');
    try {
      await handler();
    } catch (error) {
      console.error(error);
      message(ERRORS[error.code] || error.userMessage || 'حدث خطأ. حاول مرة أخرى.');
    } finally {
      button.disabled = false;
    }
  });
}

const fail = (userMessage) => Object.assign(new Error(userMessage), { userMessage });

async function resolveEmail(identifier) {
  const value = usernameKey(identifier);
  if (value.includes('@')) return value;
  if (!USERNAME_RE.test(value)) throw fail('بيانات الدخول غير صحيحة.');
  const snap = await db.collection('usernames').doc(value).get();
  if (!snap.exists) throw fail('بيانات الدخول غير صحيحة.');
  return snap.data().email;
}

// 2) فتح الرابط
async function finishEmailLink(email) {
  await auth.signInWithEmailLink(email, location.href);
  completingLink = false;
  remember.clear();
  history.replaceState(null, '', location.pathname);
}

// يستدعيها main.js بعد تهيئة Firebase
export function bindEmailAuth(options) {
  auth = window.firebase.auth();
  db = window.firebase.firestore();
  auth.languageCode = 'ar';
  onReady = options.onReady;

  // 1) إرسال رابط التحقق
  onSubmit('signupForm', async () => {
    const email = $('signupEmail').value.trim().toLowerCase();
    await auth.sendSignInLinkToEmail(email, {
      url: location.origin + location.pathname,
      handleCodeInApp: true
    });
    remember.set(email);
    message('أرسلنا رابط التحقق إلى بريدك. افتحه للمتابعة، وتفقد مجلد الرسائل غير المرغوبة.');
  });

  onSubmit('confirmEmailForm', () => finishEmailLink($('confirmEmail').value.trim().toLowerCase()));

  // 3) اسم المستخدم وكلمة المرور
  onSubmit('completeForm', async () => {
    const user = auth.currentUser;
    const username = $('newUsername').value.trim();
    const key = usernameKey(username);
    const password = $('newPassword').value;
    if (!USERNAME_RE.test(username)) throw fail('اسم المستخدم: من 3 إلى 32 حرفاً أو رقماً، ويمكن استخدام . _ -');
    if (password.length < 8) throw fail('كلمة المرور 8 أحرف على الأقل.');
    if (password !== $('newPasswordConfirm').value) throw fail('كلمتا المرور غير متطابقتين.');

    const nameRef = db.collection('usernames').doc(key);
    const existing = await nameRef.get();
    if (existing.exists && existing.data().uid !== user.uid) throw fail('اسم المستخدم محجوز.');

    await user.updatePassword(password);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(nameRef);
      if (snap.exists && snap.data().uid !== user.uid) throw fail('اسم المستخدم محجوز.');
      if (!snap.exists) tx.set(nameRef, { uid: user.uid, email: user.email, username, usernameLower: key });
      tx.set(db.collection('users').doc(user.uid), { name: username, username, usernameLower: key, email: user.email, passwordSet: true }, { merge: true });
    });
    await onReady();
  });

  // الدخول بالبريد أو اسم المستخدم
  onSubmit('signinForm', async () => {
    const email = await resolveEmail($('signinIdentifier').value);
    await auth.signInWithEmailAndPassword(email, $('signinPassword').value);
  });

  // نسيت كلمة المرور
  onSubmit('resetForm', async () => {
    const done = 'إذا كان الحساب مسجلاً فستصلك رسالة لإعادة تعيين كلمة المرور.';
    try {
      await auth.sendPasswordResetEmail(await resolveEmail($('resetIdentifier').value));
    } catch (error) {
      if (!error.userMessage && error.code !== 'auth/user-not-found') throw error;
    }
    message(done);
  });

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => showView(button.dataset.view));
  });
  document.querySelectorAll('[data-show-passwords]').forEach((box) => {
    box.addEventListener('change', () => {
      box.closest('form').querySelectorAll('[data-secret]').forEach((input) => {
        input.type = box.checked ? 'text' : 'password';
      });
    });
  });
  $('cancelSetupButton').addEventListener('click', () => auth.signOut());
  $('cancelLinkButton').addEventListener('click', () => {
    completingLink = false;
    history.replaceState(null, '', location.pathname);
    showView('authSignupView');
  });

  completingLink = auth.isSignInWithEmailLink(location.href);
  if (!completingLink) return;
  const saved = remember.get();
  if (saved) {
    finishEmailLink(saved).catch((error) => {
      console.error(error);
      showView('authConfirmView');
      message(ERRORS[error.code] || 'تعذر التحقق من الرابط.');
    });
  } else {
    showView('authConfirmView'); // فُتح الرابط على جهاز أو متصفح آخر
  }
}
