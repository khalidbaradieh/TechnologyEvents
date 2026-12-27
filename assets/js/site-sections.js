// ================================================================
// assets/js/site-sections.js — Shows the sections made in the panel
// («الأقسام المخصصة») at the place chosen for each of them.
// ================================================================

import { _fb, getNewsData } from '/assets/js/site-state.js';
import { storyCard }        from '/assets/js/site-cards.js';
import { escHtml }          from '/modules/sanitize.js';
import { customSections, sectionStories } from '/modules/sections.js';

const PLACES = {
  'after-hero':     '#site-hero',
  'after-trending': '#site-latest',
  'after-grid':     '.grid-section',
  'before-footer':  '#site-footer',
};
const _blocks = new Map(); // section id → its element

export function renderCustomSections(saved) {
  const published = getNewsData().filter(n => n.status === 'منشور'), shown = {};
  for (const s of customSections(saved, published)) {
    const stories = s.active ? sectionStories(s, published, _fb.views) : [];
    if (!stories.length) continue;
    let el = _blocks.get(s.id);
    if (!el) {
      el = document.createElement('section');
      el.className = 'custom-news-section';
      _blocks.set(s.id, el);
    }
    const html = _html(s, stories);
    if (el._html !== html) { el._html = html; el.innerHTML = html; } // same markup again would reload every photo
    (shown[PLACES[s.location] ? s.location : 'after-grid'] ??= []).push(el);
  }
  const keep = new Set(Object.values(shown).flat());
  _blocks.forEach((el, id) => { if (!keep.has(el)) { el.remove(); _blocks.delete(id); } });

  // Several sections in one place keep the order they have in the panel.
  for (const [place, list] of Object.entries(shown)) {
    let at = document.querySelector(PLACES[place]);
    if (place === 'before-footer') for (const el of list.reverse()) { if (at.previousElementSibling !== el) at.before(el); at = el; }
    else for (const el of list) { if (at.nextElementSibling !== el) at.after(el); at = el; }
  }
}

function _html(s, stories) {
  const cards = (list, look) => list.map(n => storyCard(n, look)).join('');
  const color = s.color ? ` style="--title-bg:${s.color};--title-text:${window.siteTheme.textOn(s.color)}"` : '';
  const head = s.showTitle === false ? '' : `<h2 class="${s.color ? 'side-title' : 'day-title'}"${color}>${escHtml(s.name)}</h2>` +
    (s.description ? `<p class="section-note">${escHtml(s.description)}</p>` : '');
  if (s.layout === 'grid') return `${head}<div class="story-grid">${cards(stories, 'g')}</div>`;
  if (s.layout === 'list') return `${head}<div class="story-list">${cards(stories, 'b')}</div>`;
  if (s.layout === 'featured') return `${head}<div class="day-top${stories.length > 1 ? '' : ' alone'}">${cards(stories.slice(0, 1), 'a')}${
    stories.length > 1 ? `<div class="day-side">${cards(stories.slice(1, 4), 'b')}</div>` : ''}</div>`;
  return `${head}<div class="story-scroll">${cards(stories, 'g')}</div>`;
}
