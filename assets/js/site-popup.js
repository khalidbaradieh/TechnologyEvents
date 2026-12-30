// ================================================================
// assets/js/site-popup.js — The message set in the panel under
// «الإعلانات والرسائل ← الرسالة المنبثقة» (settings/site → popup).
//
// popup = { active, title, text, buttonLabel, buttonLink, where: 'home'|'all'|'pages',
//           pages: ['/article/123', …], position, frequency, delay, autoClose,
//           device: 'all'|'mobile'|'desktop', start, end }
//
// In the middle of the screen it is a modal <dialog> (focus stays inside, Esc
// or the backdrop closes it); in a corner or along an edge it does not block
// the page. How often a visitor sees it is kept in this browser only, and a
// changed message counts as a new one. /?popup=preview shows the saved
// message at once, whatever its settings.
// ================================================================

import { escHtml, safeUrl } from '/modules/sanitize.js';
import { lsGet, lsSet }     from '/modules/helpers.js';

const SEEN_KEY  = 'atq_popup_seen';  // { [version]: { at, count } } in localStorage
const SESSION   = 'atq_popup_session';
const POSITIONS = ['center', 'top', 'bottom', 'top-right', 'top-left', 'bottom-right', 'bottom-left'];
const DAY       = 864e5;

let _popup = null, _timer = 0, _open = null, _shownHere = new Set();
const _preview = new URLSearchParams(location.search).get('popup') === 'preview';

/** The same message gives the same version; any change to what it says starts the count again. */
function _version(p) {
  const s = [p.title, p.text, p.buttonLabel, p.buttonLink].join('\u0001');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const _path = p => (p.replace(/\/+$/, '') || '/');
const _here = () => _path(decodeURIComponent(location.pathname));

function _onThisPage(p) {
  if (p.where === 'all') return true;
  if (p.where === 'pages') return (p.pages || []).some(x => _path(String(x)) === _here());
  return _here() === '/';
}

function _inTime(p) {
  const now = Date.now(), from = Date.parse(p.start || ''), to = Date.parse(p.end || '');
  return !(from > now) && !(to <= now);
}

function _onThisDevice(p) {
  if (p.device === 'mobile')  return matchMedia('(max-width: 768px)').matches;
  if (p.device === 'desktop') return matchMedia('(min-width: 769px)').matches;
  return true;
}

function _seen() { try { return JSON.parse(lsGet(SEEN_KEY) || '{}') || {}; } catch (_) { return {}; } }

/** Whether this visitor is due to see the message again. */
function _due(p, v) {
  const last = _seen()[v];
  switch (p.frequency) {
    case 'once':    return !last;
    case 'daily':   return !last || new Date(last.at).toDateString() !== new Date().toDateString();
    case 'weekly':  return !last || Date.now() - last.at >= 7 * DAY;
    case 'session': try { return sessionStorage.getItem(SESSION) !== v; } catch (_) { return true; }
    default:        return true; // 'always': every time a page opens
  }
}

function _remember(v) {
  const seen = _seen();
  // Only the current message is kept, so old versions do not pile up
  lsSet(SEEN_KEY, JSON.stringify({ [v]: { at: Date.now(), count: (seen[v]?.count || 0) + 1 } }));
  try { sessionStorage.setItem(SESSION, v); } catch (_) { /* private mode */ }
}

function _close() {
  const box = _open;
  if (!box) return;
  _open = null;
  clearTimeout(box._autoClose);
  box.classList.add('is-leaving');
  const done = () => { if (box.open) box.close(); box.remove(); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
  else { box.addEventListener('animationend', done, { once: true }); setTimeout(done, 400); }
}

function _show(p, v) {
  if (_open || document.getElementById('maintenance-overlay')?.style.display === 'block') return;
  const position = POSITIONS.includes(p.position) ? p.position : 'center', modal = position === 'center';
  const link     = safeUrl(p.buttonLink);
  const outside  = link && !link.startsWith('/') && new URL(link, location.origin).origin !== location.origin;

  const box = document.createElement('dialog');
  box.className = `site-popup is-${position}`;
  box.setAttribute('aria-labelledby', 'site-popup-title');
  box.innerHTML = `
    <button type="button" class="site-popup-close" aria-label="إغلاق"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    ${p.title ? `<h2 class="site-popup-title" id="site-popup-title">${escHtml(p.title)}</h2>` : ''}
    <div class="site-popup-text">${String(p.text || '').split(/\n{2,}/).map(t => `<p>${escHtml(t).replace(/\n/g, '<br>')}</p>`).join('')}</div>
    ${link && p.buttonLabel ? `<a class="btn site-popup-btn" href="${escHtml(link)}"${outside ? ' target="_blank" rel="noopener"' : ''}>${escHtml(p.buttonLabel)}</a>` : ''}`;
  if (!p.title) box.setAttribute('aria-label', 'رسالة');

  box.querySelector('.site-popup-close').addEventListener('click', _close);
  box.querySelector('.site-popup-btn')?.addEventListener('click', _close);
  box.addEventListener('cancel', e => { e.preventDefault(); _close(); }); // Esc
  if (modal) box.addEventListener('click', e => { if (e.target === box) _close(); }); // the backdrop
  else box.addEventListener('keydown', e => { if (e.key === 'Escape') _close(); });

  document.body.append(box);
  _open = box;
  box.tabIndex = -1;
  if (modal) { box.showModal(); box.focus(); } // the reader starts at the message; Tab reaches its buttons
  else { const was = document.activeElement; box.show(); was?.focus?.({ preventScroll: true }); } // a corner message leaves the focus where it was
  const auto = Number(p.autoClose) || 0;
  if (auto > 0) box._autoClose = setTimeout(_close, auto * 1000);
  if (!_preview) _remember(v);
}

/**
 * Decide for the page now open. Called when the settings arrive (a page can get them
 * more than once: kept in the browser, then fresh) and when the address changes.
 * A message counts as shown on a page only once it has appeared there.
 */
let _waiting = ''; // version + page of the message whose delay is running
function _check() {
  const p = _popup, v = p && (p.text || p.title) ? _version(p) : '', key = v + _here();
  const ok = v && (_preview || (p.active && _onThisPage(p) && _inTime(p) && _onThisDevice(p) && !_shownHere.has(key) && _due(p, v)));
  if (ok && _waiting === key) return; // already on its way; the delay is not started again
  clearTimeout(_timer);
  _waiting = '';
  if (!ok) return;
  _waiting = key;
  _timer = setTimeout(() => { _waiting = ''; _shownHere.add(key); _show(p, v); },
    _preview ? 0 : Math.min(Math.max(Number(p.delay) || 0, 0), 120) * 1000);
}

/** The panel's settings: settings/site → popup. */
export function applyPopup(p) {
  const changed = JSON.stringify(p || null) !== JSON.stringify(_popup);
  _popup = p || null;
  if (!changed) return;
  if (_open && (!_popup?.active && !_preview)) _close(); // switched off while a visitor has it open
  _check();
}

// The site changes pages without reloading; check again on each address.
for (const m of ['pushState', 'replaceState']) {
  const orig = history[m];
  history[m] = function (...args) {
    const before = location.pathname, r = orig.apply(this, args);
    if (location.pathname !== before) queueMicrotask(_check);
    return r;
  };
}
addEventListener('popstate', () => _check());
