// أثير — التسجيل والدخول بالبريد الإلكتروني (Firebase compat)
let auth;
let db;
let onReady;
let passwordLogin = false;
// هل دخل المستخدم للتو بكلمة مروره؟
export const usedPassword = () => passwordLogin;

// النص حسب لغة التطبيق
const L = (ar, en) => (window.miniappI18n?.lang === 'en' ? en : ar);
const $ = (id) => document.getElementById(id);
const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}._-]{2,31}$/u;
const usernameKey = (v) => String(v || '').trim().toLocaleLowerCase('ar');
export function showView(id) {
  document.querySelectorAll('#authScreen .auth-view').forEach((v) => { v.hidden = v.id !== id; });
  message('');
}

function message(text) {
  $('authError').textContent = text;
  $('authError').hidden = !text;
}

const ERRORS = {
  'auth/email-already-in-use': ['هذا البريد مسجل. ادخل من "لدي حساب مسبقاً" أو استخدم "نسيت كلمة المرور".', 'This email is already registered. Sign in or use Forgot password.'],
  'auth/quota-exceeded': ['بلغ الموقع الحد اليومي للرسائل. حاول غداً.', 'Daily email limit reached. Try again tomorrow.'],
  'auth/invalid-email': ['البريد الإلكتروني غير صحيح.', 'Invalid email address.'],
  'auth/invalid-credential': [L('بيانات الدخول غير صحيحة.', 'Wrong sign-in details.'), 'Wrong sign-in details.'],
  'auth/wrong-password': [L('بيانات الدخول غير صحيحة.', 'Wrong sign-in details.'), 'Wrong sign-in details.'],
  'auth/user-not-found': [L('بيانات الدخول غير صحيحة.', 'Wrong sign-in details.'), 'Wrong sign-in details.'],
  'auth/invalid-action-code': ['الرابط منتهي أو استُخدم من قبل. اطلب رابطاً جديداً.', 'This link has expired or was already used.'],
  'auth/expired-action-code': ['انتهت صلاحية الرابط. اطلب رابطاً جديداً.', 'This link has expired.'],
  'auth/weak-password': ['كلمة المرور ضعيفة.', 'Weak password.'],
  'auth/too-many-requests': ['محاولات كثيرة. حاول لاحقاً.', 'Too many attempts. Try later.'],
  'auth/network-request-failed': ['تعذر الاتصال بالشبكة.', 'Network error.'],
  'auth/operation-not-allowed': ['طريقة الدخول غير مفعّلة في Firebase.', 'This sign-in method is disabled in Firebase.'],
  'auth/unauthorized-continue-uri': ['نطاق الموقع غير مضاف في Firebase.', 'This domain is not authorized in Firebase.'],
  'auth/requires-recent-login': ['انتهت الجلسة. سجّل الخروج ثم اطلب رابطاً جديداً.', 'Session expired. Sign out and sign in again.']
};

const errorText = (code) => (ERRORS[code] ? L(...ERRORS[code]) : null);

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
      message(errorText(error.code) || error.userMessage || L('حدث خطأ. حاول مرة أخرى.', 'Something went wrong. Try again.'));
    } finally {
      button.disabled = false;
    }
  });
}

const fail = (userMessage) => Object.assign(new Error(userMessage), { userMessage });

async function resolveEmail(identifier) {
  const value = usernameKey(identifier);
  if (value.includes('@')) return value;
  if (!USERNAME_RE.test(value)) throw fail(L('بيانات الدخول غير صحيحة.', 'Wrong sign-in details.'));
  const snap = await db.collection('usernames').doc(value).get();
  if (!snap.exists) throw fail(L('بيانات الدخول غير صحيحة.', 'Wrong sign-in details.'));
  return snap.data().email;
}

// الرسالة التي فيها رابط التوثيق
function sendVerification() {
  return auth.currentUser.sendEmailVerification({ url: location.origin + location.pathname });
}

// يستدعيها main.js بعد تهيئة Firebase
export function bindEmailAuth(options) {
  auth = window.firebase.auth();
  db = window.firebase.firestore();
  auth.languageCode = window.miniappI18n?.lang || 'ar';
  window.addEventListener('langchange', () => { auth.languageCode = window.miniappI18n.lang; message(''); });
  onReady = options.onReady;

  // 1) إنشاء الحساب وإرسال رابط التوثيق
  onSubmit('signupForm', async () => {
    const email = $('signupEmail').value.trim().toLowerCase();
    // كلمة مرور عشوائية مؤقتة يستبدلها المستخدم بعد التوثيق
    const temporary = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    await auth.createUserWithEmailAndPassword(email, `Aa1!${temporary}`);
    await sendVerification();
  });

  // 2) بعد الضغط على الرابط
  onSubmit('verifyForm', async () => {
    await auth.currentUser.reload();
    if (!auth.currentUser.emailVerified) throw fail(L('لم يتم التوثيق بعد. افتح الرابط في بريدك ثم اضغط متابعة.', 'Not verified yet. Open the link in your email, then press Continue.'));
    await onReady();
  });

  $('resendButton').addEventListener('click', async (event) => {
    event.target.disabled = true;
    try {
      await sendVerification();
      message(L('أعدنا إرسال الرسالة.', 'Email sent again.'));
    } catch (error) {
      message(errorText(error.code) || L('تعذر الإرسال. حاول لاحقاً.', 'Could not send. Try later.'));
    }
    setTimeout(() => { event.target.disabled = false; }, 30000);
  });

  // 3) اسم المستخدم وكلمة المرور
  onSubmit('completeForm', async () => {
    const user = auth.currentUser;
    const username = $('newUsername').value.trim();
    const key = usernameKey(username);
    const password = $('newPassword').value;
    if (!USERNAME_RE.test(username)) throw fail(L('اسم المستخدم: من 3 إلى 32 حرفاً أو رقماً، ويمكن استخدام . _ -', 'Username: 3 to 32 letters or numbers; . _ - allowed.'));
    if (password.length < 8) throw fail(L('كلمة المرور 8 أحرف على الأقل.', 'Password must be at least 8 characters.'));
    if (password !== $('newPasswordConfirm').value) throw fail(L('كلمتا المرور غير متطابقتين.', 'Passwords do not match.'));

    const nameRef = db.collection('usernames').doc(key);
    const existing = await nameRef.get();
    if (existing.exists && existing.data().uid !== user.uid) throw fail(L('اسم المستخدم محجوز.', 'Username is taken.'));

    await user.updatePassword(password);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(nameRef);
      if (snap.exists && snap.data().uid !== user.uid) throw fail(L('اسم المستخدم محجوز.', 'Username is taken.'));
      if (!snap.exists) tx.set(nameRef, { uid: user.uid, email: user.email, username, usernameLower: key });
      tx.set(db.collection('users').doc(user.uid), { name: username, username, usernameLower: key, email: user.email, passwordSet: true }, { merge: true });
    });
    await onReady();
  });

  // الدخول بالبريد أو اسم المستخدم
  onSubmit('signinForm', async () => {
    const email = await resolveEmail($('signinIdentifier').value);
    passwordLogin = true;
    try {
      await auth.signInWithEmailAndPassword(email, $('signinPassword').value);
    } catch (error) {
      passwordLogin = false;
      throw error;
    }
  });

  // نسيت كلمة المرور
  onSubmit('resetForm', async () => {
    const done = L('إذا كان الحساب مسجلاً فستصلك رسالة لإعادة تعيين كلمة المرور.', 'If the account exists, you will receive a reset email.');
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
  $('cancelVerifyButton').addEventListener('click', () => auth.signOut());
  auth.onAuthStateChanged((user) => { if (!user) passwordLogin = false; });
}
