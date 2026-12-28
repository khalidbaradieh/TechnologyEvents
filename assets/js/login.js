// ================================================================
// assets/js/login.js — login.html, the sign-in page of the panel.
// Kept apart from admin.html, so the panel has no password field.
// ================================================================
import { DB } from '/config.js';
import { db } from '/modules/firebase.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { signInMember, buildSession, requestReset, authMessage, isBadCredentials } from '/modules/auth.js';
import { openSession, PANEL_PAGE } from '/modules/session.js';
import { LOGIN_DEFAULTS, cleanLoginText } from '/modules/login-text.js';

const $ = id => document.getElementById(id);
let text = {}, busy = false;

function say(msg, ok = false) {
  const el = $('login-error');
  if (msg) el.textContent = msg;
  el.style.display = msg ? 'block' : 'none';
  el.classList.toggle('ok', ok);
}

$('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (busy) return;
  const email = $('login-user').value.trim(), pass = $('login-pass').value, btn = $('login-button-text');
  if (!email || !pass) { say('⚠️ أدخل البريد الإلكتروني وكلمة المرور'); return; }
  busy = true; btn.disabled = true; say('');
  btn.classList.add('is-loading'); btn.setAttribute('aria-busy', 'true');
  try {
    const member = await signInMember(email, pass);
    localStorage.setItem('atq_rbac_user', JSON.stringify(buildSession(member)));
    location.replace(PANEL_PAGE); // the dots keep moving until the panel opens
  } catch (err) {
    // Bad credentials use the wording set in the panel.
    say(isBadCredentials(err) ? text.error || LOGIN_DEFAULTS.error : authMessage(err));
    busy = false; btn.disabled = false;
    btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy');
  } finally { $('login-pass').value = ''; }
});

$('login-forgot').addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  const { ok, message } = await requestReset($('login-user').value.trim());
  say(message, ok);
  btn.disabled = false;
});

// Wording saved in the panel
getDoc(doc(db, DB.SETTINGS, DB.S.SITE)).then(snap => {
  text = cleanLoginText(snap.data()?.login_screen);
  for (const [id, words] of [['login-logo-text', text.brand], ['login-title-text', text.title], ['login-user-label', text.userLabel],
    ['login-pass-label', text.passLabel], ['login-button-text', text.button]]) if (words) $(id).textContent = words;
  $('login-hint-text').textContent = text.hint || '';
  $('login-hint-text').hidden = !text.hint;
}).catch(() => { /* the default words stay */ });

// Already signed in: straight to the panel. After #retry the panel could not
// open, so stay here instead of sending the person back and forth.
if (location.hash === '#retry') say('تعذّر فتح لوحة التحكم. تحقق من الإنترنت ثم سجّل الدخول مجدداً');
else openSession().then(s => { if (s && !busy) location.replace(PANEL_PAGE); }).catch(() => { /* the form stays */ });
