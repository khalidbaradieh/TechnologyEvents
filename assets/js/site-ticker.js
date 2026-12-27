// ================================================================
// assets/js/site-ticker.js — Moving strip of latest news
// Texts, speed and visibility come from the control panel.
// ================================================================

import { _fb, getNewsData } from '/assets/js/site-state.js';
import { storyLink }        from '/assets/js/site-cards.js';
import { escHtml }          from '/modules/sanitize.js';

const DEFAULT_SPEED = 60;
let _html = '';

const _strip = () => document.getElementById('site-ticker');

/** Panel value 10 (fastest) to 208 (slowest) → pixels per second. */
const _pxPerSec = () => 2000 / Math.min(Math.max(Number(_fb.site?.ticker_speed) || DEFAULT_SPEED, 10), 208);

function _size() {
  const strip = _strip();
  const run   = strip?.querySelector('.ticker-run');
  const list  = run?.firstElementChild;
  if (!list || strip.hidden || !list.offsetWidth) return;
  // Enough copies to fill the strip while one copy scrolls out of view.
  const copies = Math.ceil(run.parentElement.clientWidth / list.offsetWidth) + 1;
  while (run.children.length > copies) run.lastElementChild.remove();
  while (run.children.length < copies) {
    const copy = list.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    copy.querySelectorAll('a').forEach(a => { a.tabIndex = -1; });
    run.append(copy);
  }
  run.style.setProperty('--ticker-shift', list.offsetWidth + 'px');
  run.style.setProperty('--ticker-time', (list.offsetWidth / _pxPerSec()).toFixed(1) + 's');
}

/** Show the active panel texts. A text that is an article's title opens it. */
export function renderTicker() {
  const strip = _strip();
  if (!strip) return;
  const items = (_fb.latest || []).filter(l => l && l.status === 'نشط' && String(l.text || '').trim())
    .sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  strip.hidden = !items.length || _fb.site?.ticker_visible === false;
  if (strip.hidden) return;

  const byTitle = new Map(getNewsData().filter(n => n.status === 'منشور').map(n => [String(n.title).trim(), n]));
  const html = items.map(l => {
    const text  = String(l.text).trim();
    const story = byTitle.get(text);
    return `<li>${story ? `<a ${storyLink(story)}>${escHtml(text)}</a>` : escHtml(text)}</li>`;
  }).join('');
  if (html !== _html) {
    _html = html;
    strip.querySelector('.ticker-run').innerHTML = `<ul>${html}</ul>`;
  }
  _size();
}

const _pause = document.getElementById('ticker-pause');
_pause?.addEventListener('click', () => {
  const paused = _strip().classList.toggle('paused');
  _pause.setAttribute('aria-label', paused ? 'تشغيل الشريط' : 'إيقاف الشريط');
});
window.addEventListener('resize', _size);
document.fonts?.ready.then(_size);
