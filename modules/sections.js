// ================================================================
// modules/sections.js — «الأقسام المخصصة»: blocks of stories the panel
// adds to the home page, and the settings of its fixed blocks and of the other pages.
// Kept in settings/custom_sections { items, home: { hero, latest, … , related, story, all, … } }.
// Shared by the site (shows them) and the panel (edits them).
// ================================================================

export const SECTION_MAX = 20;
export const SECTION_SOURCES = [
  { value: 'newest', label: 'أحدث الأخبار' },
  { value: 'cat',    label: 'أخبار قسم معين' },
  { value: 'marked', label: 'أخبار أختارها عند إضافة الخبر' },
];
/** The home page in Google, unless the panel says otherwise (settings/site → seo). As in site.html. */
export const HOME_SEO = { title: 'العلوم والتقنية', desc: 'موقع إخباري عربي يتابع أحدث أخبار العلوم والتقنية، من الفضاء والطب إلى الذكاء الاصطناعي والأجهزة' };
/** What every page follows (settings/site → general); the first of a list is the usual. The size is a step of the «أ+» buttons. */
export const GENERAL = { progress: true, head: ['hide', 'stay'], size: ['1', '0', '2', '3'], cardDate: true, cardCat: true,
  storyCat: true, storyAuthor: true, storyDate: true, storyUpdated: true, storyMinutes: true, storyViews: true, storySummary: true, storyTags: true, storyTextsize: true };
/** The look of the home page (settings/site → design). The usual values are the site's own style, and add nothing to it.
 *  Three numbers are [the usual, least, most]. Names that start with «m» are for phones; «same» there means as on a computer. */
export const DESIGN = {
  height: [500, 300, 640], lead: ['over', 'beside'], leadTitle: ['normal', 'small', 'large'], leadAlign: ['right', 'center'],
  width: ['normal', 'narrow', 'wide'], space: ['normal', 'tight', 'loose'], gap: ['normal', 'tight', 'loose'],
  rowLines: true, cardLines: false, sectionLines: false, sideLine: false,
  card: ['plain', 'border', 'fill'], corners: ['square', 'soft', 'round'], photo: ['normal', 'short', 'tall'], title: ['normal', 'small', 'large'],
  rowPhoto: ['normal', 'small', 'large', 'none'], rowTitle: ['normal', 'small', 'large'],
  heading: ['text', 'line', 'fill'], headSize: ['normal', 'small', 'large'], side: ['left', 'right'], sideWidth: ['normal', 'narrow', 'wide'],
  mHeight: [400, 240, 600], mEdge: ['edge', 'inset'], mLeadTitle: ['normal', 'small', 'large'], mExcerpt: true,
  mSpace: ['same', 'tight', 'normal', 'loose'], mGap: ['same', 'tight', 'normal', 'loose'],
  mLayout: ['stack', 'two', 'row'], mPhoto: ['same', 'short', 'normal', 'tall'], mTitle: ['same', 'small', 'normal', 'large'],
  mRowPhoto: ['normal', 'small', 'large', 'none'], mRowTitle: ['normal', 'small', 'large'],
  mHeadSize: ['normal', 'small', 'large'], mTopics: ['scroll', 'wrap'], mSide: true,
};
/** The look of the other pages (settings/site → design.pages): «s…» a story, «l…» lists of stories, «i…» about, contact and the like. */
export const PAGE_DESIGN = {
  sWidth: ['normal', 'narrow', 'wide'], sSide: ['left', 'right', 'below'], sTitle: ['normal', 'small', 'large'], sAlign: ['right', 'center'],
  sPhoto: ['normal', 'short', 'full'], sPlace: ['after', 'top'], sCorners: ['square', 'soft', 'round'],
  sLine: ['normal', 'tight', 'loose'], sPara: ['normal', 'tight', 'loose'], sSummary: ['plain', 'line', 'box'], sHeads: ['text', 'line', 'color'],
  sSources: ['box', 'plain'], sTags: ['links', 'chips'], sShare: ['border', 'fill'], sRel: ['fill', 'line', 'text'], sRelLines: false,
  smTitle: ['normal', 'small', 'large'], smText: ['normal', 'small', 'large'], smPhoto: ['edge', 'inset'], smShare: ['wrap', 'scroll'], smRel: true,
  lCard: ['same', 'plain', 'lines', 'border', 'fill'], lGap: ['same', 'tight', 'normal', 'loose'], lPhoto: ['same', 'short', 'normal', 'tall'],
  lTitle: ['same', 'small', 'normal', 'large'], lHead: ['text', 'line', 'fill'], lmLayout: ['stack', 'two', 'row'],
  iWidth: ['normal', 'narrow', 'wide'], iTitle: ['normal', 'small', 'large'], iAlign: ['right', 'center'], iHeads: ['text', 'line', 'color'],
};
const _known = (usuals, saved) => Object.fromEntries(Object.entries(usuals).map(([k, usual]) => {
  const v = saved?.[k];
  if (typeof usual?.[0] === 'number') return [k, Math.min(usual[2], Math.max(usual[1], Math.round(Number(v)) || usual[0]))];
  return [k, Array.isArray(usual) ? (usual.includes(v) ? v : usual[0]) : typeof v === 'boolean' ? v : usual];
}));
const _story = key => 'story' + key[0].toUpperCase() + key.slice(1);
/** `home` holds the parts of the story page chosen before they were kept here (settings/custom_sections → home.story). */
export const generalSettings = (site, home) => _known(GENERAL, { ...Object.fromEntries(Object.entries(home?.story || {}).map(([k, on]) => [_story(k), on])), ...site?.general });
/** The parts of the story page that are hidden, for main.css: «views minutes». */
export const hiddenParts = general => Object.keys(GENERAL).filter(k => k.startsWith('story') && !general[k]).map(k => k.slice(5).toLowerCase()).join(' ');
/** `home` holds the height chosen before it was kept with the design (settings/custom_sections → home). */
export function designSettings(site, home) {
  const height = site?.design?.height ?? home?.hero?.height ?? site?.layout?.heroHeight, now = _known(DESIGN, { ...site?.design, height });
  return site?.design?.mHeight == null ? { ...now, mHeight: Math.min(now.height, DESIGN.mHeight[0]) } : now;
}
export const pageDesign = site => _known(PAGE_DESIGN, site?.design?.pages);
/** What differs from the usual, as class names: «d-width-wide», «d-cardLines-true» (main.css, and the panel's small drawing). */
const _classes = (usuals, now, first) => Object.entries(usuals).filter(([k, usual]) => typeof now[k] !== 'number' && now[k] !== (Array.isArray(usual) ? usual[0] : usual)).map(([k]) => `${first}-${k}-${now[k]}`);
export const designClasses = now => _classes(DESIGN, now, 'd');
export const pageClasses   = now => _classes(PAGE_DESIGN, now, 'p');
export const TEXT_MAX = { name: 40, intro: 300 };
/** The fixed blocks of the home page, then the other pages: what can be set for each, with its usual value and limits.
 *  A list of texts is a choice, and its first one is the usual. A count that may be 0 means «all» there. */
export const HOME_BLOCKS = {
  hero:   { active: true, excerpt: true },
  latest: { active: true, name: 'آخر الأخبار', count: [6, 1, 15], columns: [3, 2, 4] },
  topics: { active: true, name: 'تابع ما يهمك' },
  more:   { active: true, name: 'المزيد من الأخبار', count: [10, 1, 30] }, // the count is also what each press of «عرض المزيد» adds
  related: { active: true, name: 'أخبار ذات صلة', count: [8, 1, 20], source: ['first', 'only', 'newest', 'views'], photos: true },
  all:    { name: 'كل الأخبار', count: [0, 0, 60], columns: [3, 2, 4], tools: true, button: true },
  lists:  { count: [0, 0, 60], columns: [3, 2, 4], desc: false },
  saved:  { name: 'المفضلة' },
  contact: { active: true, name: 'تواصل معنا', mobile: true, subject: true },
  submit: { active: true, name: 'شارك مقالتك', intro: 'اكتب مقالة في العلوم أو التقنية. يراجعها فريق التحرير، ثم تُنشر باسمك في «مشاركات القراء».' },
};
/** Every setting of the fixed blocks, whatever was saved. `site` holds the choices made before they were kept here. */
export function homeBlocks(saved, site) {
  const old = { hero: { active: site?.site_buttons?.['site-hero'] },
    topics: { active: site?.site_buttons?.['cats-strip'] }, more: { name: site?.section_title },
    related: { active: site?.interactions?.related, name: site?.related_title, count: site?.related_count } };
  return Object.fromEntries(Object.entries(HOME_BLOCKS).map(([id, fields]) => [id, Object.fromEntries(Object.entries(fields).map(([field, usual]) => {
    const v = saved?.[id]?.[field] ?? old[id]?.[field];
    if (typeof usual === 'boolean') return [field, typeof v === 'boolean' ? v : usual];
    if (typeof usual === 'string') return [field, String(v ?? '').trim().slice(0, TEXT_MAX[field]) || usual];
    if (typeof usual[0] === 'string') return [field, usual.includes(v) ? v : usual[0]];
    const [normal, min, max] = usual;
    return [field, Math.min(max, Math.max(min, Math.round(Number(v)) || normal))];
  }))]));
}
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
