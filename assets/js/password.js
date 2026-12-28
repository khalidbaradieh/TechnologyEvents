// ================================================================
// assets/js/password.js — password.html, where a signed-in member
// changes their password. Kept apart from admin.html, so the panel
// has no password field.
// ================================================================
import { changeOwnPassword, authMessage, isBadCredentials, watchSignOut, MIN_PASSWORD } from '/modules/auth.js';
import { openSession, goToLogin } from '/modules/session.js';

const $ = id => document.getElementById(id);

function say(msg, ok = false) {
  const el = $('pw-message');
  el.textContent = msg;
  el.style.display = msg ? 'block' : 'none';
  el.classList.toggle('ok', ok);
}

function strength(v) {
  const s = v.length > 10 && /[A-Z]/.test(v) && /[0-9]/.test(v) ? 3 : v.length > 6 ? 2 : v.length > 0 ? 1 : 0;
  $('pw-bar').style.background = ['transparent', 'var(--red)', 'var(--orange)', 'var(--green)'][s];
  $('pw-bar').style.width = ['0%', '33%', '66%', '100%'][s];
}
$('pw-new').addEventListener('input', e => strength(e.target.value));

$('pw-form').addEventListener('submit', async e => {
  e.preventDefault();
  const current = $('pw-current').value, next = $('pw-new').value, btn = $('pw-save');
  say('');
  if (!current) return say('⚠️ أدخل كلمة المرور الحالية');
  if (next.length < MIN_PASSWORD) return say(`⚠️ كلمة المرور الجديدة يجب أن تكون ${MIN_PASSWORD} أحرف على الأقل`);
  if (next !== $('pw-confirm').value) return say('كلمة المرور الجديدة غير متطابقة');
  btn.disabled = true;
  try {
    await changeOwnPassword(current, next);
    $('pw-form').reset(); strength('');
    say('تم تحديث كلمة المرور بنجاح! استخدمها في تسجيل الدخول القادم.', true);
  } catch (err) { say(isBadCredentials(err) ? 'كلمة المرور الحالية غير صحيحة' : authMessage(err)); }
  btn.disabled = false;
});

openSession().then(s => {
  if (!s) return goToLogin();
  watchSignOut(() => goToLogin());
  $('pw-user').value = s.member.email || '';
  $('login-screen').hidden = false;
}).catch(() => goToLogin('retry'));
