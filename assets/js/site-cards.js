// ================================================================
// assets/js/site-cards.js — Story markup and dates
// Every story is a real link, so it works with the keyboard and in new tabs.
// ================================================================

import { _reg }                          from '/assets/js/site-state.js';
import { stripTags, toArabicDigits, toWesternDigits } from '/modules/helpers.js';
import { escHtml }                       from '/modules/sanitize.js';

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
                'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const _day = (y, m, d) => (y > 1999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)
  ? { key: y * 10000 + m * 100 + d, y, m, d } : null;
const _fromDate = t => _day(t.getFullYear(), t.getMonth() + 1, t.getDate());

/** The day a story belongs to. Falls back to its id, which is a timestamp. */
export function storyDay(n) {
  const p = toWesternDigits(n.date || '').split(/[^0-9]+/).filter(Boolean).map(Number);
  const parsed = p.length >= 3 ? (p[0] > 999 ? _day(p[0], p[1], p[2]) : _day(p[2], p[1], p[0])) : null;
  if (parsed) return parsed;
  const id = Number(n.id);
  return id > 1e12 ? _fromDate(new Date(id)) : null;
}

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
const _fullDate = day => day ? `${toArabicDigits(day.d)} ${MONTHS[day.m - 1]} ${toArabicDigits(day.y)}` : '';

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

/** Section name and time, for the latest news. */
export const latestMeta = n => `<p class="story-cat">${n.priority === 'عاجل' ? '<b class="urgent">عاجل</b>' : ''}` +
  `<span class="cat">${escHtml(n.cat || '')}</span><span class="ago">${escHtml(agoLabel(n))}</span></p>`;

/** Attributes that make a link open a story (handled once, in site-ui.js). */
export const storyLink = n => `href="${escHtml(articleUrl(n.id))}" data-open="${escHtml(n.id)}"`;

/** Every article has its own address. Old #article-… links still open. */
export const articleUrl = id => `/article/${encodeURIComponent(id)}`;
export const articleIdFromUrl = () => decodeURIComponent(
  (location.pathname.match(/^\/article\/([\w-]+)\/?$/) || location.hash.match(/^#article-([\w-]+)/) || [])[1] || '');

/**
 * One story. Without a photo it is set in type, never with a stand-in picture.
 * @param {Object} n
 * @param {string} variant — CSS modifier: a (large), b (row), g (grid), r (latest news, with the time)
 */
export function storyCard(n, variant = 'g', { date = false } = {}) {
  _reg(n);
  const img     = n.thumbnail;
  const excerpt = img && variant !== 'a' ? '' : stripTags(n.excerpt || '');
  const when    = date && n.showDate !== false ? dayLabel(storyDay(n)) : '';
  return `<article class="story story-${variant}${img ? '' : ' no-photo'}"><a ${storyLink(n)}>
    ${img ? `<img src="${escHtml(n.thumbnail)}" alt="" loading="lazy" decoding="async">` : ''}
    <div class="story-text">
      ${variant === 'r' ? latestMeta(n) : `<p class="story-cat">${n.priority === 'عاجل' ? '<b class="urgent">عاجل</b>' : ''}${escHtml(n.cat || '')}</p>`}
      <h3>${escHtml(n.title)}</h3>
      ${excerpt ? `<p class="story-excerpt">${escHtml(excerpt)}</p>` : ''}
      ${when ? `<p class="story-date">${escHtml(when)}</p>` : ''}
    </div></a></article>`;
}

/** One line of the "more news" list: photo, title and full date. */
export function storyRow(n) {
  _reg(n);
  const when = n.showDate === false ? '' : _fullDate(storyDay(n));
  return `<article class="story story-row"><a ${storyLink(n)}>
    ${n.thumbnail ? `<img src="${escHtml(n.thumbnail)}" alt="" loading="lazy" decoding="async">`
                  : `<span class="row-tile" aria-hidden="true">${escHtml(n.cat || '')}</span>`}
    <div class="story-text">
      <h3>${n.priority === 'عاجل' ? '<b class="urgent">عاجل</b>' : ''}${escHtml(n.title)}</h3>
      ${when ? `<p class="story-date"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5h4"/></svg>${escHtml(when)}</p>` : ''}
    </div></a></article>`;
}
