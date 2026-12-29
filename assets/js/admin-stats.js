// ================================================================
// assets/js/admin-stats.js — «إحصائيات المحتوى»: visitors, live.
// Every number comes from the counters in modules/stats.js and from the
// read counts in views/. Nothing is estimated.
// ================================================================

import { db }                 from '/modules/firebase.js';
import { escHtml, safeUrl }   from '/modules/sanitize.js';
import { statsDay, dayToDate, DEVICES, SOURCES, ONLINE_MS } from '/modules/stats.js';
import { collection, doc, query, where, orderBy, limit, documentId, getDocs, onSnapshot, writeBatch,
         getAggregateFromServer, sum, Timestamp }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const $ = id => document.getElementById(id);
const num  = v => (Number(v) || 0).toLocaleString('en');
const text = (id, v) => { const el = $(id); if (el) el.textContent = v; };
const DATE = new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const FULL = new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

let _host = { news: () => [], allowed: () => false };
let _reads = {};                       // story → all reads
let _days = new Map(), _online = [];   // day → totals; visits active lately
let _storyDays = [], _period = 7, _loaded = 0, _stops = [], _run = 0;

export function initVisitStats(host) { _host = host; }

// ── Reads of each story (also shown in the news table) ────────────
// Kept in this browser for half an hour, since reading them costs one database read a story.
const READS = 'atq_reads', READS_MS = 30 * 60e3, DAYS = 'atq_story_days';
const _kept = key => { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } };
const _keep = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch (_) { /* read again next time */ } };
let _asking = null;
/** The panel and its statistics page both ask on opening: one reading serves both. */
export function loadReadCounts() {
  _asking ??= _readCounts().finally(() => { _asking = null; });
  return _asking;
}
async function _readCounts() {
  const kept = _kept(READS), age = Date.now() - kept?.at;
  if (age >= 0 && age < READS_MS) { _reads = kept.reads; return; }
  try {
    const snap = await getDocs(collection(db, 'views'));
    _reads = Object.fromEntries(snap.docs.map(d => [d.id, Number(d.data().count) || 0]));
    _keep(READS, { at: Date.now(), reads: _reads });
  } catch (e) { console.warn('[Stats] reads:', e); }
}
export const readCount = id => _reads[id] || 0;
export const readCounts = () => _reads;

// ── Loading ───────────────────────────────────────────────────────
export function stopVisitStats() { _run++; _stops.forEach(f => f()); _stops = []; }

export async function loadVisitStats() {
  if (!$('page-analytics')?.classList.contains('active') || !_host.allowed()) return;
  if (_stops.length) return _draw(); // already live
  const run = ++_run, today = statsDay();
  const fail = e => {
    console.warn('[Stats]', e);
    if (run !== _run) return;
    $('vs-error').hidden = false;
    text('vs-error', 'تعذّر تحميل إحصائيات الزوار. تحقق من اتصالك ثم أعد تحميل الصفحة.');
  };
  $('vs-error').hidden = true;
  // Live: yesterday's and today's totals, and who is here now
  _stops.push(
    onSnapshot(query(collection(db, 'stats'), where(documentId(), '>=', String(today - 1))), snap => {
      snap.docs.forEach(d => _days.set(Number(d.id), d.data()));
      _draw(); _totals(run);
    }, fail),
    onSnapshot(query(collection(db, 'online'), where('at', '>', Timestamp.fromMillis(Date.now() - ONLINE_MS))), snap => {
      _online = snap.docs.map(d => ({ at: d.data().at?.toMillis() || Date.now(), story: d.data().story }));
      _drawOnline();
    }, fail));
  const timer = setInterval(_drawOnline, 20e3); // people leave without a word
  _stops.push(() => clearInterval(timer));
  try {
    await Promise.all([loadReadCounts(), _loadPeriod(run)]);
    const first = await getDocs(query(collection(db, 'stats'), orderBy(documentId()), limit(1)));
    if (run !== _run) return;
    text('vs-since', first.empty ? 'لم تُسجَّل زيارات بعد' : `بدأ عدّ الزيارات في ${FULL.format(dayToDate(Number(first.docs[0].id)))}`);
    _draw();
    _clearOld();
  } catch (e) { fail(e); }
}

async function _loadPeriod(run) {
  const from = statsDay() - _period + 1;
  if (_loaded < _period) {
    const snap = await getDocs(query(collection(db, 'stats'), where(documentId(), '>=', String(from))));
    if (run !== _run) return;
    snap.docs.forEach(d => _days.set(Number(d.id), d.data()));
  }
  // Days that ended do not change: only those since the last look are read again
  const kept = _kept(DAYS), today = statsDay(), use = kept && kept.from <= from && kept.upto <= today;
  const since = use ? kept.upto - 1 : from; // a day more, for the minute around midnight
  const reads = await getDocs(query(collection(db, 'stats_reads'), where('day', '>=', since)));
  if (run !== _run) return;
  _loaded = Math.max(_loaded, _period);
  _storyDays = [...(use ? kept.rows.filter(r => r.day < since) : []),
    ...reads.docs.map(d => ({ story: d.id.split('_')[1], day: d.data().day, count: d.data().count }))];
  const first = Math.max(use ? kept.from : from, today - 90);
  _keep(DAYS, { from: first, upto: today, rows: _storyDays.filter(r => r.day >= first) });
}

let _totalsTimer;
function _totals(run) {
  clearTimeout(_totalsTimer);
  _totalsTimer = setTimeout(async () => {
    try {
      // One field per request: adding up two at once needs an index in the live database.
      const total = async f => (await getAggregateFromServer(collection(db, 'stats'), { n: sum(f) })).data().n;
      const [visits, views] = await Promise.all([total('visits'), total('views')]);
      if (run !== _run) return;
      text('vs-visits-total', num(visits)); text('vs-views-total', num(views));
    } catch (e) { console.warn('[Stats] totals:', e); }
  }, 400);
}

/** Visits that ended over a day ago are no longer needed. */
async function _clearOld() {
  try {
    const old = await getDocs(query(collection(db, 'online'), where('at', '<', Timestamp.fromMillis(Date.now() - 864e5)), limit(300)));
    if (old.empty) return;
    const batch = writeBatch(db);
    old.docs.forEach(d => batch.delete(doc(db, 'online', d.id)));
    await batch.commit();
  } catch (e) { console.warn('[Stats] clean-up:', e); }
}

window.setStatsPeriod = async days => {
  _period = days;
  _draw();
  const run = _run;
  try { await _loadPeriod(run); } catch (e) { console.warn('[Stats] period:', e); }
  if (run === _run) _draw();
};

// ── Drawing ───────────────────────────────────────────────────────
const _empty = t => `<p class="stats-empty">${t}</p>`;

function _bars(rows, unit) {
  const all = rows.reduce((s, r) => s + r[1], 0);
  if (!all) return _empty('لا توجد بيانات في هذه الفترة بعد.');
  const max = Math.max(...rows.map(r => r[1]));
  return `<ul class="stats-bars">${rows.filter(r => r[1]).map(([name, n]) =>
    `<li title="${escHtml(name)}: ${num(n)} ${unit}"><span>${escHtml(name)}</span><b>${num(n)} <small>${Math.round(n / all * 100)}%</small></b><i style="inline-size:${n / max * 100}%"></i></li>`).join('')}</ul>`;
}

function _story(id) { return _host.news().find(n => String(n.id) === String(id)); }
const _link = n => `<a href="${escHtml(safeUrl(`/article/${n.id}`) || `/article/${encodeURIComponent(n.id)}`)}" target="_blank" rel="noopener">${escHtml(n.title)}</a>`;

function _draw() {
  const today = statsDay(), day = d => _days.get(d) || {};
  const t = day(today), y = day(today - 1);
  text('vs-visits-today', num(t.visits)); text('vs-visitors-today', num(t.visitors)); text('vs-views-today', num(t.views));
  text('vs-visits-yesterday', `أمس: ${num(y.visits)}`);
  text('vs-depth', t.visits ? `${(t.views / t.visits).toFixed(1)} صفحة في كل زيارة` : '');
  text('vs-reads-total', num(Object.values(_reads).reduce((a, b) => a + b, 0)));
  document.querySelectorAll('.stats-filter button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.days) === _period)));

  const days = Array.from({ length: _period }, (_, i) => today - _period + 1 + i);
  const total = k => days.reduce((s, d) => s + (day(d)[k] || 0), 0);
  text('vs-period-sum', `${num(total('visits'))} زيارة و${num(total('views'))} صفحة`);
  const max = Math.max(...days.map(d => day(d).visits || 0));
  const step = Math.ceil(_period / 7);
  $('vs-chart').innerHTML = !max ? _empty('لا توجد زيارات في هذه الفترة بعد. سيظهر الرسم مع أول زيارة.') : `<div class="visits-chart" role="img" aria-label="الزيارات في كل يوم، أعلى يوم ${num(max)} زيارة">
    <span class="visits-max">${num(max)}</span>
    ${days.map((d, i) => { const v = day(d), n = v.visits || 0, label = (days.length - 1 - i) % step === 0;
      return `<div class="visits-day" tabindex="0"><i style="block-size:${n / max * 100}%"></i>${label ? `<span>${DATE.format(dayToDate(d))}</span>` : ''}
        <em>${FULL.format(dayToDate(d))}<br><strong>${num(n)}</strong> زيارة<br>${num(v.visitors)} زائر، ${num(v.views)} صفحة</em></div>`; }).join('')}
  </div>`;
  $('vs-table').innerHTML = `<table><thead><tr><th>اليوم</th><th>الزيارات</th><th>الزوار</th><th>الصفحات</th></tr></thead><tbody>${
    [...days].reverse().map(d => `<tr><td>${FULL.format(dayToDate(d))}</td><td>${num(day(d).visits)}</td><td>${num(day(d).visitors)}</td><td>${num(day(d).views)}</td></tr>`).join('')}</tbody></table>`;

  const inPeriod = {};
  _storyDays.filter(r => r.day >= days[0]).forEach(r => { inPeriod[r.story] = (inPeriod[r.story] || 0) + r.count; });
  const ids = [...new Set([...Object.keys(inPeriod), ...Object.keys(_reads)])];
  const top = ids.map(id => ({ n: _story(id), now: inPeriod[id] || 0, all: Math.max(_reads[id] || 0, inPeriod[id] || 0) }))
    .filter(r => r.n).sort((a, b) => b.now - a.now || b.all - a.all).slice(0, 10);
  $('vs-top').innerHTML = top.length ? `<table><thead><tr><th>#</th><th>الخبر</th><th>القسم</th><th>في الفترة</th><th>الإجمالي</th></tr></thead><tbody>${
    top.map((r, i) => `<tr><td>${i + 1}</td><td class="td-title">${_link(r.n)}</td><td>${escHtml(r.n.cat)}</td><td>${num(r.now)}</td><td>${num(r.all)}</td></tr>`).join('')}</tbody></table>`
    : _empty('لم تُقرأ أخبار بعد.');

  $('vs-sources').innerHTML = _bars(SOURCES.map(([k, name]) => [name, total(k)]).sort((a, b) => b[1] - a[1]), 'زيارة');
  $('vs-devices').innerHTML = _bars(DEVICES.map(([k, name]) => [name, total(k)]).sort((a, b) => b[1] - a[1]), 'زيارة');
  const cats = {};
  Object.entries(inPeriod).forEach(([id, n]) => { const c = _story(id)?.cat; if (c) cats[c] = (cats[c] || 0) + n; });
  $('vs-cats').innerHTML = _bars(Object.entries(cats).sort((a, b) => b[1] - a[1]), 'قراءة');
  _drawOnline();
}

function _drawOnline() {
  const here = _online.filter(v => Date.now() - v.at < ONLINE_MS), pages = {};
  text('vs-online', num(here.length));
  here.forEach(v => { pages[v.story] = (pages[v.story] || 0) + 1; });
  $('vs-now').innerHTML = here.length ? `<ul class="stats-now">${Object.entries(pages).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => {
    const s = id && _story(id);
    return `<li><span>${s ? _link(s) : 'الرئيسية وبقية الصفحات'}</span><b>${num(n)}</b></li>`;
  }).join('')}</ul>` : _empty('لا يوجد متصلون الآن.');
}
