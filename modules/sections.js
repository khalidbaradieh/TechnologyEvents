// ================================================================
// modules/sections.js — «الأقسام المخصصة»: blocks of stories the panel
// adds to the home page. Kept in settings/custom_sections { items }.
// Shared by the site (shows them) and the panel (edits them).
// ================================================================

export const SECTION_MAX = 20;
export const SECTION_SOURCES = [
  { value: 'newest', label: 'أحدث الأخبار' },
  { value: 'cat',    label: 'أخبار قسم معين' },
  { value: 'marked', label: 'أخبار أختارها عند إضافة الخبر' },
];
const OLD_DEFAULTS = ['#C9A84C', '#0E5B60']; // saved by the panel itself, not chosen by anyone

const _flag = s => s.newsFlag || s.id;
export const inSection = (story, s) => story[_flag(s)] === true;

/** Every section, ready to use, whatever was saved. `stories`: what the page knows. */
export function customSections(saved, stories = []) {
  return (Array.isArray(saved) ? saved : []).filter(s => s?.id).map(s => ({
    ...s,
    name: String(s.name || '').trim() || 'قسم جديد',
    // Sections made before this choice existed were filled by hand; an empty one shows the newest stories.
    source: SECTION_SOURCES.some(o => o.value === s.source) ? s.source : stories.some(n => inSection(n, s)) ? 'marked' : 'newest',
    cat: String(s.cat || ''),
    sort: s.sort === 'views' ? 'views' : 'newest',
    maxItems: Math.min(SECTION_MAX, Math.max(1, Math.round(Number(s.maxItems)) || 8)),
    active: s.active === true,
    color: /^#[0-9a-f]{6}$/i.test(s.color || '') && !OLD_DEFAULTS.includes(s.color.toUpperCase()) ? s.color : '',
  }));
}

/** The stories a section shows now, from the published ones; [] = the section is hidden. */
export function sectionStories(s, published, views = {}) {
  const newest = (a, b) => Number(b.id) - Number(a.id);
  return published
    .filter(n => s.source === 'marked' ? inSection(n, s) : s.source === 'cat' ? n.cat === s.cat : !n.fromReader || n.pin)
    .sort(s.sort === 'views' ? (a, b) => (views[b.id] || 0) - (views[a.id] || 0) || newest(a, b) : newest)
    .slice(0, s.maxItems);
}
