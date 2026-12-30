// ================================================================
// assets/js/site-cards.js — Story markup and dates
// Every story is a real link, so it works with the keyboard and in new tabs.
// ================================================================

import { _fb, _reg }                     from '/assets/js/site-state.js';
import { defaultPhoto, photoSizes }                  from '/modules/photos.js';
import { stripTags, storyDate, toArabicDigits, lsGet, jsonParse } from '/modules/helpers.js';
import { escHtml }                       from '/modules/sanitize.js';

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
                'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const _day = (y, m, d) => (y > 1999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)
  ? { key: y * 10000 + m * 100 + d, y, m, d } : null;
const _fromDate = t => _day(t.getFullYear(), t.getMonth() + 1, t.getDate());

/** The day a story belongs to, with a key for sorting. */
export const storyDay = n => { const day = storyDate(n); return day && _day(...day); };

export const todayKey = () => _fromDate(new Date()).key;

/** "اليوم", "أمس", "١٧ أبريل", or "١٧ أبريل ٢٠٢٥" for another year. */
export function dayLabel(day) {
  if (!day) return 'أخبار سابقة';
  const now = new Date(), yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  if (day.key === _fromDate(now).key)       return 'اليوم';
  if (day.key === _fromDate(yesterday).key) return 'أمس';
  const base = `${toArabicDigits(day.d)} ${MONTHS[day.m - 1]}`;
  return day.y === now.getFullYear() ? base : `${base} ${toArabicDigits(day.y)}`;
}

/** "٢٤ ديسمبر ٢٠٢٦" */
export const fullDate = day => day ? `${toArabicDigits(day.d)} ${MONTHS[day.m - 1]} ${toArabicDigits(day.y)}` : '';

/** One, two, few and many forms of a number of minutes or hours. */
const _count = (n, one, two, few, many) =>
  n === 1 ? one : n === 2 ? two : `${toArabicDigits(n)} ${n <= 10 ? few : many}`;

/** "قبل ٥ دقائق" during the first day, then the day itself. */
export function agoLabel(n) {
  if (n.showDate === false) return '';
  const day = storyDay(n), id = Number(n.id), min = Math.floor((Date.now() - id) / 60000);
  // An article given another date by hand keeps that date.
  if (!(id > 1e12) || min < 0 || min >= 1440 || day?.key !== _fromDate(new Date(id)).key) return dayLabel(day);
  if (min < 1)  return 'الآن';
  if (min < 60) return 'قبل ' + _count(min, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
  return 'قبل ' + _count(Math.floor(min / 60), 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
}

// ── Sections, their addresses and pictures ────────────────────────
export const siteCats = () => (_fb.cats || jsonParse(lsGet('atq_cache_cats'), []) || []).filter(c => c?.name);

/** "/section/ai". The short name comes from the panel; the full name also works. */
export function sectionUrl(name) {
  const cats = siteCats(), slug = cats.find(c => c.name === name)?.slug;
  const own  = slug && !/[\s/?#]/.test(slug) && cats.filter(c => c.slug === slug).length === 1;
  return `/section/${encodeURIComponent(own ? slug : name)}`;
}
export const sectionFromSlug = slug =>
  (siteCats().find(c => c.slug === slug) || siteCats().find(c => c.name === slug))?.name || null;
export const authorUrl = name => `/author/${encodeURIComponent(name)}`;
export const searchUrl = text => `/search?q=${encodeURIComponent(text)}`;

export const photoOf = n => n.thumbnail || defaultPhoto(siteCats(), n.cat, n.id);
// How wide a photo is shown, for each kind of card.
const SIZES = { row: '(max-width: 768px) 160px, 200px', a: '(max-width: 1024px) 100vw, 60vw', b: '200px',
  lead: '(max-width: 900px) 100vw, 1176px', article: '(max-width: 900px) 100vw, 824px', card: '(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 400px' };
/** The photo of a story. If its own photo fails to load, the section's picture takes its place (site-ui.js). */
export function photoImg(n, kind = 'card') {
  const { src, srcset, original } = photoSizes(photoOf(n)), first = kind === 'lead' || kind === 'article';
  return `<img ${srcset ? `sizes="${SIZES[kind] || SIZES.card}" srcset="${escHtml(srcset)}" data-original="${escHtml(original)}" ` : ''}src="${escHtml(src)}" alt=""` +
    `${n.thumbnail ? ` data-fallback="${escHtml(defaultPhoto(siteCats(), n.cat, n.id))}"` : ''} ${first ? 'fetchpriority="high"' : 'loading="lazy" decoding="async"'}>`;
}

/** Section name and time, above the title. */
export const latestMeta = (n, when = agoLabel(n)) => `<p class="story-cat">${n.priority === 'عاجل' ? '<b class="urgent">عاجل</b>' : ''}` +
  `<span class="cat">${escHtml(n.cat || '')}</span>${when ? `<span class="ago">${escHtml(when)}</span>` : ''}</p>`;

/** Attributes that make a link open a story (handled once, in site-ui.js). */
export const storyLink = n => `href="${escHtml(articleUrl(n.id))}" data-open="${escHtml(n.id)}"`;

/** Every article has its own address. Old #article-… links still open. */
export const articleUrl = id => `/article/${encodeURIComponent(id)}`;
export const articleIdFromUrl = () => decodeURIComponent(
  (location.pathname.match(/^\/article\/([\w-]+)\/?$/) || location.hash.match(/^#article-([\w-]+)/) || [])[1] || '');

/**
 * One story.
 * @param {Object} n
 * @param {string} variant — CSS modifier: a (large), b (row), g (grid), r (latest news, with the time)
 */
export function storyCard(n, variant = 'g', { date = false } = {}) {
  _reg(n);
  const excerpt = variant === 'a' ? stripTags(n.excerpt || '') : '';
  const when    = date && n.showDate !== false ? dayLabel(storyDay(n)) : '';
  return `<article class="story story-${variant}"><a ${storyLink(n)}>
    ${photoImg(n, variant)}
    <div class="story-text">
      ${variant === 'r' ? latestMeta(n) : `<p class="story-cat">${n.priority === 'عاجل' ? '<b class="urgent">عاجل</b>' : ''}<span class="cat-name">${escHtml(n.cat || '')}</span></p>`}
      <h3>${escHtml(n.title)}</h3>
      ${excerpt ? `<p class="story-excerpt">${escHtml(excerpt)}</p>` : ''}
      ${when ? `<p class="story-date">${escHtml(when)}</p>` : ''}
    </div></a></article>`;
}

/** One line of the "more news" list: photo, section and full date, title. */
export function storyRow(n) {
  _reg(n);
  return `<article class="story story-row"><a ${storyLink(n)}>
    ${photoImg(n, 'row')}
    <div class="story-text">
      ${latestMeta(n, n.showDate === false ? '' : fullDate(storyDay(n)))}
      <h3>${escHtml(n.title)}</h3>
    </div></a></article>`;
}

/** The same inside a story («أخبار ذات صلة»): more compact, with the date below the title. */
export function relatedRow(n) {
  _reg(n);
  const when = n.showDate === false ? '' : fullDate(storyDay(n));
  const clock = '<svg class="when" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5h4"/></svg>';
  const meta = [when && `${clock}<span class="when">${escHtml(when)}</span>`, n.cat && `<span class="cat-name">${escHtml(n.cat)}</span>`]
    .filter(Boolean).join('<span class="when cat-name" aria-hidden="true">·</span>');
  return `<article class="story story-row"><a ${storyLink(n)}>
    ${photoImg(n, 'row')}
    <div class="story-text">
      <h3>${n.priority === 'عاجل' ? '<b class="urgent">عاجل</b>' : ''}${escHtml(n.title)}</h3>
      ${meta ? `<p class="story-date">${meta}</p>` : ''}
    </div></a></article>`;
}
