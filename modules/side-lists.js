// ================================================================
// modules/side-lists.js — The lists beside «المزيد من الأخبار».
// Kept in settings/site.side_lists, in the order they are shown.
// Shared by the site (shows them) and the panel (edits them).
// ================================================================

export const LIST_COUNT = 5, LIST_MAX = 15;

export const LIST_SOURCES = [
  { value: 'marked', label: 'أخبار أختارها عند إضافة الخبر' },
  { value: 'read',   label: 'الأكثر قراءة خلال ٣٠ يوماً' },
  { value: 'newest', label: 'أحدث الأخبار' },
  { value: 'cat',    label: 'أحدث أخبار قسم معين' },
];

const BUILT_IN = [
  { id: 'picks',   name: 'اختيارات المحرر', source: 'marked' },
  { id: 'read',    name: 'الأكثر قراءة',    source: 'read' },
  { id: 'readers', name: 'مشاركات القراء',  source: 'marked' },
];
export const isBuiltIn = id => BUILT_IN.some(b => b.id === id);

/** Every list, ready to use, whatever was saved. */
export function sideLists(site) {
  const saved = (Array.isArray(site?.side_lists) ? site.side_lists : []).filter(l => l?.id);
  // Before this setting existed, two switches hid the first two lists.
  const was = { picks: site?.picks_enabled !== false, read: site?.most_read_enabled !== false };
  const missing = BUILT_IN.filter(b => !saved.some(l => l.id === b.id)).map(b => ({ ...b, active: was[b.id] ?? true }));
  return [...saved, ...missing].map(l => ({
    id: String(l.id),
    name: String(l.name || '').trim() || BUILT_IN.find(b => b.id === l.id)?.name || 'قائمة',
    source: LIST_SOURCES.some(s => s.value === l.source) ? l.source : 'marked',
    cat: String(l.cat || ''),
    count: Math.min(LIST_MAX, Math.max(1, Math.round(Number(l.count)) || LIST_COUNT)),
    active: l.active !== false,
    color: /^#[0-9a-f]{6}$/i.test(l.color || '') ? l.color : '',
  }));
}

/** Is this story marked for the list? The editor's choice has had its own field from the start. */
export const isMarked = (story, id) => id === 'picks' ? story.picked === true : Array.isArray(story.lists) && story.lists.includes(id);

const MONTH_MS = 30 * 864e5;
/** The stories a list shows now, from the published ones; [] = the list is hidden. */
export function listStories(list, published, views = {}) {
  const newest = (a, b) => Number(b.id) - Number(a.id);
  const all = list.source === 'read'
    ? published.filter(n => views[n.id] && Number(n.id) > Date.now() - MONTH_MS).sort((a, b) => views[b.id] - views[a.id])
    : published.filter(n => list.source === 'marked' ? isMarked(n, list.id) : list.source === 'cat' ? n.cat === list.cat : true).sort(newest);
  const shown = all.slice(0, list.count);
  // "Most read" waits until there is something to compare.
  return shown.length < (list.source === 'read' ? Math.min(3, list.count) : 1) ? [] : shown;
}
