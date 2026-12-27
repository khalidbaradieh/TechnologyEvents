// ================================================================
// assets/js/site-sections.js — Public site custom sections renderer
// Reads custom_sections from Firebase and inserts section blocks
// into the page at the correct location (after-hero, after-trending, etc.)
// Called from main.js when settings.custom_sections changes.
// ================================================================

import { getNewsData } from '/assets/js/site-state.js';
import { storyCard }   from '/assets/js/site-cards.js';
import { escHtml }     from '/modules/sanitize.js';

// ── Location anchor map (mirrors admin-sections.js locations) ────
const _SECTION_ANCHORS = {
  'after-hero':     () => document.getElementById('site-latest'),
  'after-trending': () => document.getElementById('site-latest'), // the trending strip is now part of each day
  'after-grid':     () => document.querySelector('.grid-section'),
  'before-footer':  () => document.querySelector('footer'),
  'sidebar':        () => document.querySelector('.grid-section'),
};

// Track injected wrappers so we can clean up on re-render
const _injectedWrappers = new Map(); // sectionId → DOM element

/**
 * Render all active custom sections on the public site.
 * Called from main.js whenever _fb.site.custom_sections changes.
 * @param {Object[]} sections
 */
export function renderCustomSections(sections) {
  if (!Array.isArray(sections)) return;

  // Remove previous wrappers that are no longer in the list
  const currentIds = new Set(sections.map(s => s.id));
  _injectedWrappers.forEach((wrap, id) => {
    if (!currentIds.has(id)) { wrap.remove(); _injectedWrappers.delete(id); }
  });

  const allNews = getNewsData();
  const pub     = allNews.filter(n => n.status === 'منشور');

  sections.filter(s => s.active).forEach(s => {
    _renderOneSection(s, pub);
  });

  // Hide (don't remove) wrappers for inactive sections
  sections.filter(s => !s.active).forEach(s => {
    const wrap = _injectedWrappers.get(s.id);
    if (wrap) wrap.style.display = 'none';
  });
}

/**
 * Render / refresh one section block.
 * @param {Object} s — section definition
 * @param {Object[]} pub — all published news
 */
function _renderOneSection(s, pub) {
  // Filter news belonging to this section
  const flag = s.newsFlag || ('section_' + s.id);
  let items  = pub.filter(n => n[flag] === true);

  // Sort
  if (s.sort === 'views') {
    items.sort((a, b) => {
      const av = parseInt((a.views || '0').replace(/[^0-9]/g, '')) || 0;
      const bv = parseInt((b.views || '0').replace(/[^0-9]/g, '')) || 0;
      return bv - av;
    });
  } else if (s.sort !== 'manual') {
    // newest first
    items.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  }

  const maxItems = Math.max(1, Math.min(20, Number(s.maxItems) || 8));
  items = items.slice(0, maxItems);

  if (!items.length) {
    // Hide section if no articles assigned to it
    const existing = _injectedWrappers.get(s.id);
    if (existing) existing.style.display = 'none';
    return;
  }

  // Build or reuse wrapper
  let wrap = _injectedWrappers.get(s.id);
  if (!wrap) {
    wrap = document.createElement('section');
    wrap.className     = 'custom-news-section';
    wrap.dataset.sectionId = s.id;
    _injectedWrappers.set(s.id, wrap);

    // Insert at correct location
    const anchorFn = _SECTION_ANCHORS[s.location] || _SECTION_ANCHORS['after-grid'];
    const anchor   = anchorFn ? anchorFn() : null;
    if (!anchor) {
      document.body.appendChild(wrap);
    } else if (s.location === 'before-footer') {
      anchor.parentNode.insertBefore(wrap, anchor);
    } else {
      anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    }
  }

  wrap.style.display   = '';

  // Build inner HTML
  wrap.innerHTML = _buildSectionHTML(s, items);
}

/**
 * Build the section HTML based on its layout type.
 */
function _buildSectionHTML(s, items) {
  const header = s.showTitle !== false
    ? `<h2 class="day-title">${escHtml(s.name)}</h2>` +
      (s.description ? `<p class="section-note">${escHtml(s.description)}</p>` : '')
    : '';
  const cards = (list, variant) => list.map(n => storyCard(n, variant)).join('');
  if (s.layout === 'scroll') return `${header}<div class="story-scroll">${cards(items, 'g')}</div>`;
  if (s.layout === 'list')   return `${header}<div class="story-list">${cards(items, 'b')}</div>`;
  if (s.layout === 'featured') {
    return `${header}<div class="day-top${items.length > 1 ? '' : ' alone'}">${cards(items.slice(0, 1), 'a')}` +
           (items.length > 1 ? `<div class="day-side">${cards(items.slice(1, 4), 'b')}</div>` : '') + '</div>';
  }
  return `${header}<div class="story-grid">${cards(items, 'g')}</div>`;
}

/**
 * Remove all injected section wrappers (called on full page re-init).
 */
export function clearAllCustomSections() {
  _injectedWrappers.forEach(wrap => wrap.remove());
  _injectedWrappers.clear();
}
