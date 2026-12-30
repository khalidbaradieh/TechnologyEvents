// ================================================================
// assets/js/site-news-render.js — Home page, topic choice, search,
// category results and the all-news page.
// ================================================================

import { _fb, _reg, getNewsData, pageSettings } from '/assets/js/site-state.js';
import { storyCard, storyRow, storyDay, todayKey, storyLink, latestMeta, photoImg, sectionUrl, sectionFromSlug,
         authorUrl, searchUrl, articleIdFromUrl, siteCats } from '/assets/js/site-cards.js';
import { stripTags, lsGet, lsSet, jsonParse, showToast, searchKey } from '/modules/helpers.js';
import { escHtml }                       from '/modules/sanitize.js';
import { getBookmarks }                  from '/modules/storage.js';
import { sideLists, listStories, listEvents, dayBox, eventDays } from '/modules/side-lists.js';
import { setBasePage, openArticle }      from '/assets/js/site-article.js';
import { isPageSlug, openInfoPage }      from '/assets/js/site-pages.js';
import { checkBreaking }                 from '/assets/js/site-breaking.js';

const _blocks = pageSettings; // chosen in the panel
let _added = 0; // rows the reader added to the "more news" list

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

// ── LATEST NEWS ───────────────────────────────────────────────────
// Newest first, unless the panel pins a story (field "pin"):
// 'hero' puts it in the banner, 'latest' at the top of the latest news.
// Readers' articles stay in «مشاركات القراء», their section and the search,
// unless they are pinned.
function _homeOrder() {
  const pub    = published().filter(n => !n.fromReader || n.pin).sort(byNewest);
  const hero   = pub.find(n => n.pin === 'hero') || pub.find(n => n.pin !== 'latest') || pub[0];
  const rest   = pub.filter(n => n !== hero);
  return [hero, ...rest.filter(n => n.pin === 'latest'), ...rest.filter(n => n.pin !== 'latest')].filter(Boolean);
}

function _leadHtml(n, withExcerpt) {
  _reg(n);
  const excerpt = withExcerpt ? stripTags(n.excerpt || '') : '';
  return `<a class="lead" ${storyLink(n)}>
    ${photoImg(n, 'lead')}
    <div class="lead-text">
      ${latestMeta(n)}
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
  _added = 0;
  _syncTopics();
  _renderMore();
});

// ── MORE NEWS ─────────────────────────────────────────────────────
function _renderMore() {
  const pub  = _homeOrder(), { hero, latest, topics, more } = _blocks(), wanted = more.count + _added;
  const chosen = topics.active && _topics.size;
  // Without a topic choice, the list carries on from where the blocks above it stop.
  const list = chosen ? pub.filter(n => _topics.has(n.cat)) : pub.slice((hero.active ? 1 : 0) + (latest.active ? latest.count : 0));
  _setHtml($('main-news-grid'), list.length
    ? list.slice(0, wanted).map(storyRow).join('')
    : (chosen ? '<p class="empty">لا توجد أخبار في المواضيع التي اخترتها. اختر موضوعاً آخر أو اضغط «الكل».</p>' : ''));
  $('section-title-el').hidden = !list.length && !chosen;
  $('show-more-wrap').hidden   = list.length <= wanted;
  _renderSide(published().sort(byNewest));
}

// ── BESIDE THE LIST: the lists set up in the panel ────────────────
function _eventRow(e) {
  const [day, month] = dayBox(e.date), out = /^https:/.test(e.url);
  const inside = `<time datetime="${e.date}"><b>${day}</b>${month}</time><span>${escHtml(e.title)}<small>${escHtml([eventDays(e), e.place].filter(Boolean).join('، '))}</small></span>`;
  return `<li>${e.url ? `<a href="${escHtml(e.url)}"${out ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inside}</a>` : `<div>${inside}</div>`}</li>`;
}

function _renderSide(pub) {
  const html = sideLists(_fb.site).filter(l => l.active).map(l => {
    const stories = listStories(l, pub, _fb.views);
    const events = listEvents(l);
    const submit = _blocks().submit, invite = l.id === 'readers' && submit.active; // readers can add to this one, so it is shown even when empty
    if (!stories.length && !events.length && !invite) return '';
    const color = l.color ? ` style="--title-bg:${l.color};--title-text:${window.siteTheme.textOn(l.color)}"` : '';
    if (events.length) return `<section data-list="${escHtml(l.id)}"><h2 class="side-title"${color}>${escHtml(l.name)}</h2><ul class="side-events">${events.map(_eventRow).join('')}</ul></section>`;
    return `<section data-list="${escHtml(l.id)}"><h2 class="side-title"${color}>${escHtml(l.name)}</h2>${
      invite ? '<button class="side-btn" data-do="openSubmitModal">' + escHtml(submit.name) + '</button>' : ''}${
      stories.length ? `<ol>${stories.map(n => `<li><a ${storyLink(n)}>${escHtml(n.title)}</a></li>`).join('')}</ol>` : '<p>اكتب في العلوم أو التقنية، وننشر مقالتك هنا باسمك بعد مراجعتها.</p>'}</section>`;
  }).join('');
  _setHtml($('home-side'), html);
  $('home-side').hidden = !html;
}

export function showMoreNews() {
  const before = document.querySelectorAll('#main-news-grid .story').length;
  _added = before;
  _renderMore();
  document.querySelectorAll('#main-news-grid .story')[before]?.querySelector('a')?.focus({ preventScroll: true });
}

// ── MAIN RENDER (called by main.js) ───────────────────
export function renderSite() {
  checkBreaking();
  const pub  = _homeOrder();
  const hero = $('site-hero');
  if (!_fb.news && !pub.length) {
    if (window._newsSettled) _setHtml(hero, '<p class="empty">تعذّر تحميل الأخبار. تحقق من اتصالك ثم أعد تحميل الصفحة.</p>');
    return;
  }
  document.body.classList.remove('is-loading');
  if (!pub.length) { hero.hidden = false; _setHtml($('site-latest'), ''); _setHtml(hero, '<p class="empty">لا توجد أخبار منشورة حالياً.</p>'); return; }
  pub.forEach(_reg);
  const b = _blocks(), first = b.hero.active ? 1 : 0; // without the main story, the lists start from it
  document.documentElement.style.setProperty('--hero-height', b.hero.height + 'px');
  hero.hidden = !b.hero.active;
  _setHtml(hero, b.hero.active ? _leadHtml(pub[0], b.hero.excerpt) : '');
  $('latest-title').textContent = b.latest.name;
  $('site-latest').setAttribute('aria-label', b.latest.name);
  $('site-latest').style.setProperty('--columns', b.latest.columns);
  _setHtml($('site-latest'), b.latest.active ? pub.slice(first, first + b.latest.count).map(n => storyCard(n, 'r')).join('') : '');
  $('cats-strip').hidden = !b.topics.active || !b.more.active; // the topics choose what the list shows
  $('cats-strip').setAttribute('aria-label', b.topics.name);
  document.querySelector('.topics-label').textContent = b.topics.name;
  $('section-title-el').textContent = b.more.name;
  $('more-main').hidden = !b.more.active;
  _renderMore();
}

// ── RESULTS (category or search) ──────────────────────────────────
function _showResults(on) {
  $('cat-filter-section').hidden = !on;
  $('home').hidden = on;
}

/** Cards of a page, with «عرض المزيد» when the panel limits how many are shown at first (0 = all). */
function _cards(grid, more, items, { count, columns }, added) {
  const wanted = count ? count + added : items.length;
  $(grid).style.setProperty('--columns', columns);
  _setHtml($(grid), items.slice(0, wanted).map(n => storyCard(n, 'g', { date: true })).join(''));
  $(more).hidden = items.length <= wanted;
}
function _addCards(grid, draw) {
  const before = $(grid).children.length;
  draw();
  $(grid).children[before]?.querySelector('a')?.focus({ preventScroll: true });
}

let _found = [], _foundAdded = 0; // the open results, and what the reader added to them
const _drawFound = () => _cards('cat-filter-grid', 'cat-filter-more', _found, _blocks().lists, _foundAdded);
export const showMoreResults = () => _addCards('cat-filter-grid', () => { _foundAdded += _blocks().lists.count; _drawFound(); });

function _results(title, items, emptyText, about = '') {
  _showResults(true);
  $('cat-filter-title').textContent = title;
  const desc = _blocks().lists.desc ? about : '';
  $('cat-filter-desc').textContent = desc;
  $('cat-filter-desc').hidden = !desc;
  _found = items; _foundAdded = 0;
  _drawFound();
  const empty = $('cat-empty');
  empty.hidden = items.length > 0;
  empty.textContent = emptyText;
}

// What the header bar marks as current: a section name, HOME, ALL_NEWS or null.
const HOME = 'الكل', ALL_NEWS = '@all';
let _current = HOME;

function _setActiveNav(current) {
  _current = current;
  syncActiveNav();
}

export function syncActiveNav() {
  document.querySelectorAll('.nav-bar a, #saved-btn').forEach(a => {
    const on = _current !== null && (_current === ALL_NEWS ? 'allnews' in a.dataset : _current === SAVED ? 'saved' in a.dataset : a.dataset.cat === _current);
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  // A section inside the closed menu is marked on the menu button.
  $('nav-more')?.classList.toggle('active', !!document.querySelector('#nav-menu .active'));
}

function _closeOverlays() {
  if ($('article-page')?.style.display === 'block') window.closeArticle?.({ fromHistory: true });
  if ($('all-news-page')?.style.display === 'block') _hideAllNews();
}

/** Every list has its own address. `fromHistory`: the address is already right. */
function _open(nav, path, title, desc, opts) {
  _closeOverlays();
  _setActiveNav(nav);
  setBasePage(path, title, desc, opts);
  window.scrollTo({ top: 0 });
}

export function filterByCat(cat) {
  const isToday = cat === 'اليوم', today = todayKey();
  _results(isToday ? 'أخبار اليوم' : cat,
    published().filter(n => isToday ? storyDay(n)?.key === today : n.cat === cat).sort(byNewest),
    isToday ? 'لم تُنشر أخبار اليوم بعد.' : 'لا توجد أخبار في هذا القسم حالياً.', siteCats().find(c => c.name === cat)?.desc);
}

export function openAuthor(name, opts) {
  _open(null, authorUrl(name), `أخبار ${name}`, `كل ما كتبه ${name}.`, opts);
  _results(name, published().filter(n => n.author === name && n.showAuthor !== false).sort(byNewest), 'لا توجد أخبار لهذا الكاتب.');
}

// ── SAVED ARTICLES (kept on this device) ──────────────────────────
const SAVED = '@saved';
export function openSaved(opts) {
  const { name } = _blocks().saved;
  _open(SAVED, '/saved', name, '', opts);
  const live = published();
  _results(name, getBookmarks().map(b => live.find(n => String(n.id) === String(b.id))).filter(Boolean),
    'لم تحفظ أي خبر بعد. افتح خبراً واضغط «حفظ» ليظهر هنا.');
}

export function navFilter(cat, opts) {
  if (cat === HOME) { clearCatFilter(opts); window.scrollTo({ top: 0 }); return false; }
  const desc = siteCats().find(c => c.name === cat)?.desc || '';
  _open(cat, cat === 'اليوم' ? '/latest' : sectionUrl(cat), cat, desc, opts);
  filterByCat(cat);
  return false;
}

export function clearCatFilter(opts) {
  _closeOverlays();
  const input = document.querySelector('#search-row input');
  if (input) input.value = '';
  window._toggleSearch?.(false);
  _setActiveNav(HOME);
  _showResults(false);
  setBasePage('/', '', '', opts);
}

/** Every word must be somewhere in the story's title, summary, section, author or keywords. */
const _matches = (n, q) => {
  const all = searchKey([n.title, stripTags(n.excerpt || ''), n.cat, n.author, ...(Array.isArray(n.tags) ? n.tags : [])].join(' '));
  return searchKey(q).split(/\s+/).every(word => all.includes(word));
};

export function liveSearch(value, opts = {}) {
  const q = value.trim();
  if (!q) { _setActiveNav(HOME); _showResults(false); setBasePage('/'); return; }
  _closeOverlays(); // the search box also works while an article is open
  _setActiveNav(null);
  // One step in the history for the whole search, not one for every letter.
  setBasePage(searchUrl(value.trim()), `نتائج البحث عن «${value.trim()}»`, '', { replace: location.pathname === '/search', ...opts });
  _results(`نتائج البحث عن «${value.trim()}»`, published().filter(n => _matches(n, q)).sort(byNewest),
    'لا توجد نتائج. جرّب كلمة أخرى.');
}

// ── ALL-NEWS PAGE ─────────────────────────────────────────────────
export function openAllNewsPage(opts) {
  const page = $('all-news-page');
  if (!page) return;
  if ($('article-page')?.style.display === 'block') window.closeArticle?.({ fromHistory: true });
  setBasePage('/latest', _blocks().all.name, 'كل أخبار العلوم والتقنية، الأحدث أولاً.', opts);
  const cats = [...new Set(published().map(n => n.cat).filter(Boolean))].sort();
  _setHtml($('all-news-cat-filter'), '<option value="">كل الأقسام</option>' +
    cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join(''));
  _allAdded = 0;
  _drawAll();
  page.style.display = 'block';
  page.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  _setActiveNav(ALL_NEWS);
  page.focus({ preventScroll: true });
  const ad = _fb.site?.ad_allnews;
  if (ad) window._applyAdBanner?.('allnews', ad);
}

function _hideAllNews() {
  $('all-news-page').style.display = 'none';
  document.body.style.overflow = '';
}

export function closeAllNewsPage() {
  if ($('all-news-page')?.style.display !== 'block') return;
  _hideAllNews();
  _setActiveNav(HOME);
  _showResults(false);
  setBasePage('/');
}

let _allAdded = 0;
export const showMoreAllNews = () => _addCards('all-news-grid', () => { _allAdded += _blocks().all.count; _drawAll(); });
/** Another search or section starts from the first stories again. */
export function searchAllNews() { _allAdded = 0; _drawAll(); }
export const renderAllNewsPage = () => _drawAll();
function _drawAll() {
  const set = _blocks().all;
  $('all-news-title').textContent = set.name;
  if (!set.tools) { $('all-news-search').value = ''; $('all-news-cat-filter').value = ''; }
  document.querySelector('.all-news-toolbar').hidden = !set.tools;
  const q    = ($('all-news-search')?.value || '').trim();
  const cat  = $('all-news-cat-filter')?.value || '';
  const list = published().filter(n => (!cat || n.cat === cat) && (!q || _matches(n, q))).sort(byNewest);
  $('all-news-count').textContent = `(${list.length.toLocaleString('ar-EG')})`;
  _cards('all-news-grid', 'all-news-more', list, set, _allAdded);
  $('all-news-empty').hidden = list.length > 0;
}

// ── ADDRESSES ─────────────────────────────────────────────────────
let _routed = location.pathname === '/' && !location.hash.startsWith('#article-');
if (!_routed) document.body.classList.add('is-routing'); // keeps the home page from flashing first

/** Show what the address asks for: on arrival, and on back and forward. */
export function showRoute(opts = { fromHistory: true }) {
  _routed = true;
  document.body.classList.remove('is-routing');
  const [kind = '', value = ''] = location.pathname.split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (_) { return p; } });
  const id = articleIdFromUrl();
  if (id) {
    const art = published().find(n => String(n.id) === id);
    if (art) { openArticle(art, { fromHistory: kind === 'article' }); return; }
    window.closeArticle?.({ fromHistory: true }); // the page may have come with it open (api/article.js)
    clearCatFilter({ replace: true });
    showToast('هذا الخبر غير متاح');
  }
  else if (kind === 'section' && sectionFromSlug(value)) navFilter(sectionFromSlug(value), opts);
  else if (kind === 'author' && value) openAuthor(value, opts);
  else if (kind === 'search') {
    const q = new URLSearchParams(location.search).get('q') || '';
    window._toggleSearch?.(true);
    const input = document.querySelector('#search-row input');
    if (input) input.value = q;
    if (q) liveSearch(q, opts); else { _closeOverlays(); _showResults(false); }
  }
  else if (kind === 'saved')  openSaved(opts);
  else if (kind === 'latest') openAllNewsPage(opts);
  else if (kind === 'page' ? value : isPageSlug(kind)) openInfoPage(kind === 'page' ? value : kind, opts);
  else clearCatFilter(kind ? { replace: true } : opts);
}

/** On arrival: wait for what the address needs, then show it once. */
export function tryRoute(force = false) {
  if (_routed) return;
  const kind = location.pathname.split('/')[1];
  const ready = kind === 'section' ? _fb.news && siteCats().length : kind === 'page' || isPageSlug(kind) ? _fb.site : _fb.news;
  if (!ready && !force) return;
  showRoute();
  document.documentElement.classList.remove('arriving');
}
window.addEventListener('popstate', () => showRoute());
