// ================================================================
// assets/js/site-head.js — The header hides while reading down and
// comes back on a quick scroll up. Works on the home page and on the
// article and all-news pages, which scroll on their own.
// ================================================================

const QUICK_PX = 60;    // this far up …
const QUICK_MS = 250;   // … within this time counts as a quick scroll up

const head  = document.querySelector('.site-head');
const pages = ['article-page', 'all-news-page'].map(id => document.getElementById(id)).filter(Boolean);

const _busy = () => !document.getElementById('nav-menu')?.hidden || !document.getElementById('search-row')?.hidden
  || !!head?.querySelector(':focus-visible');

export function showHead(on = true) { document.body.classList.toggle('head-hidden', !on && !_stays); }
let _stays = false;
/** The panel can keep it in place. */
export function keepHead(on) { _stays = on; if (on) showHead(); }

function _watch(target, position) {
  let last = position(), ups = [];
  target.addEventListener('scroll', () => {
    const y = Math.max(0, position()), now = performance.now(), moved = y - last;
    last = y;
    if (y < 90) { ups = []; showHead(); return; }
    if (moved > 0) { ups = []; if (moved > 2 && !_busy()) showHead(false); return; }
    ups = ups.filter(u => now - u.t < QUICK_MS);
    ups.push({ t: now, px: -moved });
    if (ups.reduce((sum, u) => sum + u.px, 0) >= QUICK_PX) showHead();
  }, { passive: true });
}

_watch(window, () => window.scrollY);
pages.forEach(p => _watch(p, () => p.scrollTop));
head?.addEventListener('focusin', () => { if (head.querySelector(':focus-visible')) showHead(); });

// Pages under the header start below it, whatever its height is.
const row = document.querySelector('.head-row');
if (row && window.ResizeObserver) {
  new ResizeObserver(() => document.documentElement.style.setProperty('--head-h', row.offsetHeight + 1 + 'px')).observe(row);
}
