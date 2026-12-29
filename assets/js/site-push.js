// ================================================================
// assets/js/site-push.js — «تنبيهات الأخبار العاجلة»: the bell in the header.
// A reader turns alerts on with one tap (the browser asks for permission
// only then, never on arrival), and off with another. The browser's push
// address is kept in push_subs/<sha-256 of the address>; api/push.js sends.
// Hidden where the browser cannot receive notifications (an iPhone needs
// the site added to the home screen first), and when the panel hides it.
// ================================================================

import { PUSH_PUBLIC_KEY } from '/modules/push-key.js';
import { fire }            from '/assets/js/site-db.js';
import { showToast }       from '/modules/helpers.js';

const btn = document.getElementById('push-btn');
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
let _allowed = true, _busy = false;

const _key = () => Uint8Array.from(atob(PUSH_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const _id = async endpoint => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');
const _reg = () => navigator.serviceWorker.register('/sw.js');
async function _current() { return (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()) || null; }

function _show(on) {
  if (!btn) return;
  btn.hidden = !supported || !_allowed;
  btn.classList.toggle('is-on', on);
  btn.setAttribute('aria-pressed', String(on));
  const label = on ? 'تنبيهات الأخبار العاجلة مفعّلة. اضغط لإيقافها' : 'فعّل تنبيهات الأخبار العاجلة';
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

async function _turnOn() {
  if (Notification.permission === 'denied') {
    showToast('التنبيهات محظورة لهذا الموقع في متصفحك. اسمح بها من إعدادات الموقع ثم أعد المحاولة');
    return;
  }
  if (await Notification.requestPermission() !== 'granted') return;
  const reg = await _reg();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: _key() });
  const { endpoint, keys } = sub.toJSON();
  const f = await fire();
  await f.setDoc(f.doc(f.db, 'push_subs', await _id(endpoint)), { endpoint, p256dh: keys.p256dh, auth: keys.auth, at: f.serverTimestamp() });
  _show(true);
  showToast('ستصلك الأخبار العاجلة كتنبيه على هذا الجهاز');
}

async function _turnOff(sub) {
  const f = await fire();
  await f.deleteDoc(f.doc(f.db, 'push_subs', await _id(sub.endpoint))).catch(() => { /* removed by the sender if it fails */ });
  await sub.unsubscribe();
  _show(false);
  showToast('أوقفت التنبيهات على هذا الجهاز');
}

btn?.addEventListener('click', async () => {
  if (_busy || !supported) return;
  _busy = true;
  try {
    const sub = await _current();
    if (sub && Notification.permission === 'granted') await _turnOff(sub); else await _turnOn();
  } catch (e) {
    console.warn('[Push]', e);
    showToast('تعذّر تفعيل التنبيهات. حاول مرة أخرى');
  } finally { _busy = false; }
});

/** settings/site → site_buttons['push-btn'] === false hides the bell. */
export function applyPushButton(controls = {}) {
  _allowed = controls['push-btn'] !== false;
  if (!supported) return _show(false);
  _current().then(sub => _show(!!sub && Notification.permission === 'granted')).catch(() => _show(false));
}

applyPushButton();
