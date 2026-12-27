// ================================================================
// assets/js/site-cards.js — Story markup and grouping by day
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
export const storyLink = n => `href="#article-${escHtml(n.id)}" data-open="${escHtml(n.id)}"`;

/**
 * One story. Without a photo it is set in type, never with a stand-in picture.
 * @param {Object} n
 * @param {string} variant — CSS modifier: a (large), b (row), c (half), t (type only), g (grid), r (latest news, with the time)
 */
export function storyCard(n, variant = 'g', { photo = true, date = false } = {}) {
  _reg(n);
  const img     = photo && n.thumbnail;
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

const _rank = n => (n.priority === 'مميز' || n.alsoFeatured ? 2 : 0) + (n.trending || n.alsoTrending ? 1 : 0);

/** Group stories into days, newest day first. */
export function groupByDay(list) {
  const days = new Map();
  list.forEach(n => {
    const day = storyDay(n), key = day ? day.key : 0;
    if (!days.has(key)) days.set(key, { day, key, items: [] });
    days.get(key).items.push(n);
  });
  return [...days.values()].sort((a, b) => b.key - a.key).map(g => {
    g.items.sort((a, b) => _rank(b) - _rank(a) || Number(b.id || 0) - Number(a.id || 0));
    return g;
  });
}

/** One day: a large photo story, a short column beside it, then the rest. */
export function dayHtml({ day, items }) {
  const label  = dayLabel(day);
  const photos = items.filter(n => n.thumbnail);
  const texts  = items.filter(n => !n.thumbnail);
  let body = '';
  if (photos.length) {
    const lead = photos.shift();
    const side = photos.splice(0, 3);
    while (side.length < 3 && texts.length) side.push(texts.shift());
    // An odd photo left over reads better in the type list than alone in half a row.
    if (photos.length % 2) texts.unshift(photos.pop());
    body += `<div class="day-top${side.length ? '' : ' alone'}">${storyCard(lead, 'a')}` +
            (side.length ? `<div class="day-side">${side.map(n => storyCard(n, 'b')).join('')}</div>` : '') + '</div>';
    if (photos.length) body += `<div class="day-pair">${photos.map(n => storyCard(n, 'c')).join('')}</div>`;
  }
  if (texts.length) {
    const cols = texts.length % 3 === 0 ? 3 : texts.length % 2 === 0 ? 2 : texts.length === 1 ? 1 : 3;
    body += `<div class="day-type cols-${cols}">${texts.map(n => storyCard(n, 't', { photo: false })).join('')}</div>`;
  }
  return `<section class="day"><h2 class="day-title">${escHtml(label)}</h2>${body}</section>`;
}
