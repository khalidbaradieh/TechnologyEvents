// ================================================================
// assets/js/admin-workflow.js — The way of a story, in one place:
// its statuses, who may move it from one to another, the buttons for
// that, and its history. «إدارة الأخبار», «قائمة الاعتماد», the story
// form and «سجل المقال» all read from here, so they always agree.
//
//   مسودة → مقدم → قيد المراجعة → معتمد → منشور (or مجدول → منشور)
//             ↳ يحتاج تعديل → مقدم      ↳ مرفوض      منشور → مؤرشف
//   A reviewer who cannot approve ends with «تمت المراجعة», and an approver decides.
//
// story.reviewer = { uid, name, by, at, done }: a story can be assigned to a member
// («إسناد»). Until that review is done only they, and members of a higher role, change it.
//
// Permissions are the ones firestore.rules checks (statusAllowed).
// Every event: { action, who, role, ts, from, to, note, when, changed, reviewer, before }
// ================================================================

import { escHtml, toNum, safeUrl, cleanHtml } from '/modules/sanitize.js';
import { defaultPhoto } from '/modules/photos.js';

const tint = c => `color-mix(in srgb,${c} 13%,transparent)`;
/** label: the badge. by: who brought it here. next: what it means, shown in the form and the history. */
export const STATUS = {
  'مسودة':        { label: 'مسودة',              color: 'var(--text-dim)', by: 'الإنشاء',  next: 'ليس على الموقع. يكمله كاتبه ثم يقدّمه أو ينشره.' },
  'مقدم':         { label: 'مقدم للمراجعة',      color: 'var(--orange)',   by: 'التقديم',  next: 'ليس على الموقع. ينتظر من يراجعه في قائمة الاعتماد.' },
  'قيد المراجعة': { label: 'قيد المراجعة',       color: 'var(--accent)',   by: 'المراجعة', next: 'ليس على الموقع. ينتظر القرار في قائمة الاعتماد.' },
  'تمت المراجعة': { label: 'روجع، ينتظر الاعتماد', color: 'var(--purple)', by: 'المراجعة', next: 'ليس على الموقع. أنهى المراجع عمله، وينتظر من يعتمده.' },
  'يحتاج تعديل':  { label: 'يحتاج تعديل',        color: 'var(--red)',      by: 'الإرجاع',  next: 'ليس على الموقع. عاد إلى الكاتب مع الملاحظات ليعدّله ويقدّمه من جديد.' },
  'معتمد':        { label: 'معتمد، ينتظر النشر', color: 'var(--purple)',   by: 'الاعتماد', next: 'ليس على الموقع بعد. يظهر عندما تنشره أو تجدوله.' },
  'مجدول':        { label: 'مجدول',              color: 'var(--accent)',   by: 'الجدولة',  next: 'ليس على الموقع بعد. يُنشر وحده في موعده.' },
  'منشور':        { label: 'منشور',              color: 'var(--green)',    by: 'النشر',    next: 'على الموقع، وفي القوائم المحددة له.', live: true },
  'مرفوض':        { label: 'مرفوض',              color: 'var(--red)',      by: 'الرفض',    next: 'ليس على الموقع. يمكن إعادته للمراجعة.' },
  'مؤرشف':        { label: 'مؤرشف',              color: 'var(--text-dim)', by: 'الأرشفة',  next: 'ليس على الموقع. يمكن استعادته من تبويب «مؤرشف».' },
};
export const PENDING = ['تمت المراجعة', 'مقدم', 'قيد المراجعة', 'يحتاج تعديل'];
export const REVIEWING = ['مقدم', 'قيد المراجعة', 'تمت المراجعة'];
const APPROVED = ['معتمد', 'مجدول', 'منشور'];

// Where a story can go from each status. '' = a new story.
const MOVES = {
  '':             ['مسودة', 'مقدم', 'معتمد', 'مجدول', 'منشور'],
  'مسودة':        ['مقدم', 'منشور', 'معتمد', 'مجدول', 'مؤرشف'],
  'مقدم':         ['قيد المراجعة', 'تمت المراجعة', 'معتمد', 'منشور', 'مجدول', 'يحتاج تعديل', 'مرفوض'],
  'قيد المراجعة': ['تمت المراجعة', 'معتمد', 'منشور', 'مجدول', 'يحتاج تعديل', 'مرفوض'],
  'تمت المراجعة': ['معتمد', 'منشور', 'مجدول', 'قيد المراجعة', 'يحتاج تعديل', 'مرفوض'],
  'يحتاج تعديل':  ['مقدم', 'مرفوض'],
  'معتمد':        ['منشور', 'مجدول', 'قيد المراجعة', 'مؤرشف'],
  'مجدول':        ['منشور', 'معتمد'],
  'منشور':        ['معتمد', 'مؤرشف'],
  'مرفوض':        ['قيد المراجعة', 'مؤرشف'],
  'مؤرشف':        ['معتمد'],
};
// Offered in the form only, so the lists show just the usual next steps.
const IN_FORM_ONLY = ['مسودة>معتمد', 'مسودة>مجدول', 'مسودة>مؤرشف', 'مقدم>مجدول', 'قيد المراجعة>مجدول', 'تمت المراجعة>مجدول', 'معتمد>مؤرشف', 'مرفوض>مؤرشف'];

const NAMES = {
  'مسودة': 'حفظ كمسودة', 'مقدم': 'تقديم للمراجعة', 'قيد المراجعة': 'بدء المراجعة', 'يحتاج تعديل': 'إرجاع للتعديل', 'معتمد': 'اعتماد',
  'مجدول': 'جدولة', 'منشور': 'نشر', 'مرفوض': 'رفض', 'تمت المراجعة': 'رفع للاعتماد', 'مؤرشف': 'أرشفة',
  'منشور>معتمد': 'إلغاء النشر', 'مجدول>معتمد': 'إلغاء الجدولة', 'مجدول>منشور': 'نشر الآن', 'مؤرشف>معتمد': 'استعادة',
  'معتمد>قيد المراجعة': 'إعادة للمراجعة', 'تمت المراجعة>قيد المراجعة': 'إعادة للمراجعة', 'مرفوض>قيد المراجعة': 'إعادة للمراجعة', 'يحتاج تعديل>مقدم': 'تقديم من جديد',
};
/** The same words on the button and in the history. */
export const moveName = (from, to) => NAMES[`${from}>${to}`] || NAMES[to] || to;

const ACTIONS = { 'مقدم': 'submit', 'قيد المراجعة': 'review', 'تمت المراجعة': 'reviewed', 'يحتاج تعديل': 'return', 'معتمد': 'approve', 'مجدول': 'schedule', 'منشور': 'publish', 'مرفوض': 'reject', 'مؤرشف': 'archive' };
const LEADS_TO = Object.fromEntries(Object.entries(ACTIONS).map(([to, action]) => [action, to]));

let _host = null;
/** host: { can(perm), me(), outranks(uid), reviewers(cat), update(id, fields), canEdit(story), isOwn(story), stories(), stamp(story, action, details), read(id), write(story), changed(story, from), toast } */
export function initWorkflow(host) { _host = host; }

// ── THE REVIEWER ──────────────────────────────────────────────────
/** The member a story is with now, if its review is not done. */
const _holder = n => n?.reviewer?.uid && !n.reviewer.done ? n.reviewer.uid : '';
export const isMyReview  = n => !!_holder(n) && _holder(n) === _host.me();
/** Another member has it, and this one's role is not higher. */
export const heldByOther = n => { const uid = _holder(n); return !!uid && uid !== _host.me() && !_host.outranks(uid); };
export const canReview   = () => _host.can('review_articles') || _host.can('approve_articles');
export const reviewerLine = n => n.reviewer?.uid ? `المراجع: ${escHtml(n.reviewer.name)}، أسنده ${escHtml(n.reviewer.by)}${n.reviewer.done ? '، انتهت مراجعته' : ''}` : '';
export const canAssign    = n => _host.can('assign_articles') && PENDING.includes(n.status);
export const assignButton = n => canAssign(n) ? `<button class="flow-btn" onclick="assignStory(${toNum(n.id)})">${n.reviewer?.uid ? 'تغيير المراجع' : 'إسناد'}</button>` : '';

/** Choose a reviewer. Gives { uid, name }, uid '' for nobody, or null when closed. */
export function chooseReviewer(story) {
  const people = _host.reviewers(story.cat), now = story.reviewer?.uid || '';
  if (!people.length) { _host.toast('لا يوجد عضو يراجع هذا القسم. أضف صلاحية «مراجعة المقالات» لعضو من صفحة الأدوار'); return Promise.resolve(null); }
  const box = document.getElementById('assign-dialog'), sel = box.querySelector('select');
  const load = uid => _host.stories().filter(x => _holder(x) === uid && PENDING.includes(x.status)).length;
  box.querySelector('.flow-story').textContent = story.title;
  sel.innerHTML = `<option value="">${now ? 'بلا مراجع (إلغاء الإسناد)' : 'اختر المراجع'}</option>` +
    people.map(p => `<option value="${escHtml(p.uid)}">${escHtml(p.name)} (${escHtml(p.role)})، لديه الآن: ${load(p.uid)}</option>`).join('');
  sel.value = people.some(p => p.uid === now) ? now : '';
  sel.required = !now;
  box.returnValue = '';
  box.showModal();
  return new Promise(done => box.addEventListener('close', () => {
    if (box.returnValue !== 'yes') return done(null);
    done({ uid: sel.value, name: people.find(p => p.uid === sel.value)?.name || '' });
  }, { once: true }));
}
/** Write the choice on the story, and in its history. */
export function applyReviewer(story, { uid, name }) {
  const before = story.reviewer?.name || '';
  story.reviewer = uid ? { uid, name, by: '', at: new Date().toISOString() } : null;
  _host.stamp(story, 'assign', { reviewer: name, before });
  if (uid) story.reviewer.by = story.audit[0].who;
  return story;
}
window.assignStory = async id => {
  const shown = _host.stories().find(x => x.id === id);
  if (!shown || _busy || !canAssign(shown)) return;
  const choice = await chooseReviewer(shown);
  if (!choice || (choice.uid === (shown.reviewer?.uid || '') && !shown.reviewer?.done)) return;
  _busy = true;
  try {
    const story = await _host.read(id);
    if (!story) { _host.toast('لم يعد هذا الخبر موجوداً. أعد تحميل الصفحة'); return; }
    if (!canAssign(story)) { _host.changed(story, story.status); _host.toast(`تغيّرت حالة الخبر إلى «${STATUS[story.status]?.label || story.status}»`); return; }
    applyReviewer(story, choice);
    // Only these two fields: a member who assigns may have no right to change the story itself
    if (!await _host.update(id, { reviewer: story.reviewer, audit: story.audit })) return;
    _host.changed(story, story.status);
    _host.toast(choice.uid ? `أُسند الخبر إلى ${choice.name}` : 'أُلغي الإسناد');
  } catch (e) {
    console.warn('[Workflow]', e);
    _host.toast('لم يُحفظ الإسناد. تحقق من اتصالك ثم حاول من جديد');
  } finally { _busy = false; }
};

// ── WHO MAY DO WHAT ───────────────────────────────────────────────
function _may(from, to) {
  const can = _host.can;
  if (from === 'منشور' && !can('publish_articles')) return false;
  if (from === 'مجدول' && !can('publish_articles') && !can('schedule_articles')) return false;
  if (from === 'تمت المراجعة' && !can('approve_articles')) return false;
  // Whoever publishes a story nobody approved is approving it too.
  const approved = can('approve_articles') || APPROVED.includes(from);
  switch (to) {
    case 'منشور': return approved && can('publish_articles');
    case 'مجدول': return approved && (can('publish_articles') || can('schedule_articles'));
    case 'معتمد': return can('approve_articles');
    case 'مؤرشف': return can('publish_articles');
    case 'مقدم': case 'مسودة': return true;
    case 'تمت المراجعة': return can('review_articles') && !can('approve_articles'); // who can approve, approves
    default:      return can('review_articles') || can('approve_articles');
  }
}
/** The statuses this member can give the story now. A reader has no account, so their article is not sent back. */
export function nextStatuses(story) {
  // A reader's article under review is not saved yet, so there is nothing to have edit rights on.
  if (story && _host.stories().some(x => x.id === story.id) && !_host.canEdit(story)) return [];
  const from = story?.status || '';
  return (MOVES[from] || []).filter(to => _may(from, to) && !(to === 'يحتاج تعديل' && story?.fromReader));
}

// ── CHANGING THE STATUS ───────────────────────────────────────────
/** Give the story its new status and write every step in its history. */
export function applyMove(story, from, to, { note = '', when = '', who, role } = {}) {
  story.status = to;
  delete story.scheduledPublished;
  // What the reviewer had written while working goes with the decision
  const draft = story.reviewDraft || '';
  if (to !== 'قيد المراجعة') delete story.reviewDraft;
  if (to === 'تمت المراجعة') note = note || draft;
  // The review is done with a decision. Sent back to the writer or to review, the story stays with its reviewer.
  if (story.reviewer) story.reviewer = { ...story.reviewer, done: !['مقدم', 'قيد المراجعة', 'يحتاج تعديل'].includes(to) };
  if (to === 'مجدول') story.scheduledAt = when; else if (from === 'مجدول') story.scheduledAt = '';
  if (['يحتاج تعديل', 'مرفوض', 'تمت المراجعة'].includes(to)) story.reviewNote = note; else if (APPROVED.includes(to)) story.reviewNote = '';
  // Publishing straight from the review is two steps: it was approved, then published.
  const steps = PENDING.includes(from) && ['منشور', 'مجدول'].includes(to) ? ['معتمد', to] : [to];
  for (const step of steps) {
    const approvedAgain = step === 'معتمد' && ['منشور', 'مجدول', 'مؤرشف'].includes(from);
    _host.stamp(story, approvedAgain ? 'status' : ACTIONS[step] || 'status', { from, to: step, ...(note && { note }), ...(step === 'مجدول' && { when }), ...(who && { who, role }) });
    from = step;
  }
  return story;
}

let _busy = false;
window.moveStory = async (id, to) => {
  const shown = _host.stories().find(x => x.id === id);
  if (!shown || _busy) return;
  if (!nextStatuses(shown).includes(to)) { _host.toast('ليس لديك صلاحية لهذه الخطوة'); return; }
  const from = shown.status, answer = await _ask(shown, from, to);
  if (!answer) return;
  _busy = true;
  try {
    // Another member may have decided meanwhile, so look at the saved story, not at the page.
    const story = await _host.read(id);
    if (!story) { _host.toast('لم يعد هذا الخبر موجوداً. أعد تحميل الصفحة'); return; }
    if (story.status === from && !nextStatuses(story).includes(to)) {
      _host.changed(story, from);
      _host.toast(story.reviewer?.name ? `أُسند هذا الخبر إلى ${story.reviewer.name}` : 'لم تعد هذه الخطوة متاحة لك');
      return;
    }
    if (story.status !== from) {
      _host.changed(story, from);
      _host.toast(`غيّر عضو آخر حالة هذا الخبر إلى «${STATUS[story.status]?.label || story.status}»`);
      return;
    }
    applyMove(story, from, to, answer);
    if (!await _host.write(story)) return;
    _host.changed(story, from);
    _host.toast(`${moveName(from, to)}: تم. ${STATUS[to].next}`);
  } catch (e) {
    console.warn('[Workflow]', e);
    _host.toast('لم تتغير الحالة. تحقق من اتصالك ثم حاول من جديد');
  } finally { _busy = false; }
};

/** Ask only when something is needed: a reason, a time, or a yes before a story leaves the site. */
function _ask(story, from, to) {
  const reason = ['يحتاج تعديل', 'مرفوض'].includes(to), time = to === 'مجدول', leaves = from === 'منشور';
  if (!reason && !time && !leaves) return Promise.resolve({});
  const box = document.getElementById('flow-dialog'), f = box.querySelector('form').elements, $ = q => box.querySelector(q);
  $('h3').textContent = moveName(from, to);
  $('.flow-story').textContent = story.title;
  $('.flow-text').textContent = leaves ? `يختفي الخبر من الموقع. ${to === 'مؤرشف' ? 'يمكنك استعادته لاحقاً من تبويب «مؤرشف».' : 'يبقى معتمداً، ويمكنك نشره من جديد متى شئت.'}` : '';
  $('.flow-note').hidden = !reason; $('.flow-when').hidden = !time;
  $('.flow-note span').textContent = to === 'مرفوض' ? 'سبب الرفض' : 'ما المطلوب تعديله؟';
  f.note.value = story.reviewDraft || ''; f.note.required = reason; f.when.required = time;
  const soon = new Date(Date.now() + 864e5); soon.setHours(9, 0, 0, 0);
  f.when.value = time ? toField(soon) : ''; f.when.min = toField(new Date());
  $('[value=yes]').textContent = moveName(from, to);
  box.returnValue = '';
  box.showModal();
  return new Promise(done => box.addEventListener('close', () =>
    done(box.returnValue !== 'yes' ? null : { note: f.note.value.trim(), when: time ? new Date(f.when.value).toISOString() : '' }), { once: true }));
}

// ── WHAT THE LISTS SHOW ───────────────────────────────────────────
// A time is kept as an exact moment, because the server's clock is in another time zone than yours.
export const whenText = iso => { const d = new Date(iso || NaN); return isNaN(d) ? '' : `${[d.getDate(), d.getMonth() + 1, d.getFullYear()].map(x => String(x).padStart(2, '0')).join('/')} ${d.toTimeString().slice(0, 5)}`; };
export const toField  = value => { const d = new Date(value || NaN); return isNaN(d) ? '' : new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
const time = iso => `<bdi dir="ltr">${escHtml(whenText(iso))}</bdi>`;

/** Only a published story has a filled badge, and it opens the story on the site. */
export function statusBadge(n) {
  const s = STATUS[n.status] || STATUS['مسودة'];
  return s.live
    ? `<a class="flow-badge is-live" href="/article/${toNum(n.id)}" target="_blank" rel="noopener" title="فتح الخبر على الموقع">${s.label} ↗</a>`
    : `<span class="flow-badge" style="color:${s.color};background:${tint(s.color)}">${escHtml(s.label)}</span>`;
}

const _to = ev => ev.to || LEADS_TO[ev.action];
/** Who brought the story to where it is now, and when. */
export function statusLine(n) {
  const ev = (n.audit || []).find(e => _to(e) === n.status);
  const who = ev?.who || { 'منشور': n.publishedBy, 'معتمد': n.approvedBy, 'مرفوض': n.rejectedBy, 'مقدم': n.submittedBy }[n.status] || n.createdBy;
  const parts = [];
  if (n.status === 'مجدول') parts.push(`الموعد: ${time(n.scheduledAt)}`);
  if (who) parts.push(`${n.status === 'منشور' && n.approvedBy === who ? 'الاعتماد والنشر' : STATUS[n.status]?.by || 'الحالة'}: ${escHtml(who)}`);
  if (['منشور', 'مجدول'].includes(n.status) && n.approvedBy && n.approvedBy !== who) parts.push(`الاعتماد: ${escHtml(n.approvedBy)}`);
  if (ev?.ts && n.status !== 'مجدول') parts.push(time(ev.ts));
  return parts.join('، ');
}

/** The buttons for the next steps, the same in both pages. */
export function moveButtons(n) {
  const from = n.status, all = nextStatuses(n);
  return all.filter(to => !IN_FORM_ONLY.includes(`${from}>${to}`) && !(from === 'مسودة' && to === 'مقدم' && all.includes('منشور')))
    .map(to => {
      const name = to === 'منشور' && PENDING.includes(from) ? 'اعتماد ونشر' : moveName(from, to);
      const look = ['منشور', 'معتمد'].includes(to) && from !== 'منشور' && from !== 'مجدول' ? 'is-yes' : ['مرفوض', 'مؤرشف'].includes(to) || from === 'منشور' ? 'is-no' : '';
      return `<button class="flow-btn ${look}" onclick="moveStory(${toNum(n.id)},'${to}')">${name}</button>`;
    }).join('');
}
export const canSeeHistory = n => _host.can('view_audit_log') || _host.can('approve_articles') || _host.isOwn(n);
export const historyButton = n => canSeeHistory(n) ? `<button class="flow-btn" onclick="showArticleHistory(${toNum(n.id)})">السجل</button>` : '';

// ── PREVIEW ───────────────────────────────────────────────────────
/** Reading a story that is not on the site yet. The writer has it even while the story is locked for review. */
export const previewButton = n => n.status === 'منشور' ? '' : `<button class="flow-btn" onclick="previewStory(${toNum(n.id)})">معاينة</button>`;
window.previewStory = id => {
  const n = _host.stories().find(x => x.id === id);
  if (!n) return;
  const box = document.getElementById('preview-dialog'), photo = safeUrl(n.thumbnail) || defaultPhoto([n.cat], n.title, n.id);
  box.querySelector('.flow-body').innerHTML = `
    <div class="flow-now">
      <p>${statusBadge(n)} <span class="flow-by">${statusLine(n)}</span></p>
      <p>${escHtml(STATUS[n.status]?.next || '')}</p>
      ${n.reviewNote ? `<p class="flow-review">ملاحظة المراجع: ${escHtml(n.reviewNote)}</p>` : ''}
    </div>
    <article class="flow-story-text">
      <h2>${escHtml(n.title)}</h2>
      <p class="flow-by">${escHtml(n.cat)}، بقلم ${escHtml(n.author || 'غير معروف')}</p>
      ${photo ? `<figure><img src="${escHtml(photo)}" alt="">${n.photoCaption ? `<figcaption>${escHtml(n.photoCaption)}</figcaption>` : ''}</figure>` : ''}
      <div class="flow-lead">${cleanHtml(n.excerpt || '')}</div>
      <div>${cleanHtml(n.content || '') || '<p>لا يوجد نص بعد.</p>'}</div>
    </article>`;
  box.showModal();
  box.scrollTop = 0;
};

// ── THE HISTORY ───────────────────────────────────────────────────
/** One event in words. `n` = its story. */
export function eventHtml(ev, n) {
  const to = _to(ev), from = ev.from || '';
  const alone = ev.action === 'create' && !(n.audit || []).some(e => e !== ev && _to(e)); // old stories noted only their creation
  const name = ev.action === 'create' ? 'إنشاء الخبر' : ev.action === 'edit' ? 'تعديل المحتوى' : ev.action === 'save' ? 'حفظ المراجعة للمتابعة لاحقاً'
    : ev.action === 'assign' ? (!ev.reviewer ? 'إلغاء الإسناد' : ev.before ? 'تغيير المراجع' : 'إسناد المراجعة') : ev.role === 'قارئ' ? 'وصول مقالة من قارئ' : ev.who === 'النظام' ? 'نشر في الموعد' : moveName(from, to);
  const path = alone && n.status !== 'مسودة' ? `بحالة «${STATUS[n.status]?.label || n.status}»`
    : from && to ? `من «${STATUS[from]?.label || from}» إلى «${STATUS[to]?.label || to}»` : to ? `الحالة: «${STATUS[to]?.label || to}»` : '';
  const facts = [
    path && escHtml(path),
    ev.action === 'assign' && escHtml(!ev.reviewer ? `كان المراجع: ${ev.before}` : ev.before && ev.before !== ev.reviewer ? `من ${ev.before} إلى ${ev.reviewer}` : `المراجع: ${ev.reviewer}`),
    ev.when && `موعد النشر: ${time(ev.when)}`,
    ev.changed?.length && `ما تغيّر: ${escHtml(ev.changed.join('، '))}`,
    ev.note && `<q>${escHtml(ev.note)}</q>`,
    !ev.from && ev.detail && escHtml(ev.detail),
  ].filter(Boolean);
  return `<strong style="color:${STATUS[to]?.color || 'var(--text)'}">${escHtml(name)}</strong>
    <span class="flow-who">${escHtml(ev.who || 'غير معروف')}${ev.role ? ` (${escHtml(ev.role)})` : ''}، ${time(ev.ts)}</span>
    ${facts.map(f => `<div>${f}</div>`).join('')}`;
}

window.showArticleHistory = id => {
  const n = _host.stories().find(x => x.id === id);
  if (!n || !canSeeHistory(n)) return;
  const events = [...(n.audit || [])].sort((a, b) => new Date(b.ts) - new Date(a.ts)), box = document.getElementById('history-dialog');
  box.querySelector('.flow-body').innerHTML = `
    <div class="flow-now">
      <h4>${escHtml(n.title)}</h4>
      <p>${escHtml(n.cat)}، بقلم ${escHtml(n.author || 'غير معروف')}${n.fromReader ? ' (قارئ)' : ''}</p>
      <p>الحالة الآن: ${statusBadge(n)}</p>
      <p>${escHtml(STATUS[n.status]?.next || '')}${n.status === 'مجدول' ? ` الموعد: ${time(n.scheduledAt)}` : ''}</p>
      ${n.reviewer?.uid ? `<p>${reviewerLine(n)}، ${time(n.reviewer.at)}</p>` : ''}
      ${n.reviewNote ? `<p>ملاحظة المراجع: <q>${escHtml(n.reviewNote)}</q></p>` : ''}
    </div>
    ${events.length ? `<h4>الخطوات، من الأحدث إلى الأقدم</h4><ol class="flow-log">${events.map(ev => `<li style="--dot:${STATUS[_to(ev)]?.color || 'var(--text-dim)'}">${eventHtml(ev, n)}</li>`).join('')}</ol>`
      : '<p class="stats-empty">لا توجد خطوات مسجلة لهذا الخبر. تُسجل كل خطوة من الآن.</p>'}`;
  box.showModal();
};

/** «سجل الأنشطة»: the latest steps of all the stories given. */
export function activityHtml(stories) {
  const events = stories.flatMap(n => (n.audit || []).map(ev => ({ ev, n }))).sort((a, b) => new Date(b.ev.ts) - new Date(a.ev.ts));
  if (!events.length) return '';
  const LATEST = 100;
  return `<ol class="flow-log is-all">${events.slice(0, LATEST).map(({ ev, n }) => `<li style="--dot:${STATUS[_to(ev)]?.color || 'var(--text-dim)'}">
    <button class="flow-title" onclick="showArticleHistory(${toNum(n.id)})">${escHtml(n.title)}</button>${eventHtml(ev, n)}</li>`).join('')}</ol>` +
    (events.length > LATEST ? `<p class="stats-empty">آخر ${LATEST} خطوة. لبقية الخطوات افتح سجل الخبر نفسه.</p>` : '');
}
