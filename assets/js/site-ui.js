// ================================================================
// assets/js/site-ui.js — UI controls & site-settings application
// theme toggle, lang toggle, mobile nav, scroll-to-top,
// contact modal, newsletter, footer links, nav menu, layout,
// identity, maintenance, social media, site buttons.
// ================================================================

import { defaultPage }                  from '/assets/js/site-pages.js';
import { articleIdFromUrl }             from '/assets/js/site-cards.js';
import { _fb }                         from '/assets/js/site-state.js';
import { _applyAdBanner,
         _applyCustomBanners }          from '/assets/js/site-ads.js';
import { _applyInteractionToggles }     from '/assets/js/site-article.js';
import { db }                           from '/modules/firebase.js';
import { escHtml, escJs, safeUrl }      from '/modules/sanitize.js';
import { lsGet, jsonParse }             from '/modules/helpers.js';
import { collection, addDoc,
         serverTimestamp }              from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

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

export function toggleLang() {
  document.body.classList.toggle('english');
  const isEn = document.body.classList.contains('english');
  const btn  = document.getElementById('lang-btn');
  if (btn) { btn.textContent = isEn ? 'ع' : 'EN'; btn.classList.toggle('active', isEn); }
  try { localStorage.setItem('atq_lang', isEn ? 'en' : 'ar'); } catch (_) { /* silent */ }
}

// ─── SITE BUTTONS VISIBILITY ─────────────────────────────────────
export function applySiteButtons(controls) {
  const visMap = {
    'search-box':        'search-box',
    'lang-btn':          'lang-btn',
    'theme-btn':         'theme-btn',
    'subscribe-btn':     'subscribe-btn',
    'site-newsletter':   'site-newsletter',
    'site-hero':         'site-hero',
    'scroll-top':        'scroll-top',
    'cats-strip':        'cats-strip',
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
  if (controls['force-theme'] === 'light' && !document.body.classList.contains('light')) {
    document.body.classList.add('light');
  } else if (controls['force-theme'] === 'dark' && document.body.classList.contains('light')) {
    document.body.classList.remove('light');
  }
  syncThemeBtn();
}

// ─── LAYOUT SETTINGS — hero/ad dimensions ───────────────────────
export function _applyLayoutSettings(layout) {
  if (!layout) return;
  const root = document.documentElement;
  const px = v => (v == null || v === '' || isNaN(v)) ? null : (Number(v) + 'px');
  const h  = px(layout.heroHeight);      if (h)  root.style.setProperty('--hero-height', h);
  const sw = px(layout.heroSideWidth);   if (sw) root.style.setProperty('--hero-side-width', sw);
  const stz = px(layout.heroSideThumbSize);
  root.style.setProperty('--sidebar-thumb-size', stz || '88px');
  if (layout.sidebarCatColored != null) window._sidebarCatColored = !!layout.sidebarCatColored;
  else                                   window._sidebarCatColored = true;
  window._sidebarCatShape = layout.sidebarCatShape || 'pill';
  ['top', 'bottom', 'grid', 'article', 'allnews'].forEach(slot => {
    const key = 'ad' + slot.charAt(0).toUpperCase() + slot.slice(1) + 'Height';
    const val = px(layout[key]);
    root.style.setProperty('--ad-' + slot + '-height', val || 'auto');
  });
  const newCount = Number(layout.heroSideCount) || 4;
  if (window._heroSideCount !== newCount) {
    window._heroSideCount = newCount;
    const stack = document.querySelector('.sidebar-stack');
    if (stack) stack.style.gridTemplateRows = 'repeat(' + newCount + ', 1fr)';
    if (typeof window.renderSite === 'function') setTimeout(window.renderSite, 10);
  }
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
    if (document.getElementById('article-page')?.style.display !== 'block') document.title = identity.brandName;
  }
  const fav = document.getElementById('site-favicon');
  if (fav) {
    if (identity.logoImage) {
      fav.setAttribute('type', _faviconMimeFromDataUrl(identity.logoImage));
      fav.setAttribute('href', identity.logoImage);
    } else {
      const letter = (identity.logoIcon || 'ت').replace(/[<>&"']/g, '');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="%23063B3F"/><text x="16" y="22" font-family="Tajawal,sans-serif" font-size="18" font-weight="900" text-anchor="middle" fill="%23FFFFFF">${escHtml(letter)}</text></svg>`;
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
    if (imgEl) {
      if (m.image) { imgEl.src = m.image; imgEl.style.display = 'block'; }
      else         { imgEl.src = '';      imgEl.style.display = 'none';  }
    }
    overlay.style.display = 'block';
    document.body.style.overflow = 'hidden';
    if (contactFloat) {
      contactFloat.style.display    = 'flex';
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
export function renderNav() {
  const cats  = (_fb.cats || jsonParse(lsGet('atq_cache_cats'), []) || []).filter(c => c?.name);
  const links = _fb.site?.nav_menu || [];
  if (!cats.length) return;
  const cat   = c => `<li><a href="#" data-cat="${escHtml(c.name)}">${escHtml(c.name)}</a></li>`;
  const home  = links.find(l => l.type === 'home')?.label?.trim() || 'الرئيسية';
  const other = links.map(l => {
    const label = escHtml(l.label || '');
    if (l.type === 'allnews') return `<li><a href="#" data-allnews>${label}</a></li>`;
    const url = l.type === 'url' && safeUrl(l.cat);
    return url ? `<li><a href="${escHtml(url)}" target="_blank" rel="noopener">${label}</a></li>` : '';
  }).join('');
  const bar = document.getElementById('nav-links');
  if (bar) bar.innerHTML = `<li><a href="#" data-cat="الكل">${escHtml(home)}</a></li>` +
    cats.filter(c => c.inMenu !== false).map(cat).join('') + other +
    '<li><a href="#" data-saved>المحفوظات</a></li>' +
    '<li class="phone-only first"><a href="#" data-act="contact">تواصل معنا</a></li>' +
    '<li class="phone-only"><a href="#" data-act="newsletter">النشرة البريدية</a></li>';
  const foot = document.getElementById('footer-col-sections');
  if (foot) foot.innerHTML = cats.map(cat).join('');
  document.getElementById('nav-menu')?.replaceChildren(); // the bar has the full list again
  _fitNav();
}

/** Keep the sections that fit on one line; the rest go into the menu. */
export function _fitNav() {
  const bar = document.getElementById('nav-links'), menu = document.getElementById('nav-menu');
  const more = document.getElementById('nav-more');
  if (!bar || !menu || !more) return;
  bar.append(...menu.children);
  const compact = innerWidth <= 900;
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
_fitNav();

document.addEventListener('click', e => {
  const link = e.target.closest('a[data-cat], a[data-allnews], a[data-saved], a[data-act]');
  if (!link) return;
  e.preventDefault();
  if ('saved' in link.dataset) window.openSaved?.();
  else if (link.dataset.act === 'contact') openContactModal();
  else if (link.dataset.act === 'newsletter') goNewsletter();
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
const _footerLinks = {};
const _legalLinks  = {};
window._footerItems = window._footerItems || {};
// Expose to main.js for settings onSnapshot
window._footerLinks = _footerLinks;

export function _applyFooterCol(colId, items) {
  const ul = document.getElementById(colId);
  if (!ul || !items) return;
  const colTag = colId.replace(/^footer-col-/, '') || 'col';
  const isLegal = item => /سياسة|شروط|إمكانية الوصول/.test(item.label || '');
  const link = item => {
    const customKey = 'footer-custom-' + colTag + '-' + (item.id || 0);
    window._footerItems[customKey] = item;
    let onclick;
    if (item.url && item.url.startsWith('http')) {
      window._footerLinks[customKey] = item.url;
      onclick = `window.open('${escJs(item.url)}','_blank','noopener');return false`;
    } else if (item.url && item.url.startsWith('#filter:')) {
      onclick = `navFilter('${escJs(item.url.replace('#filter:', ''))}');return false`;
    } else if (!item.url && !item.content && (item.label || '').trim() === 'تواصل معنا') {
      onclick = 'openContactModal();return false';
    } else if (!item.url && (item.label || '').trim() === 'النشرة البريدية') {
      onclick = 'goNewsletter();return false'; // the form itself, not a page about it
    } else {
      onclick = `openFooterNewWin('${escJs(customKey)}');return false`;
    }
    return `<li><a href="#" onclick="${onclick}">${escHtml(item.label || '')}</a></li>`;
  };
  const shown = items.filter(i => i.active !== false);
  ul.innerHTML = shown.filter(i => !isLegal(i)).map(link).join('');
  // Policies and terms from both lists share the last line of the page.
  _legalLinks[colTag] = shown.filter(isLegal).map(link).join('');
  const legal = document.getElementById('footer-legal');
  if (legal) legal.innerHTML = Object.values(_legalLinks).join('');
}

export function openFooterNewWin(id) {
  const url = _footerLinks[id];
  if (url && url !== '#' && (url.startsWith('http') || url.startsWith('/'))) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  const cached = (window._footerItems && window._footerItems[id]) || null;
  let label, content, commentsEnabled = true;
  if (cached) {
    label           = cached.label || 'صفحة';
    const own       = String(cached.content || '');
    content         = own.replace(/<[^>]*>|&nbsp;/g, '').trim() || /<(img|iframe|video)/i.test(own) ? own
      : defaultPage(label) || `<p>محتوى صفحة <strong>${escHtml(label)}</strong> سيُضاف قريباً.</p>`;
    commentsEnabled = cached.commentsEnabled !== false;
  } else {
    const el = document.getElementById(id);
    label   = el ? el.textContent.trim() : id;
    content = defaultPage(label) || `<p>محتوى صفحة <strong>${escHtml(label)}</strong> سيُضاف قريباً.</p>`;
  }
  if (typeof window.openArticle === 'function') {
    window.openArticle({
      cat: 'الموقع', title: label,
      author: 'الأحداث التقنية', date: '', views: '٠',
      excerpt: '', content, commentsEnabled, thumbnail: '', isFooterPage: true,
    });
  }
}

export function openFooterLink(id) { openFooterNewWin(id); }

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
  document.getElementById('nl-email-input')?.focus({ preventScroll: true });
}

export async function subscribeNewsletter() {
  const inp = document.getElementById('nl-email-input');
  const btn = document.getElementById('nl-submit-btn');
  if (!inp || !inp.value.trim()) { inp && inp.focus(); return; }
  const email = inp.value.trim().toLowerCase();
  if (!/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
    inp.style.borderColor = 'var(--red)';
    setTimeout(() => { inp.style.borderColor = ''; }, 2000);
    return;
  }
  if (btn) { btn.textContent = 'جارٍ الاشتراك…'; btn.disabled = true; }
  try {
    await addDoc(collection(db, 'subscribers'), {
      email, subscribedAt: serverTimestamp(), source: 'newsletter',
    });
    inp.value = '';
    if (btn) { btn.textContent = 'تم الاشتراك'; }
    setTimeout(() => {
      if (btn) { btn.textContent = 'اشترك الآن'; btn.disabled = false; }
    }, 3000);
  } catch (e) {
    console.error('Subscribe error:', e);
    if (btn) { btn.textContent = 'تعذّر الاشتراك'; btn.disabled = false; }
    setTimeout(() => { if (btn) btn.textContent = 'اشترك الآن'; }, 2000);
  }
}

// ─── CONTACT MODAL ────────────────────────────────────────────────
export function openContactModal() {
  const m = document.getElementById('contact-modal');
  if (m) {
    m.style.display = 'flex';
    document.getElementById('contact-success')?.style.setProperty('display', 'none');
    document.getElementById('contact-error')?.style.setProperty('display', 'none');
    setTimeout(() => document.getElementById('cf-name')?.focus(), 60);
  }
}

export function closeContactModal() {
  const m = document.getElementById('contact-modal');
  if (m) m.style.display = 'none';
}

export async function submitContact() {
  const get = id => (document.getElementById(id)?.value || '').trim();
  const name    = get('cf-name');
  const email   = get('cf-email');
  const mobile  = get('cf-mobile');
  const subject = get('cf-subject');
  const message = get('cf-message');
  const errEl   = document.getElementById('contact-error');
  const okEl    = document.getElementById('contact-success');
  const showErr = msg => {
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    if (okEl)  { okEl.style.display = 'none'; }
  };
  if (!name)    return showErr('الرجاء إدخال الاسم');
  if (!email)   return showErr('الرجاء إدخال البريد الإلكتروني');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr('البريد الإلكتروني غير صالح');
  if (!message) return showErr('الرجاء إدخال رسالتك');
  const btn = document.querySelector('.contact-submit-btn');
  if (btn) { btn.textContent = 'جارٍ الإرسال…'; btn.disabled = true; }
  if (errEl) errEl.style.display = 'none';
  try {
    await addDoc(collection(db, 'contact_messages'), {
      name, email, mobile, subject, message,
      read: false, createdAt: serverTimestamp(), userAgent: navigator.userAgent || '',
    });
    ['cf-name', 'cf-email', 'cf-mobile', 'cf-subject', 'cf-message'].forEach(id => {
      const el = document.getElementById(id); if (el) el.value = '';
    });
    if (okEl) okEl.style.display = 'block';
    if (btn) { btn.textContent = 'إرسال الرسالة'; btn.disabled = false; }
    setTimeout(closeContactModal, 2500);
  } catch (e) {
    console.error('Contact submit error:', e);
    showErr('حدث خطأ. الرجاء المحاولة مرة أخرى.');
    if (btn) { btn.textContent = 'إرسال الرسالة'; btn.disabled = false; }
  }
}

// ─── KEYBOARD SHORTCUTS ──────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (typeof window.closeArticle === 'function') window.closeArticle();
    const anp = document.getElementById('all-news-page');
    if (anp && anp.style.display !== 'none') {
      if (typeof window.closeAllNewsPage === 'function') window.closeAllNewsPage();
    }
  }
});

// ─── POPSTATE (browser back button) ──────────────────────────────
window.addEventListener('popstate', () => {
  const id = articleIdFromUrl();
  if (id && window._store[id]) window.openArticle?.(window._store[id], { fromHistory: true });
  else window.closeArticle?.({ fromHistory: true });
});

// ─── OPENING STORIES ─────────────────────────────────────────────
// Stories are real links; a plain click opens them in place.
document.addEventListener('click', e => {
  const link = e.target.closest('[data-open]');
  if (!link || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  window.openById?.(link.dataset.open);
});

// A photo that fails to load turns the story into a type-only one.
document.addEventListener('error', e => {
  if (e.target.tagName !== 'IMG') return;
  const story = e.target.closest('.story, .lead');
  if (story) { e.target.remove(); story.classList.add('no-photo'); }
  else if (e.target.closest('#article-hero-img')) e.target.parentElement.hidden = true;
}, true);
