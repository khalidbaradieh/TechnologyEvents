// ================================================================
// assets/js/site-stats.js — Counts visits. See modules/stats.js.
//   visit:   activity without a 30-minute break
//   visitor: one browser, once a day
//   view:    each page or story opened
// Panel members, robots and automated browsers are not counted.
// ================================================================

import { db }                                from '/modules/firebase.js';
import { lsGet, lsSet, jsonParse }           from '/modules/helpers.js';
import { statsDay, PING_MS }                 from '/modules/stats.js';
import { doc, setDoc, increment, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const KEY = 'atq_visit', BREAK_MS = 30 * 60e3;
const OWN = /(^|\.)(scitech-news|technology-events)[^.]*\.vercel\.app$/;

export const isCounted = () => !navigator.webdriver
  && !/bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit/i.test(navigator.userAgent)
  && !lsGet('atq_staff') && !lsGet('atq_rbac_user');

function _device() {
  const ua = navigator.userAgent;
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) || (/Android/.test(ua) && !/Mobile/.test(ua))) return 'tablet';
  return /Mobi|iPhone|Android/i.test(ua) ? 'phone' : 'desktop';
}
function _source() {
  let host = '';
  try { host = new URL(document.referrer).hostname; } catch (_) { return 'direct'; }
  if (host === location.hostname || OWN.test(host)) return 'direct';
  if (/(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|startpage|brave)\./.test(host)) return 'search';
  if (/(^|\.)(facebook|fb|instagram|twitter|x|t|linkedin|lnkd|whatsapp|telegram|youtube|tiktok|reddit|snapchat|threads|pinterest)\.(com|co|me|in|net|org)$/.test(host)) return 'social';
  return 'other';
}
const _newId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => 'abcdefghijklmnopqrstuvwxyz012345'[b % 32]).join('');
const _story = () => location.pathname.match(/^\/article\/(\d{1,16})$/)?.[1] || '';

const _write = (path, data) => setDoc(doc(db, ...path), data, { merge: true }).catch(() => { /* reading matters more than counting */ });

let _visit = null, _lastPath = null, _lastPing = 0, _lastTouch = Date.now();

function _ping() {
  _lastPing = Date.now();
  _visit.at = _lastPing;
  lsSet(KEY, JSON.stringify(_visit));
  setDoc(doc(db, 'online', _visit.id), { at: serverTimestamp(), story: _story() }).catch(() => { /* same */ });
}

/** Call after the address changes. The same page twice in a row counts once. */
export function trackPage() {
  if (!isCounted() || location.pathname === _lastPath) return;
  if (document.visibilityState !== 'visible') return; // counted when the reader looks at it
  _lastPath = location.pathname;
  const now = Date.now(), day = statsDay(now), last = jsonParse(lsGet(KEY), null);
  const add = { views: increment(1) };
  const newVisitor = last?.day !== day;
  if (newVisitor || now - last.at > BREAK_MS) {
    Object.assign(add, { visits: increment(1), [_device()]: increment(1), [_source()]: increment(1) });
    if (newVisitor) add.visitors = increment(1);
    _visit = { id: _newId(), day, at: now };
  } else _visit = last;
  _write(['stats', String(day)], add);
  _ping();
}

/** One read of a story today. */
export function trackRead(id) {
  if (!/^\d{1,16}$/.test(String(id))) return;
  const day = statsDay();
  _write(['stats_reads', `${day}_${id}`], { day, count: increment(1) });
}

for (const e of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(e, () => { _lastTouch = Date.now(); }, { passive: true, capture: true });
function _alive() {
  if (document.visibilityState !== 'visible' || !isCounted()) return;
  if (!_visit) return trackPage();
  const now = Date.now();
  if (now - _visit.at > BREAK_MS) { _lastPath = null; _lastTouch = now; return trackPage(); } // back after a break: a new visit
  if (now - _lastPing >= PING_MS - 1000 && now - _lastTouch < BREAK_MS) _ping();
}
setInterval(_alive, PING_MS);
document.addEventListener('visibilitychange', _alive);
addEventListener('popstate', () => setTimeout(trackPage, 0));
trackPage();
