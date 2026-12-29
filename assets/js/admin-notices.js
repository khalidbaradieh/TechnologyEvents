// ================================================================
// assets/js/admin-notices.js — The bell beside «داكن» in the panel.
// Says which dates are over and have left the site's side lists.
// Worked out from the lists themselves, so nothing more is stored;
// this browser only remembers which notices were read.
// ================================================================

import { escHtml } from '/modules/sanitize.js';
import { sideLists, isOver, eventDays } from '/modules/side-lists.js';

const $ = id => document.getElementById(id), KEY = 'atq_notices_read', DAY = 864e5;
let _read = () => ({});

const _seen = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) { return []; } };
const _day  = ms => new Intl.DateTimeFormat('ar-EG', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ms);

/** The dates that are over, the latest first. `left` is the day after the last one: when it left the list. */
const _notices = () => sideLists(_read()).flatMap(l => l.source !== 'events' ? [] : l.events
  .filter(e => e.title && isOver(e))
  .map(e => ({ id: [l.id, e.date, e.end, e.title].join('|'), title: e.title, days: eventDays(e), list: l.name, left: Date.parse(e.end || e.date) + DAY })))
  .sort((a, b) => b.left - a.left);

export function renderNotices() {
  const all = _notices(), seen = _seen(), news = all.filter(n => !seen.includes(n.id)).length;
  $('notices-count').textContent = news ? new Intl.NumberFormat('ar-EG').format(news) : '';
  $('notices-btn').setAttribute('aria-label', news ? `الإشعارات، الجديد منها ${news}` : 'الإشعارات');
  $('notices-list').innerHTML = all.length ? all.map(n => `<li${seen.includes(n.id) ? '' : ' class="is-new"'}>
    <strong>انتهى موعد «${escHtml(n.title)}» وأُزيل من قائمة «${escHtml(n.list)}»</strong>
    <span>كان في ${escHtml(n.days)}. أُزيل في ${_day(n.left)}</span>
  </li>`).join('') : '<li>لا توجد إشعارات. سيصلك إشعار هنا عندما ينتهي موعد ويُزال من القائمة.</li>';
  $('notices-open').hidden = !all.length;
}

export function initNotices(read) {
  _read = read;
  const box = $('notices'), btn = $('notices-btn');
  box.addEventListener('toggle', e => {
    const open = e.newState === 'open';
    btn.setAttribute('aria-expanded', open);
    // What was new stays marked while the list is open, and counts as read once it closes.
    if (!open) { try { localStorage.setItem(KEY, JSON.stringify(_notices().map(n => n.id))); } catch (_) {} renderNotices(); }
  });
  box.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open') return;
    renderNotices();
    const at = btn.getBoundingClientRect();
    box.style.top = `${at.bottom + 8}px`;
    box.style.left = `${Math.max(12, at.left)}px`;
  });
  $('notices-open').addEventListener('click', () => { box.hidePopover(); window.openPage('custom-sections'); });
  // A panel left open past midnight finds out too.
  const check = () => { if (!document.hidden && !box.matches(':popover-open')) renderNotices(); };
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5 * 60000);
  renderNotices();
}
