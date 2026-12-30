// ================================================================
// assets/js/admin-notices.js — The bell beside «داكن» in the panel.
// Only what needs this member to act, within their permissions:
//   · stories waiting for their review or approval, or sent back to them
//   · articles readers sent, unread inbox messages
//   · dates that are over and have left the site's side lists
// Worked out from what the panel already has, so nothing more is stored;
// this browser only remembers which notices were read.
// ================================================================

import { escHtml } from '/modules/sanitize.js';
import { sideLists, isOver, eventDays } from '/modules/side-lists.js';
import { waitsForMe } from '/assets/js/admin-workflow.js';

const $ = id => document.getElementById(id), KEY = 'atq_notices_read', DAY = 864e5;
const num = n => new Intl.NumberFormat('ar-EG').format(n);
const _day = ms => new Intl.DateTimeFormat('ar-EG', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ms);
const _when = ms => ms ? new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(ms) : '';
/** A Firestore time, an ISO text or a number, as milliseconds. */
const ms = v => v?.toMillis?.() ?? (typeof v === 'number' ? v : Date.parse(v || '') || 0);

/**
 * host: { site(), can(perm), stories(), cats(), submissions(), inbox(),
 *         openStory(id), openPage(id), queueTab(tab) }
 */
let _host = null, _shown = [];

const _seen = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) { return []; } };

const WAITS = {
  'مقدم':        'ينتظر مراجعتك',
  'قيد المراجعة': 'ينتظر مراجعتك',
  'تمت المراجعة': 'رُوجع وينتظر اعتمادك',
  'يحتاج تعديل':  'أُعيد إليك لتعدّله',
};
function _stories() {
  const cats = _host.cats();
  return _host.stories().filter(n => n?.title && (!cats || cats.includes(n.cat)) && waitsForMe(n)).map(n => {
    const step = (n.audit || []).find(e => e.to), at = ms(step?.ts) || Number(n.id) || 0;
    return { id: `wait|${n.id}|${n.status}|${at}`, at, open: () => _host.openStory(n.id),
      title: `«${n.title}» ${WAITS[n.status] || 'ينتظرك'}`,
      detail: [n.cat, step?.who && `من ${step.who}`, _when(at)].filter(Boolean).join('، ') };
  });
}

function _readers() {
  const out = [];
  for (const s of _host.submissions()) {
    out.push({ id: `sub|${s.id}`, at: ms(s.at), open: () => { _host.openPage('approval-queue'); _host.queueTab('readers'); },
      title: `مقالة جديدة من القارئ ${s.name || ''}: «${s.title || ''}»`, detail: [s.cat, _when(ms(s.at))].filter(Boolean).join('، ') });
  }
  const inbox = _host.inbox();
  if (inbox.length) {
    const newest = inbox.reduce((a, b) => ms(b.createdAt) > ms(a.createdAt) ? b : a);
    out.push({ id: `inbox|${inbox.map(m => m.id).sort().join(',')}`, at: ms(newest.createdAt), open: () => _host.openPage('inbox'),
      title: inbox.length === 1 ? `رسالة جديدة من ${newest.name || 'زائر'} في صندوق الرسائل` : `رسائل جديدة في صندوق الرسائل: ${num(inbox.length)}`,
      detail: [newest.subject && `«${newest.subject}»`, _when(ms(newest.createdAt))].filter(Boolean).join('، ') });
  }
  return out;
}

/** The dates that are over. `left` is the day after the last one: when it left the list. */
function _dates() {
  if (!_host.can('manage_sections')) return [];
  return sideLists(_host.site()).flatMap(l => l.source !== 'events' ? [] : l.events
    .filter(e => e.title && isOver(e))
    .map(e => {
      const left = Date.parse(e.end || e.date) + DAY;
      return { id: [l.id, e.date, e.end, e.title].join('|'), at: left, open: () => { _host.openPage('custom-sections'); window.showHomePart('side'); },
        title: `انتهى موعد «${e.title}» وأُزيل من قائمة «${l.name}»`, detail: `كان في ${eventDays(e)}. أُزيل في ${_day(left)}` };
    }));
}

const _notices = () => [..._stories(), ..._readers(), ..._dates()].sort((a, b) => b.at - a.at);

export function renderNotices() {
  if (!_host || !$('notices-list')) return;
  if ($('notices').matches(':popover-open')) return; // the list does not move under the mouse
  _shown = _notices();
  const seen = _seen(), fresh = _shown.filter(n => !seen.includes(n.id)).length;
  $('notices-count').textContent = fresh ? num(fresh) : '';
  $('notices-btn').setAttribute('aria-label', fresh ? `الإشعارات، الجديد منها ${fresh}` : 'الإشعارات');
  $('notices-list').innerHTML = _shown.length ? _shown.map((n, i) => `<li${seen.includes(n.id) ? '' : ' class="is-new"'}>
    <button type="button" data-notice="${i}"><strong>${escHtml(n.title)}</strong><span>${escHtml(n.detail)}</span></button>
  </li>`).join('') : '<li>لا توجد إشعارات. يصلك هنا ما ينتظرك من أخبار ومقالات قراء ورسائل.</li>';
}

export function initNotices(host) {
  _host = host;
  const box = $('notices'), btn = $('notices-btn');
  box.addEventListener('toggle', e => {
    const open = e.newState === 'open';
    btn.setAttribute('aria-expanded', open);
    // What was new stays marked while the list is open, and counts as read once it closes.
    if (!open) { try { localStorage.setItem(KEY, JSON.stringify(_shown.map(n => n.id))); } catch (_) {} renderNotices(); }
  });
  box.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open') return;
    renderNotices();
    const at = btn.getBoundingClientRect();
    box.style.top = `${at.bottom + 8}px`;
    box.style.left = `${Math.max(12, at.left)}px`;
  });
  $('notices-list').addEventListener('click', e => {
    const n = _shown[e.target.closest('[data-notice]')?.dataset.notice];
    if (!n) return;
    box.hidePopover();
    n.open();
  });
  // A panel left open past midnight finds out too.
  const check = () => { if (!document.hidden) renderNotices(); };
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5 * 60000);
  renderNotices();
}
