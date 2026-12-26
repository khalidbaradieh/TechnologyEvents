// ================================================================
// assets/js/site-news-render.js — Home page, topic choice, search,
// category results and the all-news page.
// ================================================================

import { _fb, _reg, getNewsData }        from '/assets/js/site-state.js';
import { storyCard, groupByDay, dayHtml, storyDay, todayKey, storyLink } from '/assets/js/site-cards.js';
import { stripTags, lsGet, lsSet, jsonParse } from '/modules/helpers.js';
import { escHtml }                       from '/modules/sanitize.js';
import { checkBreaking }                 from '/assets/js/site-breaking.js';

const STORIES_STEP = 10;
let _storiesWanted = STORIES_STEP; // whole days are shown until at least this many stories

const $         = id => document.getElementById(id);
const _isPub    = n => n.status === 'منشور';
const published = () => getNewsData().filter(_isPub);
const byNewest  = (a, b) => (Number(b.id) || 0) - (Number(a.id) || 0);

// Replacing identical markup would reload every photo, so skip it.
function _setHtml(el, html) {
  if (!el || el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

// ── MAIN STORY ────────────────────────────────────────────────────
/** Urgent first, then what the editor pinned or marked, then the newest. */
export function pickLead(pub) {
  const pinned = _fb.site?.wide_pinned;
  return pub.find(n => n.priority === 'عاجل' || n.alsoHero)
      || (pinned && pub.find(n => String(n.id) === String(pinned)))
      || pub.find(n => n.priority === 'ابرز المقالات')
      || pub.find(n => n.priority === 'مميز' || n.alsoFeatured)
      || pub[0];
}

function _leadHtml(n) {
  _reg(n);
  const excerpt = stripTags(n.excerpt || '');
  return `<a class="lead${n.thumbnail ? '' : ' no-photo'}" ${storyLink(n)}>
    ${n.thumbnail ? `<img src="${escHtml(n.thumbnail)}" alt="">` : ''}
    <div class="lead-text">
      <p class="story-cat">${n.priority === 'عاجل' ? '<b class="urgent">عاجل</b>' : ''}${escHtml(n.cat || '')}</p>
      <h1>${escHtml(n.title)}</h1>
      ${excerpt ? `<p class="lead-excerpt">${escHtml(excerpt)}</p>` : ''}
    </div></a>`;
}

// ── TOPICS THE READER FOLLOWS (kept on this device) ───────────────
const TOPICS_KEY = 'atq_topics';
const _saved     = jsonParse(lsGet(TOPICS_KEY), []);
const _topics    = new Set(Array.isArray(_saved) ? _saved : []);

export function _applyCatsStrip(cats) {
  const list = $('topic-list');
  if (!list) return;
  const names = cats.map(c => c.name).filter(Boolean);
  // A topic removed in the control panel must not keep filtering.
  [..._topics].forEach(t => { if (!names.includes(t)) _topics.delete(t); });
  _setHtml(list, ['', ...names].map(name =>
    `<button type="button" class="topic" data-topic="${escHtml(name)}">${escHtml(name || 'الكل')}</button>`).join(''));
  _syncTopics();
}

function _syncTopics() {
  document.querySelectorAll('#topic-list .topic').forEach(b => {
    const t = b.dataset.topic;
    b.setAttribute('aria-pressed', String(t ? _topics.has(t) : !_topics.size));
  });
}

// Repeat visits show the topics at once, together with the cached news.
const _cachedCats = jsonParse(lsGet('atq_cache_cats'), []);
if (Array.isArray(_cachedCats) && _cachedCats.length) _applyCatsStrip(_cachedCats);

$('topic-list')?.addEventListener('click', e => {
  const b = e.target.closest('.topic');
  if (!b) return;
  const t = b.dataset.topic;
  if (!t) _topics.clear();
  else if (!_topics.delete(t)) _topics.add(t);
  lsSet(TOPICS_KEY, JSON.stringify([..._topics]));
  _storiesWanted = STORIES_STEP;
  _syncTopics();
  _renderDays();
});

// ── DAYS ──────────────────────────────────────────────────────────
function _renderDays() {
  const pub   = published();
  const lead  = pickLead(pub);
  const list  = _topics.size ? pub.filter(n => _topics.has(n.cat)) : pub.filter(n => n !== lead);
  const days  = groupByDay(list);
  let shown = 0;
  for (let n = 0; shown < days.length && n < _storiesWanted; shown++) n += days[shown].items.length;
  _setHtml($('main-news-grid'), days.length
    ? days.slice(0, shown).map(dayHtml).join('')
    : (_topics.size ? '<p class="empty">لا توجد أخبار في المواضيع التي اخترتها. اختر موضوعاً آخر أو اضغط «الكل».</p>' : ''));
  const more = $('show-more-wrap');
  if (more) more.hidden = days.length <= shown;
}

export function showMoreNews() {
  const before = document.querySelectorAll('#main-news-grid .day').length;
  _storiesWanted = document.querySelectorAll('#main-news-grid .story').length + STORIES_STEP;
  _renderDays();
  document.querySelectorAll('#main-news-grid .day')[before]?.querySelector('a')?.focus({ preventScroll: true });
}

// ── MAIN RENDER (called by Firebase onSnapshot) ───────────────────
export function renderSite() {
  checkBreaking();
  const pub  = published();
  const hero = $('site-hero');
  if (!_fb.news && !pub.length) {
    if (window._newsSettled) _setHtml(hero, '<p class="empty">تعذّر تحميل الأخبار. تحقق من اتصالك ثم أعد تحميل الصفحة.</p>');
    return;
  }
  document.body.classList.remove('is-loading');
  if (!pub.length) { _setHtml(hero, '<p class="empty">لا توجد أخبار منشورة حالياً.</p>'); return; }
  pub.forEach(_reg);
  _setHtml(hero, _leadHtml(pickLead(pub)));
  _renderDays();
}

// ── RESULTS (category or search) ──────────────────────────────────
function _showResults(on) {
  $('cat-filter-section').hidden = !on;
  $('home').hidden = on;
}

function _results(title, items, emptyText) {
  _showResults(true);
  $('cat-filter-title').textContent = title;
  _setHtml($('cat-filter-grid'), items.map(n => storyCard(n, 'g', { date: true })).join(''));
  const empty = $('cat-empty');
  empty.hidden = items.length > 0;
  empty.textContent = emptyText;
}

function _setActiveNav(el) {
  document.querySelectorAll('#nav-links a').forEach(a => a.classList.remove('active'));
  if (el) el.classList.add('active');
}

function _closeOverlays() {
  if ($('article-page')?.style.display === 'block') window.closeArticle?.();
  if ($('all-news-page')?.style.display === 'block') closeAllNewsPage();
}

export function filterByCat(cat) {
  if (cat === 'الكل') { _showResults(false); return; }
  const isToday = cat === 'اليوم';
  const today   = todayKey();
  _results(isToday ? 'أخبار اليوم' : cat,
    published().filter(n => isToday ? storyDay(n)?.key === today : n.cat === cat).sort(byNewest),
    isToday ? 'لم تُنشر أخبار اليوم بعد.' : 'لا توجد أخبار في هذا القسم حالياً.');
}

export function navFilter(cat, el) {
  _closeOverlays();
  _setActiveNav(el);
  filterByCat(cat);
  window.scrollTo({ top: 0 });
  return false;
}

export function clearCatFilter() {
  _closeOverlays();
  const input = document.querySelector('.search-box input');
  if (input) input.value = '';
  _setActiveNav($('nav-all'));
  _showResults(false);
}

const _matches = (n, q) => [n.title, stripTags(n.excerpt || ''), n.cat, n.author]
  .some(v => String(v || '').toLowerCase().includes(q));

export function liveSearch(value) {
  const q = value.trim().toLowerCase();
  if (!q) { _setActiveNav($('nav-all')); _showResults(false); return; }
  _setActiveNav(null);
  _results(`نتائج البحث عن «${value.trim()}»`, published().filter(n => _matches(n, q)).sort(byNewest),
    'لا توجد نتائج. جرّب كلمة أخرى.');
}

// ── ALL-NEWS PAGE ─────────────────────────────────────────────────
export function openAllNewsPage() {
  const page = $('all-news-page');
  if (!page) return;
  if ($('article-page')?.style.display === 'block') window.closeArticle?.();
  const cats = [...new Set(published().map(n => n.cat).filter(Boolean))].sort();
  _setHtml($('all-news-cat-filter'), '<option value="">كل الأقسام</option>' +
    cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join(''));
  renderAllNewsPage();
  page.style.display = 'block';
  page.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  _setActiveNav($('nav-allnews'));
  page.focus({ preventScroll: true });
  const ad = _fb.site?.ad_allnews || window._adAllnewsData;
  if (ad) window._applyAdBanner?.('allnews', ad);
}

export function closeAllNewsPage() {
  const page = $('all-news-page');
  if (!page) return;
  page.style.display = 'none';
  document.body.style.overflow = '';
  _setActiveNav($('nav-all'));
}

export function renderAllNewsPage() {
  const q    = ($('all-news-search')?.value || '').toLowerCase().trim();
  const cat  = $('all-news-cat-filter')?.value || '';
  const list = published().filter(n => (!cat || n.cat === cat) && (!q || _matches(n, q))).sort(byNewest);
  $('all-news-count').textContent = `(${list.length.toLocaleString('ar-EG')})`;
  _setHtml($('all-news-grid'), list.map(n => storyCard(n, 'g', { date: true })).join(''));
  $('all-news-empty').hidden = list.length > 0;
}
