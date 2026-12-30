// ================================================================
// assets/js/site-article.js — Article overlay open/close/interact
// Handles: openArticle, closeArticle, share, likes, views, bookmarks,
//          SEO meta tags, reading progress, comments, related news.
// ================================================================

import { HOME_SEO, generalSettings, hiddenParts } from '/modules/sections.js';
import { _fb, _reg, getNewsData, pageSettings }  from '/assets/js/site-state.js';
import { relatedRow, articleUrl, photoOf, storyDay, fullDate, sectionUrl, authorUrl, searchUrl, photoImg } from '/assets/js/site-cards.js';
import { photoSizes }               from '/modules/photos.js';
import { showHead }                 from '/assets/js/site-head.js';
import { _applyAdBanner }           from '/assets/js/site-ads.js';
import { readTime, showToast, stripTags, lsGet, lsSet,
         toArabicDigits,
         formatCount }              from '/modules/helpers.js';
import { getBookmarks, saveBookmarks,
         getLikedByMe,  saveLikedByMe } from '/modules/storage.js';
import { trackPage, trackRead, isCounted } from '/assets/js/site-stats.js';
import { fire }                     from '/assets/js/site-db.js';
import { loadStory }                from '/assets/js/site-data.js';
import { showComments, resetComments } from '/assets/js/site-comments.js';
import { escHtml, cleanHtml }       from '/modules/sanitize.js';

// Session-level set of already-viewed article IDs (prevents double-counting per session)
const _VIEWED_KEY = 'atq_viewed_articles';

// ─── READING PROGRESS ────────────────────────────────────────────
export function _updateProgress() {
  const page = document.getElementById('article-page');
  const prog = document.getElementById('reading-progress');
  if (!page || !prog) return;
  const max = page.scrollHeight - page.clientHeight;
  const pct = max > 0 ? page.scrollTop / max : 0;
  prog.style.transform = `scaleX(${pct})`;
}

const _viewsText = v => `${v} مشاهدة`;

// ─── VIEW COUNTER ────────────────────────────────────────────────
export function _incrementArticleViews(article) {
  if (!article || !article.id) return;
  try {
    const viewed = JSON.parse(sessionStorage.getItem(_VIEWED_KEY) || '[]');
    if (viewed.indexOf(String(article.id)) !== -1) return;
    viewed.push(String(article.id));
    sessionStorage.setItem(_VIEWED_KEY, JSON.stringify(viewed));
  } catch (_) { /* silent */ }

  const counted = isCounted();
  if (counted) trackRead(article.id);
  fire().then(async ({ db, doc, getDoc, setDoc, increment }) => {
    const ref = doc(db, 'views', String(article.id));
    if (counted) await setDoc(ref, { count: increment(1) }, { merge: true });
    return getDoc(ref);
  }).then(snap => { (_fb.views ??= {})[article.id] = Number(snap.data()?.count) || 0; _showViews(article); })
    .catch(() => { /* reading matters more than counting */ });
}

function _showViews(article) {
  const pill = document.querySelector('#article-meta .views-pill'), n = _fb.views?.[article.id];
  if (!pill || window._currentArticle !== article) return;
  pill.hidden = !n;
  pill.textContent = n ? _viewsText(toArabicDigits(formatCount(n))) : '';
}

// ─── SEO / OPEN GRAPH META ────────────────────────────────────────
const _SHARE_IMG = location.origin + '/assets/img/share.png';

export function _updateArticleMetaTags(article) {
  if (!article) return;
  const brand = window._brandName || 'العلوم والتقنية';
  const title = article.title ? `${article.title} — ${brand}` : brand;
  const desc  = (article.description || stripTags(article.excerpt || '') || article.title || '').substring(0, 200);
  const photo = article.isFooterPage ? '' : photoOf(article);
  const img   = photo.startsWith('/') ? location.origin + photo : /^https?:/.test(photo) ? photo : _SHARE_IMG;
  const url   = location.origin + (article.path || articleUrl(article.id));
  document.title = title;
  const set = (id, attr, val) => {
    const el = document.getElementById(id);
    if (el && val != null) el.setAttribute(attr, val);
  };
  set('meta-description', 'content', desc);
  set('og-type',          'content', 'article');
  set('og-title',         'content', title);
  set('og-description',   'content', desc);
  set('og-image',         'content', img);
  set('tw-title',         'content', title);
  set('tw-description',   'content', desc);
  set('tw-image',         'content', img);
  set('og-url',           'content', url);
  set('canonical',        'href',    url);
}

// What is under an open article: the home page, a section, a search…
const _base = { path: '/', title: '', desc: '' };

/** Name the page behind the articles, and put its address in the address bar. */
export function setBasePage(path, title = '', desc = '', { fromHistory = false, replace = false } = {}) {
  Object.assign(_base, { path, title, desc });
  if (!fromHistory && location.pathname + location.search + location.hash !== path) history[replace ? 'replaceState' : 'pushState'](null, '', path);
  if (!fromHistory) trackPage();
  _resetArticleMetaTags();
}

export function _resetArticleMetaTags() {
  const brand = window._brandName || 'العلوم والتقنية';
  const seo   = _fb.site?.seo || {}; // the home page in Google, written in the panel
  const title = _base.title ? `${_base.title} — ${brand}` : _base.path === '/' && seo.title || brand;
  const desc  = _base.desc || seo.desc || HOME_SEO.desc;
  document.title = title;
  const set = (id, attr, val) => { const el = document.getElementById(id); if (el) el.setAttribute(attr, val); };
  set('meta-description', 'content', desc);
  set('og-type',          'content', 'website');
  set('og-title',         'content', title);
  set('og-description',   'content', desc);
  set('og-image',         'content', _SHARE_IMG);
  set('tw-title',         'content', title);
  set('tw-description',   'content', desc);
  set('tw-image',         'content', _SHARE_IMG);
  set('og-url',           'content', location.origin + _base.path);
  set('canonical',        'href',    location.origin + _base.path);
}

// ─── INTERACTION TOGGLES ──────────────────────────────────────────
let _buttonOrder = null; // as in site.html
export function _applyInteractionToggles() {
  const bar = document.getElementById('article-interactions');
  if (!bar) return;
  const settings = (_fb && _fb.site && _fb.site.interactions)        || {};
  const labels   = (_fb && _fb.site && _fb.site.interaction_labels)  || {};
  bar.querySelectorAll('[data-int]').forEach(btn => {
    const key     = btn.getAttribute('data-int');
    const enabled = settings[key] !== false; // default ON
    btn.style.display = enabled ? '' : 'none';
    const custom = String(labels[key] || '').trim();
    btn.dataset.name ??= key === 'like' ? 'إعجاب' : btn.textContent; // the button's own name
    if (key === 'like') btn.firstChild.data = `${custom || btn.dataset.name} `; // the count comes after it
    else if (key !== 'bookmark') btn.textContent = custom || btn.dataset.name;
  });
  // The order chosen in the panel; a button it does not name keeps its place at the end
  const order = _fb.site?.interaction_order || [], buttons = [...bar.querySelectorAll('[data-int]')];
  const place = key => { const at = order.indexOf(key); return at < 0 ? order.length : at; };
  _buttonOrder ??= buttons;
  const wanted = [..._buttonOrder].sort((a, b) => place(a.dataset.int) - place(b.dataset.int));
  if (wanted.some((b, i) => b !== buttons[i])) bar.append(...wanted);
  if (window._currentArticle) _updateBookmarkBtn(window._currentArticle);
}

// ─── ARTICLE BODY ─────────────────────────────────────────────────
/** The list under a heading «المصادر» becomes a block of its own, with the site of each source. */
function _showSources(body) {
  const title = [...body.querySelectorAll('h2, h3')].findLast(h => /^(المصادر|المصدر)\s*:?$/.test(h.textContent.trim()));
  const list  = title?.nextElementSibling;
  if (!list?.matches('ul, ol')) return;
  const box = document.createElement('section');
  box.className = 'article-sources';
  box.setAttribute('aria-labelledby', 'sources-title');
  title.id = 'sources-title';
  title.before(box);
  box.append(title, list);
  list.querySelectorAll('a[href^="http"]').forEach(a => {
    const site = document.createElement('span');
    site.dir = 'ltr';
    site.textContent = new URL(a.href).hostname.replace(/^www\./, '');
    a.target = '_blank'; a.rel = 'noopener';
    a.append(site);
  });
}

function _showBody(article) {
  const body = document.getElementById('article-body');
  body.classList.remove('is-loading');
  body.innerHTML = cleanHtml(article.content || ''); // empty: the summary above already says all there is
  _fitBodyPhotos(body);
  _showSources(body);
}

/** Photos in the text: a copy the size of the screen, loaded when the reader reaches it. */
function _fitBodyPhotos(body) {
  body.querySelectorAll('img').forEach(img => {
    img.loading = 'lazy';
    img.decoding = 'async';
    const { src, srcset, original } = photoSizes(img.getAttribute('src') || '');
    if (!srcset) return;
    img.dataset.original = original; // the full photo, if a copy cannot be made (site-ui.js)
    img.sizes = '(max-width: 900px) 100vw, 824px';
    img.srcset = srcset;
    img.src = src;
  });
}

/** The text and the comments come when the story is opened. */
async function _loadBody(article, fromServer = false) {
  const body = document.getElementById('article-body');
  // fromServer: the page came with this story's text (api/article.js); it stays until the full text comes.
  if (article.content === undefined) { if (!fromServer) { body.innerHTML = '<p></p><p></p><p></p>'; body.classList.add('is-loading'); } }
  else _showBody(article);
  try {
    const full = await loadStory(article.id);
    if (window._currentArticle !== article) return;
    if (article.content !== full.content) { article.content = full.content; _showBody(article); }
    showComments(full.comments);
  } catch (_) {
    if (window._currentArticle !== article || article.content !== undefined || fromServer) return;
    body.classList.remove('is-loading');
    body.innerHTML = '<p>تعذّر تحميل نص الخبر. تحقق من اتصالك ثم <a href="">أعد تحميل الصفحة</a>.</p>';
  }
}

const _commentsOpen = article => !article.isFooterPage && _fb.site?.comments_enabled !== false && article.commentsEnabled !== false;

/** The parts of a story page hidden in the panel; main.css does the rest. */
function _applyParts() {
  document.getElementById('article-page').dataset.hide = hiddenParts(generalSettings(_fb.site, _fb.home));
}

/** Settings changed while a story is open. */
export function refreshOpenArticle() {
  const article = window._currentArticle;
  if (!article || document.getElementById('article-page').style.display !== 'block') return;
  _applyInteractionToggles();
  _applyParts();
  document.getElementById('article-comments-section').hidden = !_commentsOpen(article);
  if (!article.isFooterPage) renderSuggestedNews(article);
}

// ─── OPEN ARTICLE ─────────────────────────────────────────────────
export function openArticle(article, { fromHistory = false } = {}) {
  if (!article) return;
  const page = document.getElementById('article-page');
  const fromServer = page.dataset.ssr === String(article.id);
  delete page.dataset.ssr;
  _applyParts();
  showHead();
  // Close all-news page if open
  const anp = document.getElementById('all-news-page');
  if (anp && anp.style.display !== 'none') {
    anp.style.display = 'none';
    document.body.style.overflow = '';
  }

  const catEl = document.getElementById('article-cat');
  catEl.innerHTML = article.isFooterPage || !article.cat ? ''
    : `<a href="${escHtml(sectionUrl(article.cat))}" data-cat="${escHtml(article.cat)}">${escHtml(article.cat)}</a>`;
  document.getElementById('article-title').textContent        = article.title || '';
  document.getElementById('article-topbar-title').textContent = article.title || '';

  // Summary/excerpt — rendered as HTML (admin supports rich formatting)
  const summEl = document.getElementById('article-summary');
  if (summEl) {
    const raw     = article.excerpt || '';
    const plain   = stripTags(raw).trim();
    // A reader's article gets its first lines as a summary («…»); they would only repeat above the text.
    const hasText = plain && !(article.fromReader && plain.endsWith('…'));
    if (hasText) {
      summEl.innerHTML   = cleanHtml(raw);
      summEl.style.display = '';
    } else {
      summEl.innerHTML   = '';
      summEl.style.display = 'none';
    }
  }

  const showAuthor = article.showAuthor !== false && article.author;
  const day        = article.showDate !== false && !article.isFooterPage ? storyDay(article) : null;
  const iso        = d => `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  const changed    = day && Date.parse(article.updatedAt || '');
  const updated    = changed && storyDay({ id: changed });

  document.getElementById('article-meta').innerHTML = article.isFooterPage ? '' :
    `${showAuthor ? `<a class="by" href="${escHtml(authorUrl(article.author))}" data-author="${escHtml(article.author)}">${escHtml(article.author)}</a>` : ''}
     ${day ? `<time datetime="${iso(day)}">${escHtml(fullDate(day))}</time>` : ''}
     ${updated ? `<span class="is-updated">آخر تحديث: <time datetime="${iso(updated)}">${escHtml(fullDate(updated))}</time></span>` : ''}
     ${article.minutes ? `<span class="is-minutes">${escHtml(readTime(article.minutes))}</span>` : ''}
     ${article.showViews !== false ? '<span class="views-pill" hidden></span>' : ''}`;

  document.getElementById('article-page').classList.toggle('is-info', !!article.isFooterPage); // its own look in the panel

  // Photo, or the section's picture
  const img = document.getElementById('article-hero-img');
  img.hidden = !!article.isFooterPage;
  img.innerHTML = article.isFooterPage ? ''
    : photoImg(article, 'article') + (article.thumbnail && article.photoCaption ? `<p class="photo-note">${escHtml(article.photoCaption)}</p>` : '');
  if (article.thumbnail) img.querySelector('img')?.setAttribute('alt', article.photoCaption || article.title || '');

  const tags = document.getElementById('article-tags');
  const keywords = (Array.isArray(article.tags) ? article.tags : []).map(t =>
    `<li><a href="${escHtml(searchUrl(t))}" data-tag="${escHtml(t)}">${escHtml(t)}</a></li>`).join('');
  tags.innerHTML = keywords && `<h2>كلمات مفتاحية</h2><ul>${keywords}</ul>`;

  resetComments();
  document.getElementById('article-comments-section').hidden = !_commentsOpen(article);

  window._scrollPos     = window.scrollY;
  window._currentArticle = article;
  if (article.isFooterPage) _showBody(article); else _loadBody(article, fromServer);

  // Its own address, for sharing and for the back button
  const _url = article.path || articleUrl(article.id);
  if (!fromHistory) history[location.pathname === _url ? 'replaceState' : 'pushState']({ art: true, id: article.id }, '', _url);
  trackPage();

  _updateArticleMetaTags(article);
  if (!article.isFooterPage) { _showViews(article); _incrementArticleViews(article); }

  page.style.display = 'block';
  if (!fromServer) page.scrollTop = 0; // someone already reading the page keeps their place
  document.body.style.overflow = 'hidden';
  page.focus({ preventScroll: true });

  // Reading progress bar
  const prog = document.getElementById('reading-progress');
  if (prog) prog.style.display = 'block';
  page.addEventListener('scroll', _updateProgress, { passive: true });

  // Article inline ad
  _applyAdBanner('article', _fb.site?.ad_article);

  _updateBookmarkBtn(article);

  // The cumulative like count from Firebase for this article
  if (!article.isFooterPage) loadLikeCountForArticle(article).catch(() => {});

  // Footer pages: hide interactions + related news
  const interactBar   = document.getElementById('article-interactions');
  const suggestedWrap = document.getElementById('article-suggested');
  if (article.isFooterPage) {
    if (interactBar)   interactBar.style.display   = 'none';
    if (suggestedWrap) suggestedWrap.style.display = 'none';
  } else {
    if (interactBar) interactBar.style.display = '';
    _applyInteractionToggles();
    _refreshLikeUI();
    renderSuggestedNews(article);
  }
}

// ─── CLOSE ARTICLE ────────────────────────────────────────────────
export function closeArticle({ fromHistory = false } = {}) {
  const page = document.getElementById('article-page');
  if (!page || page.style.display !== 'block') return;
  page.style.display = 'none';
  window._currentArticle = null;
  document.body.style.overflow = '';
  const prog = document.getElementById('reading-progress');
  if (prog) { prog.style.display = 'none'; prog.style.transform = 'scaleX(0)'; }
  page.removeEventListener('scroll', _updateProgress);
  if (!fromHistory) history.replaceState(null, '', _base.path);
  showHead();
  _resetArticleMetaTags();
  window.scrollTo({ top: window._scrollPos || 0 });
  // An article opened from the all-news page closes back to it.
  if (!fromHistory && _base.path === '/latest') window.openAllNewsPage?.();
}

// ─── OPEN BY ID (from any card onclick) ──────────────────────────
export function openById(id) {
  const n = window._store[id];
  if (n) { openArticle(n); return; }
  const all   = getNewsData();
  const found = all.find(x => String(x.id) === String(id));
  if (found) openArticle(found);
}

// ─── SHARE ───────────────────────────────────────────────────────
export function shareArticle(platform) {
  const art   = window._currentArticle || {};
  const title = encodeURIComponent(art.title || document.title);
  const url   = encodeURIComponent(location.href);
  const urls  = {
    twitter:  `https://twitter.com/intent/tweet?text=${title}&url=${url}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${url}`,
    whatsapp: `https://wa.me/?text=${title}%20${url}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
  };
  if (platform === 'copy') {
    navigator.clipboard?.writeText(location.href).then(() => {
      const btn = document.getElementById('copy-link-btn');
      if (btn) { btn.textContent = 'تم النسخ'; setTimeout(() => btn.textContent = 'نسخ الرابط', 2000); }
    });
    return;
  }
  if (platform === 'native') {
    if (navigator.share) {
      navigator.share({ title: art.title || document.title, url: location.href }).catch(() => {});
    } else {
      shareArticle('copy');
    }
    return;
  }
  if (urls[platform]) window.open(urls[platform], '_blank', 'noopener');
}

// ─── LIKES (Firebase-backed cumulative count) ────────────────────
// Storage: Firestore likes/{articleId} → { count: number } (shared globally)
// Per-device "liked by me" state → localStorage only (privacy-respecting)

const _LIKES_COL = 'likes';
const _likesCache = {}; // in-memory { articleId: count }

async function _loadLikeCount(id) {
  const key = String(id);
  try {
    const { db, doc, getDoc } = await fire();
    const snap = await getDoc(doc(db, _LIKES_COL, key));
    const n = snap.exists() ? (Number(snap.data().count) || 0) : 0;
    _likesCache[key] = n;
    return n;
  } catch (_) { return _likesCache[key] || 0; }
}

function _refreshLikeUI(count) {
  const art   = window._currentArticle;
  if (!art) return;
  const key   = String(art.id);
  const mine  = getLikedByMe();
  const n     = count !== undefined ? count : (_likesCache[key] || 0);
  const liked = !!mine[key];
  const lc    = document.getElementById('like-count');
  const btn   = document.getElementById('like-btn');
  if (lc)    lc.textContent    = toArabicDigits(n > 0 ? formatCount(n) : '٠');
  if (btn) { btn.classList.toggle('liked', liked); btn.setAttribute('aria-pressed', String(liked)); }
}

export async function loadLikeCountForArticle(article) {
  if (!article || !article.id) return;
  const n = await _loadLikeCount(article.id);
  _refreshLikeUI(n);
}

export async function toggleArticleLike() {
  const art = window._currentArticle;
  if (!art || !art.id) return;
  const key   = String(art.id);
  const mine  = getLikedByMe();
  const liked = !!mine[key];

  // Optimistic update
  const cur   = _likesCache[key] || 0;
  const next  = liked ? Math.max(0, cur - 1) : cur + 1;
  _likesCache[key] = next;
  if (liked) { delete mine[key]; } else { mine[key] = true; }
  saveLikedByMe(mine);
  _refreshLikeUI(next);

  // Persist to Firebase
  try {
    const { db, doc, setDoc, increment } = await fire();
    await setDoc(doc(db, _LIKES_COL, key), { count: increment(liked ? -1 : 1) }, { merge: true });
    // Sync actual count back
    const actual = await _loadLikeCount(key);
    _refreshLikeUI(actual);
  } catch (_) { /* optimistic count remains */ }
}

// ─── BOOKMARKS ────────────────────────────────────────────────────
const _saveName = () => String(_fb.site?.interaction_labels?.bookmark || '').trim() || 'حفظ';
export function _updateBookmarkBtn(article) {
  const btn = document.getElementById('bookmark-btn');
  if (!btn) return;
  const saved = getBookmarks();
  btn.textContent = saved.find(x => String(x.id) === String(article.id)) ? 'محفوظ' : _saveName();
}

export function toggleBookmark() {
  const art = window._currentArticle;
  if (!art) return;
  let saved   = getBookmarks();
  const exists = saved.find(x => String(x.id) === String(art.id));
  const btn    = document.getElementById('bookmark-btn');
  if (exists) {
    saved = saved.filter(x => String(x.id) !== String(art.id));
    if (btn) btn.textContent = _saveName();
    showToast('أُزيل الخبر من المفضلة');
  } else {
    saved.unshift({ id: art.id, title: art.title, cat: art.cat, date: art.date, thumbnail: art.thumbnail || '' });
    if (saved.length > 50) saved = saved.slice(0, 50);
    if (btn) btn.textContent = 'محفوظ';
    showToast('أُضيف الخبر إلى المفضلة');
  }
  saveBookmarks(saved);
  window.updateSavedLink?.();
}

// ─── TEXT SIZE (kept on this device) ─────────────────────────────
const _SIZES = [0.9, 1, 1.15, 1.3, 1.5];
let _size = Number(lsGet('atq_text_size') ?? 1);
if (!(_size in _SIZES)) _size = 1;
const _applySize = () => document.getElementById('article-page')?.style.setProperty('--text-scale', _SIZES[_size]);
export function changeTextSize(step) {
  _size = Math.max(0, Math.min(_SIZES.length - 1, _size + step));
  lsSet('atq_text_size', String(_size));
  _applySize();
}
_applySize();
/** The size chosen in the panel, for readers who have not chosen their own. */
export function startTextSize(size) {
  if (lsGet('atq_text_size') !== null || size === _size) return;
  _size = size;
  _applySize();
}

// ─── RELATED NEWS ─────────────────────────────────────────────────
export function renderSuggestedNews(article) {
  const wrap   = document.getElementById('article-suggested');
  const scroll = document.getElementById('suggested-scroll');
  if (!wrap || !scroll) return;
  const set = pageSettings().related;
  if (!set.active) { wrap.style.display = 'none'; return; }
  document.getElementById('related-title').textContent = set.name;
  wrap.classList.toggle('no-photos', !set.photos);
  const pub      = getNewsData().filter(n => n.status === 'منشور' && String(n.id) !== String(article.id))
    .sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
  const sameCat  = pub.filter(n => n.cat === article.cat);
  const others   = pub.filter(n => n.cat !== article.cat);
  const reads    = n => Number(_fb.views?.[n.id]) || 0;
  const pool     = (set.source === 'only' ? sameCat : set.source === 'newest' ? pub
    : set.source === 'views' ? [...pub].sort((a, b) => reads(b) - reads(a)) : [...sameCat, ...others]).slice(0, set.count);
  if (!pool.length) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  scroll.innerHTML = pool.map(relatedRow).join('');
}
