// ================================================================
// assets/js/site-ads.js — Ad banners
// Five built-in positions (top, bottom, grid, article, allnews) and
// extra banners the control panel can place anywhere.
// ================================================================

import { escHtml, cleanHtml, safeUrl } from '/modules/sanitize.js';

const $ = id => document.getElementById(id);

// Position names match _CUSTOM_BANNER_LOCATIONS in the control panel.
// Each extra banner goes right after its anchor, or before the footer.
const _ANCHORS = {
  'top':            () => $('ad-top'),
  'bottom':         () => document.querySelector('.grid-section'),
  'grid':           () => $('ad-grid'),
  'article':        () => $('ad-article'),
  'allnews':        () => $('ad-allnews'),
  'after-hero':     () => $('ad-bottom'),
  'after-featured': () => $('cats-strip'),
  'footer-top':     () => document.querySelector('footer'),
  'before-footer':  () => document.querySelector('footer'),
};

// Shown when a banner is on but has nothing to show, so the space is never
// silently blank.
const _emptyHtml = () => `<button type="button" class="ad-empty" onclick="openContactModal()">
  مساحة إعلانية متاحة. تواصل معنا للإعلان هنا</button>`;

const _size = v => /%$/.test(String(v)) ? String(v) : (parseFloat(v) > 0 ? parseFloat(v) + 'px' : '');

/** Fill one banner box from its panel data. */
function _fill(box, d) {
  const link = safeUrl(d.linkUrl);
  const src  = String(d.videoUrl || d.imageUrl || '').trim();
  const text = d.text ? `<p class="ad-text">${escHtml(d.text)}</p>` : '';
  const html = d.videoUrl ? `<video src="${escHtml(src)}" autoplay muted loop playsinline></video>`
    : d.imageUrl ? `<img src="${escHtml(src)}" alt="${escHtml(d.text || 'إعلان')}">`
    : d.html ? cleanHtml(d.html) : text;
  box.innerHTML = html || _emptyHtml();
  // A picture or video that fails to load gives way to the text.
  if (src) box.firstElementChild.addEventListener('error', () => { box.innerHTML = text || _emptyHtml(); });

  box.style.maxWidth  = _size(d.width);
  box.style.minHeight = _size(d.height);
  box.classList.toggle('ad-link', !!link && !!html);
  box.onclick = link && html ? () => window.open(link, '_blank', 'noopener') : null;
}

/** Show or hide one of the five built-in banners. */
export function _applyAdBanner(slot, data) {
  const wrap  = $('ad-' + slot);
  const inner = $('ad-' + slot + '-inner');
  if (!wrap || !inner) return;
  const on = !!data?.active;
  wrap.style.display = on ? 'block' : 'none';
  if (!on) { inner.innerHTML = ''; return; }
  const margin = v => v == null || v === '' || isNaN(v) ? '' : Number(v) + 'px';
  wrap.style.marginTop    = margin(data.marginTop);
  wrap.style.marginBottom = margin(data.marginBottom);
  _fill(inner, data);
}

/** Show the extra banners, one group per position. */
export function _applyCustomBanners(banners) {
  document.querySelectorAll('.custom-banner-wrap').forEach(el => el.remove());
  const groups = new Map();
  (Array.isArray(banners) ? banners : []).filter(b => b?.active).forEach(b => {
    const slot = _ANCHORS[b.slot] ? b.slot : 'top';
    groups.set(slot, [...(groups.get(slot) || []), b]);
  });

  groups.forEach((list, slot) => {
    const anchor = _ANCHORS[slot]();
    if (!anchor) return;
    const wrap = document.createElement('div');
    wrap.className = 'custom-banner-wrap';
    if (list.some(b => b.stackMode === 'beside')) wrap.classList.add('beside');
    list.forEach(b => {
      const box = document.createElement('div');
      box.className = 'ad-banner-inner';
      _fill(box, b);
      wrap.append(box);
    });
    if (anchor.tagName === 'FOOTER') { wrap.classList.add('wrap'); anchor.before(wrap); }
    else anchor.after(wrap);
  });
}
