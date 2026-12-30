// ================================================================
// assets/js/site-ui.js — UI controls & site-settings application
// theme toggle, lang toggle, mobile nav, scroll-to-top,
// contact modal, newsletter, footer links, nav menu, layout,
// identity, maintenance, social media, site buttons.
// ================================================================

import { generalSettings, designSettings, designClasses, pageDesign, pageClasses } from '/modules/sections.js';
import { keepHead } from '/assets/js/site-head.js';
import { pageSlug, openInfoPage }       from '/assets/js/site-pages.js';
import { sectionUrl }                   from '/assets/js/site-cards.js';
import { _fb, pageSettings }                         from '/assets/js/site-state.js';
import { _applyAdBanner,
         _applyCustomBanners }          from '/assets/js/site-ads.js';
import { _applyInteractionToggles,
         _resetArticleMetaTags, startTextSize }      from '/assets/js/site-article.js';
import { db }                           from '/modules/firebase.js';
import { escHtml, escJs, safeUrl }      from '/modules/sanitize.js';
import { lsGet, jsonParse }             from '/modules/helpers.js';
import { getBookmarks }                 from '/modules/storage.js';
import { fire }                          from '/assets/js/site-db.js';
import { isRobot, startClock, tell, busy } from '/assets/js/site-forms.js';

const _motion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

// ─── THEME / LANGUAGE ────────────────────────────────────────────
export function toggleTheme() {
  document.body.classList.toggle('light');
  const isLight = document.body.classList.contains('light');
  syncThemeBtn();
  try { localStorage.setItem('atq_theme', isLight ? 'light' : 'dark'); } catch (_) { /* silent */ }
}

/** The button names what a press does. */
export function syncThemeBtn() {
  const btn   = document.getElementById('theme-btn');
  const label = document.body.classList.contains('light') ? 'الوضع الداكن' : 'الوضع الفاتح';
  if (btn) { btn.setAttribute('aria-label', label); btn.title = label; }
}

// ─── THE OTHER PAGES: names and parts chosen in the panel ─────────
export function applyPages() {
  const { all, saved, contact, submit } = pageSettings(), $ = id => document.getElementById(id);
  document.querySelectorAll('#home [data-do="openAllNewsPage"]').forEach(b => { b.textContent = all.name; b.hidden = !all.button; });
  $('saved-btn').textContent = saved.name;
  $('contact-btn').textContent = $('contact-title').textContent = contact.name;
  $('contact-btn').hidden = !contact.active;
  for (const field of ['mobile', 'subject']) $(`cf-${field}`).closest('.contact-field').hidden = !contact[field];
  $('submit-title').textContent = submit.name;
  $('submit-intro').textContent = submit.intro;
  const general = generalSettings(_fb.site, _fb.home), root = document.documentElement.classList;
  root.toggle('no-progress', !general.progress);
  root.toggle('no-card-date', !general.cardDate);
  root.toggle('no-card-cat', !general.cardCat);
  const design = designSettings(_fb.site, _fb.home), look = [...designClasses(design), ...pageClasses(pageDesign(_fb.site))];
  document.documentElement.style.setProperty('--hero-height', design.height + 'px');
  document.documentElement.style.setProperty('--hero-phone', design.mHeight + 'px');
  for (const c of [...root]) if (/^[dp]-/.test(c) && !look.includes(c)) root.remove(c);
  if (look.length) root.add(...look);
  keepHead(general.head === 'stay');
  startTextSize(Number(general.size));
}

// ─── SITE BUTTONS VISIBILITY ─────────────────────────────────────
export function applySiteButtons(controls) {
  const visMap = {
    'search-box':        'search-box',
    'theme-btn':         'theme-btn',
    'subscribe-btn':     'subscribe-btn',
    'site-newsletter':   'site-newsletter',
    'scroll-top':        'scroll-top',
    'site-footer':       'site-footer',
    'breaking-bar-wrap': 'breaking-bar',
  };
  Object.entries(visMap).forEach(([key, elId]) => {
    const el = document.getElementById(elId);
    if (!el) return;
    if (controls[key] === false) {
      el.style.display = 'none';
    } else if (controls[key] === true || controls[key] === undefined) {
      if (el.style.display === 'none') el.style.display = '';
    }
  });
  // The panel picks the look; a reader's own choice comes first.
  if (!lsGet('atq_theme') && controls['force-theme']) document.body.classList.toggle('light', controls['force-theme'] !== 'dark');
  syncThemeBtn();
}

// ─── IDENTITY — logo, brand name, favicon ───────────────────────
function _faviconMimeFromDataUrl(dataUrl) {
  const m = /^data:(image\/[^;]+)/.exec(dataUrl || '');
  return m ? m[1] : 'image/png';
}

/** Write the site name everywhere it appears. */
export function setBrand(name) {
  if (name) document.querySelectorAll('.nav-logo-text').forEach(el => { el.textContent = name; });
}

export function _applyIdentitySettings(identity) {
  if (!identity) return;
  document.querySelectorAll('.nav-logo-icon').forEach(el => {
    if (identity.logoImage) {
      el.innerHTML = `<img src="${escHtml(identity.logoImage)}" alt="">`;
    } else if (identity.logoIcon) {
      el.innerHTML    = '';
      el.textContent  = identity.logoIcon;
    }
  });
  setBrand(identity.brandName);
  if (identity.brandName) {
    window._brandName    = identity.brandName;
    // An open article keeps its own title.
    if (document.getElementById('article-page')?.style.display !== 'block') _resetArticleMetaTags();
  }
  const fav = document.getElementById('site-favicon');
  if (fav) {
    if (identity.logoImage === '/assets/img/logo.svg') {
      fav.setAttribute('type', 'image/svg+xml');
      fav.setAttribute('href', '/assets/img/icon.svg'); // square, without the small points
    } else if (identity.logoImage) {
      fav.setAttribute('type', _faviconMimeFromDataUrl(identity.logoImage));
      fav.setAttribute('href', identity.logoImage);
    } else {
      const letter = (identity.logoIcon || 'ت').replace(/[<>&"']/g, '');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="${window.siteTheme.petrol()}"/><text x="16" y="22" font-family="Tajawal,sans-serif" font-size="18" font-weight="900" text-anchor="middle" fill="%23FFFFFF">${escHtml(letter)}</text></svg>`;
      fav.setAttribute('type', 'image/svg+xml');
      fav.setAttribute('href', 'data:image/svg+xml,' + encodeURIComponent(svg).replace(/%2523/g, '%23'));
    }
  }
}

// ─── MAINTENANCE MODE ─────────────────────────────────────────────
export function _applyMaintenance(m) {
  const overlay      = document.getElementById('maintenance-overlay');
  const contactFloat = document.getElementById('contact-us-btn');
  if (!overlay) return;
  const active = !!(m && m.active);
  if (active) {
    const textEl = document.getElementById('maintenance-text');
    const imgEl  = document.getElementById('maintenance-image');
    if (textEl) textEl.textContent = m.text || 'الموقع تحت الصيانة... نعود قريباً';
    const english = document.getElementById('maintenance-text-en');
    if (m.textEn !== undefined) english.textContent = m.textEn;
    if (imgEl) {
      if (m.image) { imgEl.src = m.image; imgEl.style.display = 'block'; }
      else         { imgEl.src = '';      imgEl.style.display = 'none';  }
    }
    overlay.style.display = 'block';
    document.body.style.overflow = 'hidden';
    if (contactFloat) {
      contactFloat.style.display    = m.contact === false ? '' : 'flex';
      contactFloat.style.alignItems = 'center';
      contactFloat.style.gap        = '6px';
      contactFloat.style.zIndex     = '9100';
    }
  } else {
    overlay.style.display = 'none';
    document.body.style.overflow = '';
    if (contactFloat) { contactFloat.style.display = ''; contactFloat.style.zIndex = ''; }
  }
}

// ─── SECTIONS IN THE HEADER BAR AND THE FOOTER ───────────────────
// Sections, their order and their names come from the panel's categories
// page. The menu page adds other links (all news, outside links).
/** Links to other sites open in a new tab; pages of this site in the same one. */
const _newTab = url => /^https?:/i.test(url) && new URL(url).origin !== location.origin ? ' target="_blank" rel="noopener"' : '';

export function renderNav() {
  const cats  = (_fb.cats || jsonParse(lsGet('atq_cache_cats'), []) || []).filter(c => c?.name);
  const links = _fb.site?.nav_menu || [];
  if (!cats.length) return;
  const { contact, saved } = pageSettings();
  const cat   = c => `<li><a href="${escHtml(sectionUrl(c.name))}" data-cat="${escHtml(c.name)}">${escHtml(c.name)}</a></li>`;
  const home  = links.find(l => l.type === 'home')?.label?.trim() || 'الرئيسية';
  const other = links.filter(l => l.active !== false).map(l => {
    const label = escHtml(l.label || '');
    if (l.type === 'allnews') return `<li><a href="/latest" data-allnews>${label}</a></li>`;
    const url = l.type === 'url' && safeUrl(l.cat);
    return url && label ? `<li><a href="${escHtml(url)}"${_newTab(url)}>${label}</a></li>` : '';
  }).join('');
  const bar = document.getElementById('nav-links');
  if (bar) bar.innerHTML = `<li><a href="/" data-cat="الكل">${escHtml(home)}</a></li>` +
    cats.filter(c => c.inMenu !== false).map(cat).join('') + other +
    (contact.active ? `<li class="phone-only first"><a href="/contact" data-act="contact">${escHtml(contact.name)}</a></li>` : '') +
    `<li class="phone-only${contact.active ? '' : ' first'}" id="saved-item" hidden><a href="/saved" data-saved>${escHtml(saved.name)}</a></li>` +
    '<li class="phone-only"><a href="/#site-newsletter" data-act="newsletter">النشرة البريدية</a></li>';
  const foot = document.getElementById('footer-col-sections');
  if (foot) foot.innerHTML = cats.filter(c => c.inFooter !== false).map(cat).join('');
  document.getElementById('nav-menu')?.replaceChildren(); // the bar has the full list again
  updateSavedLink();
}

/** «المفضلة» is in the header only while the reader has saved something. */
export function updateSavedLink() {
  const none = !getBookmarks().length;
  ['saved-btn', 'saved-item'].forEach(id => { const el = document.getElementById(id); if (el) el.hidden = none; });
  _fitNav(); // the button changes the room left for sections
}
window.updateSavedLink = updateSavedLink;
window.addEventListener('storage', e => { if (e.key === 'atq_bookmarks') updateSavedLink(); });

/** Keep the sections that fit on one line; the rest go into the menu. */
export function _fitNav() {
  const bar = document.getElementById('nav-links'), menu = document.getElementById('nav-menu');
  const more = document.getElementById('nav-more');
  if (!bar || !menu || !more) return;
  bar.append(...menu.children);
  // Not innerWidth: phones report the width of the whole overflowing page there while it loads.
  const compact = matchMedia('(max-width: 900px)').matches;
  document.body.classList.toggle('nav-compact', compact);
  more.hidden = true;
  if (compact) menu.append(...bar.children);
  else if (bar.scrollWidth > bar.clientWidth) {
    more.hidden = false;
    while (bar.children.length > 1 && bar.scrollWidth > bar.clientWidth) menu.prepend(bar.lastElementChild);
  }
  more.hidden = !menu.children.length;
  more.setAttribute('aria-label', compact ? 'القائمة' : 'المزيد من الأقسام');
  if (more.hidden) _toggleMenu(false);
  more.classList.toggle('active', !!menu.querySelector('.active'));
}

function _toggleMenu(open) {
  document.getElementById('nav-menu').hidden = !open;
  document.getElementById('nav-more').setAttribute('aria-expanded', String(open));
}

export function _toggleSearch(open) {
  const row = document.getElementById('search-row'), btn = document.getElementById('search-box');
  if (!row || !btn) return;
  row.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (open) row.querySelector('input').focus();
}

document.getElementById('nav-more')?.addEventListener('click', () => _toggleMenu(document.getElementById('nav-menu').hidden));
document.getElementById('search-box')?.addEventListener('click', () => {
  const opening = document.getElementById('search-row').hidden;
  _toggleMenu(false);
  if (opening) _toggleSearch(true); else window.clearCatFilter?.();
});
document.addEventListener('click', e => { if (!e.target.closest('#nav-more')) _toggleMenu(false); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || document.getElementById('nav-menu').hidden) return;
  _toggleMenu(false);
  document.getElementById('nav-more').focus();
});
window.addEventListener('resize', _fitNav);
document.fonts?.ready.then(_fitNav);
updateSavedLink();

document.addEventListener('click', e => {
  const link = e.target.closest('a[data-cat], a[data-allnews], a[data-saved], a[data-act], a[data-page], a[data-author], a[data-tag]');
  if (!link || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  if ('saved' in link.dataset) window.openSaved?.();
  else if (link.dataset.act === 'contact') openContactModal();
  else if (link.dataset.act === 'newsletter') goNewsletter();
  else if (link.dataset.page) openInfoPage(link.dataset.page);
  else if (link.dataset.author) window.openAuthor?.(link.dataset.author);
  else if (link.dataset.tag) window.liveSearch?.(link.dataset.tag);
  else if ('allnews' in link.dataset) window.openAllNewsPage?.();
  else window.navFilter?.(link.dataset.cat);
});

// ─── SOCIAL MEDIA ─────────────────────────────────────────────────
const _SOCIAL_ICONS = [
  [/تويتر|twitter|𝕏|x\.com/i,   '<path d="M5 4l14 16M19 4 5 20"/>'],
  [/لينكد|linkedin/i,           '<path d="M6 10v8M6 6v.01M10.5 18v-8M10.5 13.5c0-2 1.2-3.5 3.3-3.5s3.7 1.4 3.7 4v4"/>'],
  [/يوتيوب|youtube/i,           '<rect x="3" y="6" width="18" height="12" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5Z" fill="currentColor"/>'],
  [/إنست|انست|instagram/i,      '<rect x="4" y="4" width="16" height="16" rx="4.5"/><circle cx="12" cy="12" r="3.6"/><path d="M16.6 7.4v.01"/>'],
  [/فيس|facebook/i,             '<path d="M14 21v-8h3l.5-3.5H14V7.6c0-1.2.5-2 2-2h1.6V3.2C17 3.1 16.2 3 15.3 3 12.7 3 11 4.5 11 7.2v2.3H8V13h3v8"/>'],
  [/تيك|tiktok/i,               '<path d="M13 4v11.5a3.5 3.5 0 1 1-3.5-3.5M13 4c.3 2.8 2.2 4.7 5 5"/>'],
];

/** Only accounts that have a link are shown. */
export function _applySocialMedia(socials) {
  const box = document.getElementById('footer-socials-dynamic');
  if (!box) return;
  box.innerHTML = (socials || []).filter(s => /^https?:/i.test(s.url || '')).map(s => {
    const icon = _SOCIAL_ICONS.find(([re]) => re.test(`${s.name} ${s.url}`));
    const inner = icon
      ? `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon[1]}</svg>`
      : escHtml(s.icon || s.name);
    return `<a class="social-btn" href="${escHtml(s.url)}" target="_blank" rel="noopener" title="${escHtml(s.name || '')}" aria-label="${escHtml(s.name || s.url)}">${inner}</a>`;
  }).join('');
  box.hidden = !box.innerHTML;
}

// ─── FOOTER COLUMN RENDERER ──────────────────────────────────────
// Those written in site.html stay until the panel has saved their column
const _ownLegal = [...document.querySelectorAll('#footer-legal li')].map(li => li.outerHTML);
const _legalLinks = { company: _ownLegal.slice(0, 1).join(''), more: _ownLegal.slice(1).join('') };

export function _applyFooterCol(colId, items) {
  const ul = document.getElementById(colId);
  if (!ul || !items) return;
  const colTag  = colId.replace(/^footer-col-/, '') || 'col';
  const isLegal = item => /سياسة (الخصوصية|الكوكيز)|شروط|إمكانية الوصول/.test(item.label || '');
  const link = item => {
    const label = escHtml((item.label || '').trim()), slug = pageSlug(item.label), url = safeUrl(item.url);
    let a;
    if (slug === 'site-map' && url === '/sitemap.xml') a = 'href="/site-map" data-page="site-map"'; // the page for people
    else if (/^#filter:/.test(url)) { const cat = url.slice(8); a = `href="${escHtml(sectionUrl(cat))}" data-cat="${escHtml(cat)}"`; }
    else if (url && url !== '#')    a = `href="${escHtml(url)}"${_newTab(url)}`;
    else if ((item.label || '').trim() === 'النشرة البريدية') a = 'href="/#site-newsletter" data-act="newsletter"'; // the form itself
    else { const page = slug || `${colTag}-${item.id || 0}`; a = `href="/${slug ? '' : 'page/'}${escHtml(page)}" data-page="${escHtml(page)}"`; }
    return `<li><a ${a}>${label}</a></li>`;
  };
  const shown = items.filter(i => i.active !== false);
  ul.innerHTML = shown.filter(i => !isLegal(i)).map(link).join('');
  // Policies and terms from both lists share the last line of the page.
  _legalLinks[colTag] = shown.filter(isLegal).map(link).join('');
  const legal = document.getElementById('footer-legal');
  if (legal) legal.innerHTML = Object.values(_legalLinks).join('');
}

/** The names of the footer's columns, and which are shown. An empty one is never shown. */
export function _applyFooterTitles(cols) {
  const names = { sections: 'الأقسام', company: 'الموقع', more: 'المزيد' };
  for (const [col, name] of Object.entries(names)) {
    const title = document.getElementById(`footer-${col}-title`), list = document.getElementById(`footer-col-${col}`);
    if (!title || !list) continue;
    title.textContent = cols?.[col]?.name || name;
    title.parentElement.hidden = cols?.[col]?.active === false || !list.children.length;
  }
  const top = document.querySelector('.footer-top');
  top.dataset.columns = [...top.children].filter(el => !el.hidden).length;
}

// ─── SCROLL TO TOP ────────────────────────────────────────────────
const _scrollBtn = document.getElementById('scroll-top');

window.addEventListener('scroll', () => {
  const artOpen = document.getElementById('article-page')?.style.display === 'block';
  const anOpen  = document.getElementById('all-news-page')?.style.display === 'block';
  if (artOpen || anOpen) return;
  if (_scrollBtn) _scrollBtn.classList.toggle('visible', window.scrollY > 300);
});

document.getElementById('article-page')?.addEventListener('scroll', function () {
  if (_scrollBtn) _scrollBtn.classList.toggle('visible', this.scrollTop > 300);
});

document.getElementById('all-news-page')?.addEventListener('scroll', function () {
  if (_scrollBtn) _scrollBtn.classList.toggle('visible', this.scrollTop > 300);
});

export function scrollToTop() {
  const art = document.getElementById('article-page');
  const an  = document.getElementById('all-news-page');
  if (art && art.style.display === 'block') { art.scrollTo({ top: 0, behavior: _motion }); return; }
  if (an  && an.style.display  === 'block') { an.scrollTo({ top: 0, behavior: _motion });  return; }
  window.scrollTo({ top: 0, behavior: _motion });
}

// ─── NEWSLETTER SUBSCRIPTION ─────────────────────────────────────
/** Go to the sign-up form at the foot of the page, from anywhere. */
export function goNewsletter() {
  window.closeArticle?.();
  if (document.getElementById('all-news-page')?.style.display === 'block') window.closeAllNewsPage?.();
  document.getElementById('site-newsletter')?.scrollIntoView();
  _newsletter.elements.email?.focus({ preventScroll: true });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const _newsletter = document.getElementById('newsletter-form');
startClock(_newsletter);
_newsletter.addEventListener('submit', async e => {
  e.preventDefault();
  const email = _newsletter.elements.email.value.trim().toLowerCase();
  if (!EMAIL.test(email)) return tell(_newsletter, 'اكتب بريدك الإلكتروني كاملاً، مثل name@example.com', true);
  const done = busy(_newsletter, 'جارٍ الاشتراك…');
  try {
    if (!isRobot(_newsletter)) {
      const { db, addDoc, collection, serverTimestamp } = await fire();
      await addDoc(collection(db, 'subscribers'), { email, subscribedAt: serverTimestamp(), source: 'newsletter' });
    }
    _newsletter.reset();
    tell(_newsletter, 'تم اشتراكك. شكراً لك.');
  } catch (err) {
    console.warn('[Newsletter]', err);
    tell(_newsletter, 'تعذّر الاشتراك. تحقق من اتصالك ثم حاول مرة أخرى.', true);
  }
  done();
});

// ─── CONTACT ──────────────────────────────────────────────────────
const _contact = document.getElementById('contact-modal'), _contactForm = document.getElementById('contact-form');
export function openContactModal() {
  if (_contact.open) return;
  tell(_contactForm, '');
  startClock(_contactForm);
  _contact.showModal();
  _contactForm.elements.name.focus();
}
export const closeContactModal = () => _contact.close();
document.addEventListener('click', e => { if (e.target.matches?.('dialog.contact-modal')) e.target.close(); }); // outside the box

_contactForm.addEventListener('submit', async e => {
  e.preventDefault();
  const [name, email, mobile, subject, message] = ['name', 'email', 'mobile', 'subject', 'message'].map(k => _contactForm.elements[k].value.trim());
  const bad = !name ? 'اكتب اسمك' : !EMAIL.test(email) ? 'اكتب بريدك الإلكتروني كاملاً، مثل name@example.com' : !message ? 'اكتب رسالتك' : '';
  if (bad) return tell(_contactForm, bad, true);
  const done = busy(_contactForm, 'جارٍ الإرسال…');
  try {
    if (!isRobot(_contactForm)) {
      const { db, addDoc, collection, serverTimestamp } = await fire();
      await addDoc(collection(db, 'contact_messages'), {
        name, email, mobile, subject, message, read: false, createdAt: serverTimestamp(), userAgent: navigator.userAgent || '',
      });
    }
    _contactForm.reset();
    tell(_contactForm, 'وصلت رسالتك. سنرد عليك بالبريد.');
  } catch (err) {
    console.warn('[Contact]', err);
    tell(_contactForm, 'لم تُرسل الرسالة. تحقق من اتصالك ثم حاول مرة أخرى.', true);
  }
  done();
});

// ─── KEYBOARD SHORTCUTS ──────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
    if (typeof window.closeArticle === 'function') window.closeArticle();
    const anp = document.getElementById('all-news-page');
    if (anp && anp.style.display !== 'none') {
      if (typeof window.closeAllNewsPage === 'function') window.closeAllNewsPage();
    }
  }
});

// ─── OPENING STORIES ─────────────────────────────────────────────
// Stories are real links; a plain click opens them in place.
document.addEventListener('click', e => {
  const link = e.target.closest('[data-open]');
  if (!link || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  window.openById?.(link.dataset.open);
});

// A photo that fails to load is replaced by the section's picture; if that fails too, the story is set in type.
document.addEventListener('error', e => {
  if (e.target.tagName !== 'IMG') return;
  const { original } = e.target.dataset;
  if (original) { e.target.removeAttribute('srcset'); delete e.target.dataset.original; e.target.src = original; return; }
  if (e.target.dataset.fallback) { e.target.src = e.target.dataset.fallback; delete e.target.dataset.fallback; return; }
  const story = e.target.closest('.story, .lead');
  if (story) { e.target.remove(); story.classList.add('no-photo'); }
  else if (e.target.closest('#article-hero-img')) e.target.parentElement.hidden = true;
}, true);
