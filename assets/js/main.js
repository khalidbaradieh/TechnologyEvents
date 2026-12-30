// ================================================================
// assets/js/main.js — Start of every page of the site: loads the
// content, puts the settings of the panel in place, and connects the
// buttons. See README.md for what each module does.
// ================================================================

import { toArabicDigits, lsGet, lsSet }     from '/modules/helpers.js';
import { _fb }                              from '/assets/js/site-state.js';
import { loadAll, loadStory, forgetStories, watchChanges } from '/assets/js/site-data.js';
import { articleIdFromUrl }                 from '/assets/js/site-cards.js';
import '/assets/js/site-head.js';
import { renderSite, renderAllNewsPage, openAllNewsPage, closeAllNewsPage, navFilter, openSaved,
         clearCatFilter, liveSearch, showMoreNews, showMoreResults, showMoreAllNews, searchAllNews, _applyCatsStrip, syncActiveNav, openAuthor, tryRoute } from '/assets/js/site-news-render.js';
import { closeArticle, openById, shareArticle, toggleArticleLike, toggleBookmark, changeTextSize, refreshOpenArticle, _resetArticleMetaTags } from '/assets/js/site-article.js';
import '/assets/js/site-comments.js';
import { openSubmitModal, closeSubmitModal } from '/assets/js/site-submit.js';
import { checkBreaking, closeBreaking }     from '/assets/js/site-breaking.js';
import { renderTicker }                     from '/assets/js/site-ticker.js';
import { _applyAdBanner, _applyCustomBanners } from '/assets/js/site-ads.js';
import { renderCustomSections }             from '/assets/js/site-sections.js';
import { applyPopup }                       from '/assets/js/site-popup.js';
import { applyPushButton }                  from '/assets/js/site-push.js';
import { toggleTheme, syncThemeBtn, applyPages, applySiteButtons, scrollToTop, renderNav, _fitNav, _toggleSearch, goNewsletter,
         openContactModal, closeContactModal, _applySocialMedia, _applyFooterCol,
         _applyFooterTitles, _applyIdentitySettings, _applyMaintenance } from '/assets/js/site-ui.js';

const $ = id => document.getElementById(id);
const _text = (id, value) => { const el = $(id); if (el && value) el.textContent = value; };

/** "© ٢٠٢٥ …" always shows the current year. */
function _thisYear(text) {
  const y = String(new Date().getFullYear());
  return String(text).replace(/(©\s*)(20\d\d|٢٠[٠-٩]{2})(?!\s*[-–])/, (_, c, old) => c + (old[0] === '2' ? y : toArabicDigits(y)));
}

// ── The settings of the panel ─────────────────────────────────────
function _applySite(s) {
  window.siteTheme.apply(s.theme_color); // before the logo, which uses it
  applySiteButtons(s.site_buttons || {});
  applyPushButton(s.site_buttons || {});
  applyPages();
  _text('subscribe-btn', s.subscribe_text);
  _text('footer-desc', s.footer_desc);
  if (s.footer_copy) _text('footer-copy', _thisYear(s.footer_copy));
  _applySocialMedia(s.social_media);
  renderNav(); syncActiveNav();
  _applyMaintenance(s.maintenance);
  if (s.identity) _applyIdentitySettings(s.identity);
  if ($('article-page').style.display !== 'block') _resetArticleMetaTags(); // the title and description for Google
  _fitNav(); // the name, logo and buttons above change the room left for sections
  _applyFooterCol('footer-col-company', s.footer_company);
  _applyFooterCol('footer-col-more',    s.footer_more);
  _applyFooterTitles(s.footer_cols);
  _text('newsletter-title-el', s.newsletter_title);
  _text('newsletter-sub-el', s.newsletter_sub);
  for (const slot of ['top', 'bottom', 'grid', 'allnews', 'article']) _applyAdBanner(slot, s['ad_' + slot]);
  _applyCustomBanners(s.custom_banners);
  applyPopup(s.popup);
}

function _showAll() {
  if (_fb.cats?.length) _applyCatsStrip(_fb.cats);
  if (_fb.site) _applySite(_fb.site);
  renderSite();
  if (_fb.sections) renderCustomSections(_fb.sections);
  renderTicker();
  checkBreaking();
  refreshOpenArticle();
  if ($('all-news-page').style.display === 'block') renderAllNewsPage();
}

// ── Kept in the browser, so the next visit shows at once ──────────
const _bigPicture = v => /^data:/.test(v || '') && v.length > 2000;
function _keep() {
  const site = { ..._fb.site };
  if (_bigPicture(site.identity?.logoImage)) site.identity = { ...site.identity, logoImage: '', logoIcon: '' }; // the page's own logo until it arrives
  lsSet('atq_cache_site', JSON.stringify(site));
  lsSet('atq_cache_news', JSON.stringify(_fb.news));
  lsSet('atq_cache_home', JSON.stringify(_fb.home || {}));
  lsSet('atq_cache_latest', JSON.stringify(_fb.latest));
  lsSet('atq_cache_breaking', JSON.stringify(_fb.breaking));
  lsSet('atq_cache_cats', JSON.stringify(_fb.cats.map(({ name, slug, desc, inMenu, inFooter, photo }) => ({ name, slug, desc, inMenu, inFooter, photo: _bigPicture(photo) ? undefined : photo }))));
}

// ── Loading, and loading again after a change ─────────────────────
let _shown = 0, _asked = 0, _timer = null;
async function _load(rev = 0) {
  _asked = Math.max(_asked, rev);
  try {
    const data = await loadAll(rev);
    if (data.rev && data.rev < _shown) return; // an older answer that arrived late
    if (data.rev !== _shown) forgetStories(data.rev);
    _shown = data.rev;
    Object.assign(_fb, { news: data.news, site: data.site, cats: data.cats, latest: data.latest, breaking: data.breaking, sections: data.sections, home: data.home, views: { ..._fb.views, ...data.views } });
    if (data.news.length) _keep();
    _showAll();
    tryRoute();
    clearTimeout(_timer); // a scheduled story appears on open pages too
    const wait = data.next - Date.now();
    if (data.next && wait < 864e5) _timer = setTimeout(() => _load(data.next), Math.max(wait, 0) + 1500);
  } catch (e) {
    console.warn('[Data]', e);
    window._newsSettled = true;
    renderSite();
    tryRoute(true);
  }
}

document.body.classList.toggle('light', lsGet('atq_theme') !== 'dark');
syncThemeBtn();
const _arrival = articleIdFromUrl();
if (_arrival) loadStory(_arrival).catch(() => { /* asked again when it opens */ });
if (_fb.news?.length) {
  _showAll();
  if (_arrival && _fb.news.some(n => String(n.id) === _arrival)) tryRoute();
}
_load().then(() => watchChanges(rev => { if (rev > Math.max(_shown, _asked)) _load(rev); }));
setInterval(checkBreaking, 10_000);

// ── Buttons: <button data-do="name" data-arg="…"> ─────────────────
const ACTIONS = {
  changeTextSize: arg => changeTextSize(Number(arg)), clearCatFilter: () => { clearCatFilter(); window.scrollTo(0, 0); },
  closeAllNewsPage, closeArticle, closeBreaking, closeContactModal, closeSubmitModal, goNewsletter, openAllNewsPage, openContactModal, openSubmitModal,
  print: () => window.print(), scrollToTop, shareArticle, showMoreNews, showMoreResults, showMoreAllNews, toggleArticleLike, toggleBookmark, toggleTheme,
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (!el || e.button || (el.href && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey))) return;
  e.preventDefault();
  ACTIONS[el.dataset.do]?.(...('arg' in el.dataset ? [el.dataset.arg] : []));
});
document.querySelector('#search-row input').addEventListener('input', e => liveSearch(e.target.value));
$('all-news-cat-filter').addEventListener('change', searchAllNews);
$('all-news-search').addEventListener('input', searchAllNews);
document.addEventListener('keydown', e => { // «/» opens the search, as on most news sites
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  e.preventDefault();
  _toggleSearch(true);
});

// Modules that would import each other in a circle use these instead.
Object.assign(window, {
  clearCatFilter, closeAllNewsPage, closeArticle, liveSearch, navFilter, openAllNewsPage, openAuthor, openById,
  openContactModal, openSaved, _toggleSearch, _applyAdBanner,
});
