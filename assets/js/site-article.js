// ================================================================
// assets/js/site-article.js — Article overlay open/close/interact
// Handles: openArticle, closeArticle, share, likes, views, bookmarks,
//          SEO meta tags, reading progress, comments, related news.
// ================================================================

import { _fb, _reg, getNewsData }  from '/assets/js/site-state.js';
import { storyRow, articleUrl }    from '/assets/js/site-cards.js';
import { showHead }                 from '/assets/js/site-head.js';
import { _applyAdBanner }           from '/assets/js/site-ads.js';
import { calcReadTime, showToast, stripTags, lsGet, lsSet,
         toArabicDigits, parseCount,
         formatCount }              from '/modules/helpers.js';
import { getBookmarks, saveBookmarks,
         getLikedByMe,  saveLikedByMe } from '/modules/storage.js';
import { db }                       from '/modules/firebase.js';
import { escHtml, cleanHtml } from '/modules/sanitize.js';
import { doc, getDoc, setDoc, increment }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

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

  const cur  = parseCount(article.views);
  const next = cur + 1;
  article.views    = toArabicDigits(formatCount(next));
  article._viewsRaw = next;

  // Update visible views pill in the article page
  const viewsPill = document.querySelector('#article-meta .views-pill');
  if (viewsPill) viewsPill.textContent = _viewsText(article.views);

  // Persist locally so trending section reflects real readership
  try {
    const counts = JSON.parse(localStorage.getItem('atq_view_counts') || '{}');
    counts[String(article.id)] = next;
    localStorage.setItem('atq_view_counts', JSON.stringify(counts));
  } catch (_) { /* silent */ }
}

// ─── SEO / OPEN GRAPH META ────────────────────────────────────────
const _SHARE_IMG = location.origin + '/assets/img/share.png';

export function _updateArticleMetaTags(article) {
  if (!article) return;
  const brand = window._brandName || 'الأحداث التقنية';
  const title = article.title ? `${article.title} — ${brand}` : brand;
  const desc  = (stripTags(article.excerpt || '') || article.title || '').substring(0, 200);
  const img   = /^https?:/.test(article.thumbnail || '') ? article.thumbnail : _SHARE_IMG;
  const url   = article.isFooterPage ? location.origin + '/' : location.origin + articleUrl(article.id);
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

export function _resetArticleMetaTags() {
  const brand       = window._brandName || 'الأحداث التقنية';
  const defaultDesc = 'منصة إخبارية عربية متخصصة في أحدث أخبار التكنولوجيا والذكاء الاصطناعي والابتكار الرقمي';
  document.title = brand;
  const set = (id, attr, val) => { const el = document.getElementById(id); if (el) el.setAttribute(attr, val); };
  set('meta-description', 'content', defaultDesc);
  set('og-type',          'content', 'website');
  set('og-title',         'content', brand);
  set('og-description',   'content', defaultDesc);
  set('og-image',         'content', _SHARE_IMG);
  set('tw-title',         'content', brand);
  set('tw-description',   'content', defaultDesc);
  set('tw-image',         'content', _SHARE_IMG);
  set('og-url',           'content', location.origin + '/');
  set('canonical',        'href',    location.origin + '/');
}

// ─── INTERACTION TOGGLES ──────────────────────────────────────────
export function _applyInteractionToggles() {
  const bar = document.getElementById('article-interactions');
  if (!bar) return;
  const settings = (_fb && _fb.site && _fb.site.interactions)        || {};
  const labels   = (_fb && _fb.site && _fb.site.interaction_labels)  || {};
  bar.querySelectorAll('[data-int]').forEach(btn => {
    const key     = btn.getAttribute('data-int');
    const enabled = settings[key] !== false; // default ON
    btn.style.display = enabled ? '' : 'none';
    const custom = labels[key];
    if (custom && typeof custom === 'string' && key !== 'like') {
      btn.textContent = custom;
    } else if (custom && key === 'like') {
      const countHtml = document.getElementById('like-count')?.outerHTML || '<span id="like-count">٠</span>';
      btn.innerHTML = escHtml(custom) + ' ' + countHtml;
    }
  });
  window._relatedEnabled = settings.related !== false;
  window._relatedCount   = Number((_fb && _fb.site && _fb.site.related_count)) || 8;
}

// ─── ARTICLE BODY BUILDER ─────────────────────────────────────────
export function buildArticleBody(a) {
  if (a.content && a.content.trim() && a.content.trim() !== '<br>') return cleanHtml(a.content);
  return ''; // the summary above already says all there is; never pad a story with invented text
}

// ─── OPEN ARTICLE ─────────────────────────────────────────────────
export function openArticle(article, { fromHistory = false } = {}) {
  if (!article) return;
  showHead();
  // Close all-news page if open
  const anp = document.getElementById('all-news-page');
  if (anp && anp.style.display !== 'none') {
    anp.style.display = 'none';
    document.body.style.overflow = '';
  }

  document.getElementById('article-cat').textContent          = article.cat || '';
  document.getElementById('article-title').textContent        = article.title || '';
  document.getElementById('article-topbar-title').textContent = article.title || '';

  // Summary/excerpt — rendered as HTML (admin supports rich formatting)
  const summEl = document.getElementById('article-summary');
  if (summEl) {
    const raw     = article.excerpt || '';
    const hasText = raw.replace(/<[^>]*>/g, '').trim().length > 0;
    if (hasText) {
      summEl.innerHTML   = cleanHtml(raw);
      summEl.style.display = '';
    } else {
      summEl.innerHTML   = '';
      summEl.style.display = 'none';
    }
  }

  const readTime  = calcReadTime((article.content || '') + (article.excerpt || ''));
  const views     = article.views || '٠';
  const showAuthor = article.showAuthor !== false;
  const showDate   = article.showDate   !== false;
  const showViews  = article.showViews  !== false;

  document.getElementById('article-meta').innerHTML =
    `${showAuthor && article.author ? `<span class="by">${escHtml(article.author)}</span>` : ''}
     ${showDate   && article.date   ? `<span>${escHtml(article.date)}</span>` : ''}
     ${article.isFooterPage ? '' : `<span>${escHtml(readTime)}</span>`}
     ${showViews && !article.isFooterPage ? `<span class="views-pill">${escHtml(_viewsText(views))}</span>` : ''}`;

  // Hero image
  const img = document.getElementById('article-hero-img');
  img.hidden = !article.thumbnail;
  img.innerHTML = article.thumbnail ? `<img src="${escHtml(article.thumbnail)}" alt="">` : '';

  document.getElementById('article-body').innerHTML = buildArticleBody(article);

  // Comments section
  const commSec = document.getElementById('article-comments-section');
  if (commSec) {
    const globalOn  = window._commentsEnabled !== false;
    const articleOn = article.commentsEnabled !== false;
    commSec.style.display = (globalOn && articleOn) ? 'block' : 'none';
    const cList = document.getElementById('comments-list');
    if (cList) cList.innerHTML = '';
  }

  window._scrollPos     = window.scrollY;
  window._currentArticle = article;

  // Its own address, for sharing and for the back button
  const _url = article.isFooterPage ? location.pathname + '#info' : articleUrl(article.id);
  if (!fromHistory) history[location.pathname === _url ? 'replaceState' : 'pushState']({ art: true, id: article.id }, '', _url);

  _updateArticleMetaTags(article);
  if (!article.isFooterPage) _incrementArticleViews(article);

  const page = document.getElementById('article-page');
  page.style.display = 'block';
  page.scrollTop     = 0;
  document.body.style.overflow = 'hidden';
  page.focus({ preventScroll: true });

  // Reading progress bar
  const prog = document.getElementById('reading-progress');
  if (prog) prog.style.display = 'block';
  page.addEventListener('scroll', _updateProgress, { passive: true });

  // Article inline ad
  _applyAdBanner('article', (_fb.site && _fb.site.ad_article) || window._adArticleData);

  _updateBookmarkBtn(article);

  // Fix 8: Load cumulative like count from Firebase for this article
  loadLikeCountForArticle(article).catch(() => {});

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
  document.body.style.overflow = '';
  const prog = document.getElementById('reading-progress');
  if (prog) { prog.style.display = 'none'; prog.style.transform = 'scaleX(0)'; }
  page.removeEventListener('scroll', _updateProgress);
  if (!fromHistory) history.replaceState(null, '', '/');
  showHead();
  _resetArticleMetaTags();
  window.scrollTo({ top: window._scrollPos || 0 });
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
    await setDoc(doc(db, _LIKES_COL, key), { count: increment(liked ? -1 : 1) }, { merge: true });
    // Sync actual count back
    const actual = await _loadLikeCount(key);
    _refreshLikeUI(actual);
  } catch (_) { /* optimistic count remains */ }
}

// ─── BOOKMARKS ────────────────────────────────────────────────────
export function _updateBookmarkBtn(article) {
  const btn = document.getElementById('bookmark-btn');
  if (!btn) return;
  const saved = getBookmarks();
  btn.textContent = saved.find(x => String(x.id) === String(article.id)) ? 'محفوظ' : 'حفظ';
}

export function toggleBookmark() {
  const art = window._currentArticle;
  if (!art) return;
  let saved   = getBookmarks();
  const exists = saved.find(x => String(x.id) === String(art.id));
  const btn    = document.getElementById('bookmark-btn');
  if (exists) {
    saved = saved.filter(x => String(x.id) !== String(art.id));
    if (btn) btn.textContent = 'حفظ';
    showToast('تم إزالة الخبر من المحفوظات');
  } else {
    saved.unshift({ id: art.id, title: art.title, cat: art.cat, date: art.date, thumbnail: art.thumbnail || '' });
    if (saved.length > 50) saved = saved.slice(0, 50);
    if (btn) btn.textContent = 'محفوظ';
    showToast('تم حفظ الخبر — اقرأه لاحقاً');
  }
  saveBookmarks(saved);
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

// ─── COMMENTS ────────────────────────────────────────────────────
export function submitComment() {
  const inp  = document.getElementById('comment-input');
  const list = document.getElementById('comments-list');
  if (!inp || !list || !inp.value.trim()) return;
  const div = document.createElement('div');
  div.className = 'comment';
  div.innerHTML = `<b>زائر</b><p>${escHtml(inp.value.trim())}</p>`;
  list.prepend(div);
  inp.value = '';
}

// ─── RELATED NEWS ─────────────────────────────────────────────────
export function renderSuggestedNews(article) {
  const wrap   = document.getElementById('article-suggested');
  const scroll = document.getElementById('suggested-scroll');
  if (!wrap || !scroll) return;
  if (window._relatedEnabled === false) { wrap.style.display = 'none'; return; }
  const pub      = getNewsData().filter(n => n.status === 'منشور' && String(n.id) !== String(article.id))
    .sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
  const sameCat  = pub.filter(n => n.cat === article.cat);
  const others   = pub.filter(n => n.cat !== article.cat);
  const count    = Math.max(1, Math.min(20, Number(window._relatedCount) || 8));
  const pool     = [...sameCat, ...others].slice(0, count);
  if (!pool.length) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  scroll.innerHTML = pool.map(storyRow).join('');
}
