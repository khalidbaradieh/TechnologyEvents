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
// iPhone and iPad (16.4 and later) give notifications only to a site opened from the home
// screen. In Safari itself the bell explains how to add it there.
const _ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const _iosVersion = Number((navigator.userAgent.match(/OS (\d+)_(\d+)/) || []).slice(1).join('.')) || 0;
const _installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const needsHomeScreen = !supported && _ios && !_installed && (_iosVersion === 0 || _iosVersion >= 16.4);
let _allowed = true, _busy = false;

const _key = () => Uint8Array.from(atob(PUSH_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const _id = async endpoint => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');
const _reg = () => navigator.serviceWorker.register('/sw.js');
async function _current() { return (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()) || null; }

function _show(on) {
  if (!btn) return;
  btn.hidden = !(supported || needsHomeScreen) || !_allowed;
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

// Where the share button is, in the browser the reader is using
const _browser = /CriOS/.test(navigator.userAgent) ? 'chrome' : /FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent) ? 'other' : 'safari';
const _where = { safari: 'أسفل الشاشة في سفاري', chrome: 'في أعلى الشاشة بجانب العنوان في كروم', other: 'في قائمة المتصفح' }[_browser];

/** How to add the site to the home screen, on an iPhone or iPad. */
function _homeScreenHelp() {
  const box = document.createElement('dialog');
  box.className = 'site-popup is-center';
  box.setAttribute('aria-labelledby', 'push-help-title');
  box.innerHTML = `
    <button type="button" class="site-popup-close" aria-label="إغلاق"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <h2 class="site-popup-title" id="push-help-title">تنبيهات الأخبار العاجلة على الآيفون</h2>
    <div class="site-popup-text">
      <p>يسمح الآيفون بالتنبيهات للمواقع المضافة إلى الشاشة الرئيسية فقط:</p>
      <ol class="push-steps">
        <li>اضغط زر المشاركة <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="زر المشاركة"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg> ${_where}.</li>
        <li>اختر «إضافة إلى الشاشة الرئيسية»${_browser === 'safari' ? '' : '، وإن لم تجده فافتح الموقع في سفاري وأضفه من هناك'}.</li>
        <li>افتح «العلوم والتقنية» من أيقونته الجديدة، ثم اضغط الجرس 🔔.</li>
      </ol>
    </div>`;
  const close = () => { box.close(); box.remove(); };
  box.querySelector('.site-popup-close').addEventListener('click', close);
  box.addEventListener('click', e => { if (e.target === box) close(); });
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}

btn?.addEventListener('click', async () => {
  if (needsHomeScreen) return _homeScreenHelp();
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
  if (!supported) return _show(false); // shown anyway on an iPhone that needs the home screen
  _current().then(sub => _show(!!sub && Notification.permission === 'granted')).catch(() => _show(false));
}

applyPushButton();
