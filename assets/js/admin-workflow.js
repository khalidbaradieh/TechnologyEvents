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
// At every status the story is with one side only, and the others just read it:
//   مسودة                     who saved it (draftOf): nobody else can read, change or delete it
//   يحتاج تعديل               its writer
//   مقدم, قيد المراجعة        its reviewer, or any reviewer while nobody has it
//   تمت المراجعة              who approves
//   معتمد, مجدول, منشور       who publishes
//   مرفوض, مؤرشف              closed: reopened by who approves / who publishes
// Nobody reviews their own story, unless their role approves and publishes anyway.
//
// story.reviewer = { uid, name, by, at, done }: given by «إسناد», or taken by starting the
// review (by is then empty). Until it is done only they, and higher reviewers, act on it.
//
// firestore.rules has the same table (step). Change both together.
// Every event: { action, who, role, ts, from, to, note, when, changed, reviewer, before }
// ================================================================

import { escHtml, toNum, safeUrl, cleanHtml } from '/modules/sanitize.js';
import { defaultPhoto } from '/modules/photos.js';

const tint = c => `color-mix(in srgb,${c} 13%,transparent)`;
/** label: the badge. by: who brought it here. next: what it means, shown in the form and the history. */
export const STATUS = {
  'مسودة':        { label: 'مسودة',              color: 'var(--text-dim)', by: 'الإنشاء',  next: 'ليس على الموقع، ولا يراه غيرك. أكمله ثم قدّمه أو انشره.' },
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
/** A story published by its schedule stays «منشور» for the site and the rules; the panel names it so. */
export const AUTO = 'مجدول - تم نشره';
const _iso = v => typeof v === 'string' && !isNaN(new Date(v)) ? v : '';
/** Its time has come: the site shows it, even before a panel has saved the new status. */
const _due = n => n.status === 'مجدول' && !!_iso(n.scheduledAt) && new Date(n.scheduledAt) <= new Date();
/** The moment a story went live by its schedule, or ''. */
export function autoTime(n) {
  if (_due(n)) return n.scheduledAt;
  if (n.status !== 'منشور') return '';
  const last = (n.audit || []).find(e => _to(e) === 'منشور');
  return _iso(n.scheduledPublished) || (last?.who === 'النظام' ? _iso(last.ts) : '');
}
export const statusLabel = n => autoTime(n) ? AUTO : STATUS[n.status]?.label || n.status;
/** Does the story belong under this choice of the status filter? */
export const hasStatus = (n, s) => s === AUTO ? !!autoTime(n) : s === 'منشور' ? n.status === s || _due(n) : n.status === s && !_due(n);

// Where a story can go from each status. '' = a new story.
const MOVES = {
  '':             ['مسودة', 'مقدم', 'معتمد', 'مجدول', 'منشور'],
  'مسودة':        ['مقدم', 'منشور', 'معتمد', 'مجدول', 'مؤرشف'],
  'مقدم':         ['مسودة', 'قيد المراجعة', 'تمت المراجعة', 'معتمد', 'منشور', 'مجدول', 'يحتاج تعديل', 'مرفوض'],
  'قيد المراجعة': ['تمت المراجعة', 'معتمد', 'منشور', 'مجدول', 'يحتاج تعديل', 'مرفوض'],
  'تمت المراجعة': ['معتمد', 'منشور', 'مجدول', 'قيد المراجعة', 'يحتاج تعديل', 'مرفوض'],
  'يحتاج تعديل':  ['مقدم', 'قيد المراجعة'],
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
  'مقدم>مسودة': 'سحب التقديم', 'يحتاج تعديل>قيد المراجعة': 'سحب من الكاتب',
};
/** The same words on the button and in the history. */
export const moveName = (from, to) => NAMES[`${from}>${to}`] || NAMES[to] || to;

const ACTIONS = { 'مقدم': 'submit', 'قيد المراجعة': 'review', 'تمت المراجعة': 'reviewed', 'يحتاج تعديل': 'return', 'معتمد': 'approve', 'مجدول': 'schedule', 'منشور': 'publish', 'مرفوض': 'reject', 'مؤرشف': 'archive' };
const LEADS_TO = Object.fromEntries(Object.entries(ACTIONS).map(([to, action]) => [action, to]));

let _host = null;
/** host: { can(perm), me(), myName(), outranks(uid), isHigher({ uid, name, role }), reviewers(story), hasWriter(story), update(id, fields), isOwn(story), stories(), stamp(story, action, details), read(id), write(story), changed(story, from), toast } */
export function initWorkflow(host) { _host = host; }

// ── THE REVIEWER ──────────────────────────────────────────────────
/** The member a story is with now, if its review is not done. */
const _holder = n => n?.reviewer?.uid && !n.reviewer.done ? n.reviewer.uid : '';
export const isMyReview  = n => !!_holder(n) && _holder(n) === _host.me();
/** This member reviewed it or decided on it, whatever happened to it since. */
const REVIEW_STEPS = ['review', 'save', 'reviewed', 'return', 'approve', 'reject'];
export const reviewedByMe = n => (!!n.reviewer?.uid && n.reviewer.uid === _host.me())
  || (n.audit || []).some(e => e.who === _host.myName() && REVIEW_STEPS.includes(e.action));
/** Another member has it, and this one's role is not higher. */
export const heldByOther = n => { const uid = _holder(n); return !!uid && uid !== _host.me() && !_host.outranks(uid); };
export const canReview   = () => _host.can('review_articles') || _host.can('approve_articles');
/**
 * A story's writer is not told which member of a higher role reviewed or decided on it.
 * Everyone else, and the writer for members of the same or a lower role, sees the names.
 */
const _secret = (n, who) => _own(n) && !!who.name && who.name !== _host.myName() && who.name !== 'النظام' && who.role !== 'قارئ' && _host.isHigher(who);
const NOT_REVIEW = ['publish', 'schedule', 'archive', 'assign', 'edit', 'status', 'create'];
/** The name to show for a member, or a general word when it is not for this reader. */
export const shownName = (n, who, action = 'review') => !_secret(n, who) ? who.name : NOT_REVIEW.includes(action) ? 'إدارة التحرير' : 'المراجع';
/** Who reviews it, and who gave it to them: { name, by }, as this reader may know them. */
export function reviewerShown(n) {
  const r = n.reviewer;
  if (_secret(n, { uid: r.uid, name: r.name })) return { name: 'عُيّن له مراجع', by: '', secret: true };
  return { name: r.name, by: !r.by ? 'تولّى المراجعة بنفسه' : _secret(n, { name: r.by }) ? '' : `أسنده ${r.by}` };
}
export const reviewerLine = n => {
  if (!n.reviewer?.uid) return '';
  const { name, by, secret } = reviewerShown(n);
  return escHtml([secret ? name : `المراجع: ${name}`, by, n.reviewer.done && 'انتهت مراجعته'].filter(Boolean).join('، '));
};
export const canAssign    = n => _host.can('assign_articles') && PENDING.includes(n.status);
export const assignButton = n => canAssign(n) ? `<button class="flow-btn" onclick="assignStory(${toNum(n.id)})">${n.reviewer?.uid ? 'تغيير المراجع' : 'إسناد'}</button>` : '';

/** Choose a reviewer. Gives { uid, name }, uid '' for nobody, or null when closed. */
export function chooseReviewer(story) {
  const people = _host.reviewers(story), now = story.reviewer?.uid || '';
  if (!people.length) { _host.toast(story.status === 'تمت المراجعة' ? 'لا يوجد عضو آخر يعتمد أخبار هذا القسم' : 'لا يوجد عضو آخر يراجع هذا القسم. أضف صلاحية «مراجعة المقالات» لعضو من صفحة الأدوار'); return Promise.resolve(null); }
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

// ── WHOSE TURN IT IS ──────────────────────────────────────────────
const _own    = n => !n.fromReader && _host.isOwn(n);
const _writes = () => _host.can('add_articles') || _host.can('edit_articles');
const _mine   = n => !!n.draftOf && n.draftOf === _host.me(); // a draft
const _desk   = () => _host.can('publish_articles') && _host.can('edit_any_article');
/** Approves and publishes: the only one who may pass their own story. */
const _final  = () => _host.can('approve_articles') && _host.can('publish_articles');
/** This member can work on the review, or on the approval after it, now. */
export const mayReview = n => REVIEWING.includes(n.status)
  && (_host.can('approve_articles') || (_host.can('review_articles') && n.status !== 'تمت المراجعة'))
  && (!_own(n) || _final()) && !heldByOther(n);
/** May this member open the story and change it now? */
export function canEditStory(n) {
  switch (n?.status) {
    case 'مسودة':       return _mine(n) && (_writes() || _desk());
    case 'يحتاج تعديل': return _own(n) && _writes();
    case 'مقدم': case 'قيد المراجعة': case 'تمت المراجعة': return mayReview(n);
    case 'معتمد': case 'مجدول': case 'منشور': return _desk();
    default: return false; // closed: reopen it first
  }
}
export function canDeleteStory(n) {
  if (n?.status === 'مسودة') return _mine(n);
  if (!_host.can('delete_articles')) return false;
  if (['مرفوض', 'مؤرشف'].includes(n.status)) return true;
  if (APPROVED.includes(n.status)) return _host.can('publish_articles');
  return canEditStory(n) || (n.status === 'يحتاج تعديل' && _host.can('assign_articles'));
}
/** It waits for this member. */
export const waitsForMe = n => mayReview(n) || (n.status === 'يحتاج تعديل' && canEditStory(n));
/** Who has the story now, in words. */
export function turnText(n) {
  const held = !_holder(n) ? '' : reviewerShown(n).secret ? 'المراجع' : n.reviewer.name;
  switch (n.status) {
    case 'مسودة': return 'مسودة عند من حفظها';
    case 'يحتاج تعديل': return `عند الكاتب ${n.author || ''}`.trim();
    case 'مقدم': case 'قيد المراجعة': return held === 'المراجع' ? 'عند المراجع' : held ? `عند المراجع ${held}` : 'ينتظر من يراجعه';
    case 'تمت المراجعة': return held ? `عند ${held} ليعتمده` : 'ينتظر من يعتمده';
    case 'معتمد':  return 'ينتظر من ينشره';
    case 'مرفوض': case 'مؤرشف': return 'مغلق';
    default: return '';
  }
}

function _may(n, from, to) {
  const can = _host.can, publish = can('publish_articles');
  switch (from) {
    case '': case 'مسودة':
      if (from && !canEditStory(n)) return false;
      return to === 'مؤرشف' ? publish : ['معتمد', 'مجدول', 'منشور'].includes(to) ? _final() : true;
    case 'يحتاج تعديل': return to === 'مقدم' ? canEditStory(n) : can('assign_articles') && !canEditStory(n);
    case 'مقدم': case 'قيد المراجعة': case 'تمت المراجعة':
      // Its writer can take it back until somebody has it
      if (to === 'مسودة') return _own(n) && _writes() && !_holder(n) && !mayReview(n);
      if (!mayReview(n)) return false;
      switch (to) {
        case 'يحتاج تعديل':  return !n.fromReader && !_own(n) && _host.hasWriter(n); // a reader has no account
        case 'تمت المراجعة': return !can('approve_articles'); // who can approve, approves
        case 'معتمد': case 'مرفوض': return can('approve_articles');
        case 'منشور': return _final();
        case 'مجدول': return can('approve_articles') && (publish || can('schedule_articles'));
        default: return true;
      }
    case 'معتمد': return publish || (to === 'مجدول' && can('schedule_articles'));
    case 'مجدول': return publish || (!_due(n) && to === 'معتمد' && can('schedule_articles'));
    case 'مرفوض': return to === 'مؤرشف' ? publish : can('approve_articles') && (!_own(n) || publish);
    default: return publish; // منشور, مؤرشف
  }
}
/** The statuses this member can give the story now. */
export function nextStatuses(story) {
  const from = story?.status || '';
  return (MOVES[from] || []).filter(to => _may(story, from, to));
}

// ── CHANGING THE STATUS ───────────────────────────────────────────
/** Whoever works on a review nobody has, has it from now on. */
export function takeReview(story) {
  if (!story.reviewer?.uid && canReview()) story.reviewer = { uid: _host.me(), name: _host.myName(), by: '', at: new Date().toISOString() };
}
/** Give the story its new status and write every step in its history. */
export function applyMove(story, from, to, { note = '', when = '', who, role } = {}) {
  story.status = to;
  const auto = who && from === 'مجدول' && to === 'منشور' ? _iso(story.scheduledAt) : '';
  if (auto) story.scheduledPublished = auto; else delete story.scheduledPublished;
  // What the reviewer had written while working goes with the decision
  const draft = story.reviewDraft || '';
  if (to !== 'قيد المراجعة') delete story.reviewDraft;
  if (to === 'تمت المراجعة') note = note || draft;
  if (to === 'قيد المراجعة' || (REVIEWING.includes(from) && to !== 'مسودة')) takeReview(story);
  // The review is done with a decision. Sent back to the writer or to review, the story stays with its reviewer.
  const done = !['مقدم', 'قيد المراجعة', 'يحتاج تعديل'].includes(to);
  if (story.reviewer && !!story.reviewer.done !== done) story.reviewer = { ...story.reviewer, done };
  if (to === 'مجدول') story.scheduledAt = when; else if (from === 'مجدول') story.scheduledAt = '';
  if (['يحتاج تعديل', 'مرفوض', 'تمت المراجعة'].includes(to)) story.reviewNote = note; else if (APPROVED.includes(to)) story.reviewNote = '';
  // Publishing straight from the review is two steps: it was approved, then published.
  const steps = PENDING.includes(from) && ['منشور', 'مجدول'].includes(to) ? ['معتمد', to] : [to];
  for (const step of steps) {
    const approvedAgain = step === 'معتمد' && ['منشور', 'مجدول', 'مؤرشف'].includes(from);
    _host.stamp(story, approvedAgain ? 'status' : ACTIONS[step] || 'status', { from, to: step, ...(note && { note }), ...(step === 'مجدول' && { when }), ...(who && { who, role }), ...(auto && { ts: auto }) });
    from = step;
  }
  if (auto) story.publishedAt = auto; // the site showed it from its time, whenever this is saved
  return story;
}

/** The title of a draft saved without one. */
export const NO_TITLE = 'مسودة بلا عنوان';
const _unfinished = n => n.status === 'مسودة' && (!n.cat || (_host.cats().length && !_host.cats().some(c => c.name === n.cat)) || !n.title || n.title === NO_TITLE);

let _busy = false;
window.moveStory = async (id, to) => {
  const shown = _host.stories().find(x => x.id === id);
  if (!shown || _busy) return;
  if (!nextStatuses(shown).includes(to)) { _host.toast('ليس لديك صلاحية لهذه الخطوة'); return; }
  if (_unfinished(shown) && to !== 'مؤرشف') { _host.toast('أكمل العنوان والقسم أولاً: افتح المسودة للتعديل'); return; }
  const from = shown.status, answer = await _ask(shown, from, to);
  if (!answer) return;
  _busy = true;
  try {
    // Another member may have decided meanwhile, so look at the saved story, not at the page.
    const story = await _host.read(id);
    if (!story) { _host.toast('لم يعد هذا الخبر موجوداً. أعد تحميل الصفحة'); return; }
    if (story.status === from && !nextStatuses(story).includes(to)) {
      _host.changed(story, from);
      _host.toast(`لم تعد هذه الخطوة متاحة لك. الخبر الآن ${turnText(story)}`);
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

/** Statuses whose writer has the story: it leaves them with «إرسال». */
export const WRITING = ['', 'مسودة', 'يحتاج تعديل'];
/** Before a story is sent from the form: says what happens to it, and waits for a yes. */
export function confirmSend(title, to, when) {
  const box = document.getElementById('flow-dialog'), f = box.querySelector('form').elements, $ = q => box.querySelector(q);
  $('h3').textContent = { 'مقدم': 'إرسال الخبر للمراجعة؟', 'منشور': 'نشر الخبر الآن؟', 'مجدول': 'جدولة الخبر؟', 'معتمد': 'اعتماد الخبر؟' }[to] || `${moveName('', to)}؟`;
  $('.flow-story').textContent = title;
  $('.flow-text').textContent = { 'مقدم': 'يذهب الخبر إلى قائمة الاعتماد ليراجعه المحررون، ولا تستطيع تعديله أثناء المراجعة.', 'منشور': 'يظهر الخبر على الموقع مباشرة، دون مراجعة.', 'مجدول': `يُنشر وحده في ${whenText(when)}.` }[to] || STATUS[to].next;
  $('.flow-note').hidden = $('.flow-when').hidden = true;
  f.note.required = f.when.required = false;
  $('[value=yes]').textContent = to === 'مقدم' ? 'إرسال للمراجعة' : moveName('', to);
  box.returnValue = '';
  box.showModal();
  return new Promise(done => box.addEventListener('close', () => done(box.returnValue === 'yes'), { once: true }));
}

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
  const s = STATUS[n.status] || STATUS['مسودة'], auto = autoTime(n);
  return s.live || auto
    ? `<a class="flow-badge is-live" href="/article/${toNum(n.id)}" target="_blank" rel="noopener" title="فتح الخبر على الموقع">${auto ? AUTO : s.label} ↗</a>`
    : `<span class="flow-badge" style="color:${s.color};background:${tint(s.color)}">${escHtml(s.label)}</span>`;
}

const _to = ev => ev.to || LEADS_TO[ev.action];
/** Who brought the story to where it is now, and when. */
export function statusLine(n) {
  const ev = (n.audit || []).find(e => _to(e) === n.status);
  const who = ev?.who || { 'منشور': n.publishedBy, 'معتمد': n.approvedBy, 'مرفوض': n.rejectedBy, 'مقدم': n.submittedBy }[n.status] || n.createdBy;
  const parts = [];
  if (n.status === 'مجدول' && !_due(n)) parts.push(`الموعد: ${time(n.scheduledAt)}`);
  if (who) parts.push(`${n.status === 'منشور' && n.approvedBy === who ? 'الاعتماد والنشر' : STATUS[n.status]?.by || 'الحالة'}: ${escHtml(shownName(n, { name: who, role: ev?.role }, n.status === 'منشور' ? 'publish' : ev?.action))}`);
  if (['منشور', 'مجدول'].includes(n.status) && n.approvedBy && n.approvedBy !== who) parts.push(`الاعتماد: ${escHtml(shownName(n, { name: n.approvedBy }))}`);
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
export const canSeeHistory = n => _host.can('view_audit_log') || _host.can('approve_articles') || _host.isOwn(n) || reviewedByMe(n);
// A clock turning back: the usual sign for history
const HISTORY_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3.5 2"/></svg>';
export const historyButton = n => canSeeHistory(n) ? `<button class="flow-btn is-icon" title="سجل المقال" aria-label="السجل" onclick="showArticleHistory(${toNum(n.id)})">${HISTORY_ICON}</button>` : '';

// ── PREVIEW ───────────────────────────────────────────────────────
/** Reading a story that is not on the site yet. The writer has it even while the story is locked for review. */
export const previewButton = n => n.status === 'منشور' ? '' : `<button class="flow-btn" onclick="previewStory(${toNum(n.id)})">معاينة</button>`;
window.previewStory = id => { const n = _host.stories().find(x => x.id === id); if (n) showStoryPreview(n); };
/** `typed`: the story as it is in the form now, saved or not. */
export function showStoryPreview(n, typed = false) {
  const box = document.getElementById('preview-dialog'), photo = safeUrl(n.thumbnail) || defaultPhoto(_host.cats(), n.cat, n.id);
  box.querySelector('.flow-body').innerHTML = `
    <div class="flow-now">${typed ? '<p>كما هو في النافذة الآن، قبل الحفظ.</p>' : `
      <p>${statusBadge(n)} <span class="flow-by">${statusLine(n)}</span></p>
      <p>${escHtml(STATUS[n.status]?.next || '')}</p>
      ${n.reviewNote ? `<p class="flow-review">ملاحظة المراجع: ${escHtml(n.reviewNote)}</p>` : ''}`}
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
}

// ── THE HISTORY ───────────────────────────────────────────────────
/** One event in words. `n` = its story. */
export function eventHtml(ev, n) {
  const to = _to(ev), from = ev.from || '';
  const alone = ev.action === 'create' && !(n.audit || []).some(e => e !== ev && _to(e)); // old stories noted only their creation
  const name = ev.action === 'create' ? 'إنشاء الخبر' : ev.action === 'edit' ? 'تعديل المحتوى' : ev.action === 'save' ? 'حفظ المراجعة للمتابعة لاحقاً'
    : ev.action === 'assign' ? (!ev.reviewer ? 'إلغاء الإسناد' : ev.before ? 'تغيير المراجع' : 'إسناد المراجعة') : ev.role === 'قارئ' ? 'وصول مقالة من قارئ' : ev.who === 'النظام' ? 'نشر في الموعد' : moveName(from, to);
  const auto = ev.who === 'النظام' && to === 'منشور';
  const path = auto ? `الحالة: «${AUTO}»` : alone && n.status !== 'مسودة' ? `بحالة «${STATUS[n.status]?.label || n.status}»`
    : from && to ? `من «${STATUS[from]?.label || from}» إلى «${STATUS[to]?.label || to}»` : to ? `الحالة: «${STATUS[to]?.label || to}»` : '';
  const actor = { name: ev.who || 'غير معروف', role: ev.role }, secret = _secret(n, actor);
  const who = name => _secret(n, { name }) ? 'مراجع آخر' : name;
  const assigned = ev.action !== 'assign' ? '' : !ev.reviewer ? `كان المراجع: ${who(ev.before)}`
    : _secret(n, { name: ev.reviewer }) ? 'عُيّن له مراجع' : ev.before && ev.before !== ev.reviewer ? `من ${who(ev.before)} إلى ${ev.reviewer}` : `المراجع: ${ev.reviewer}`;
  const facts = [
    path && escHtml(path),
    escHtml(assigned),
    ev.when && `موعد النشر: ${time(ev.when)}`,
    ev.changed?.length && `ما تغيّر: ${escHtml(ev.changed.join('، '))}`,
    ev.note && `<q>${escHtml(ev.note)}</q>`,
    !ev.from && ev.detail && escHtml(ev.detail),
  ].filter(Boolean);
  return `<strong style="color:${STATUS[to]?.color || 'var(--text)'}">${escHtml(name)}</strong>
    <span class="flow-who">${escHtml(shownName(n, actor, ev.action))}${ev.role && !secret ? ` (${escHtml(ev.role)})` : ''}، ${time(ev.ts)}</span>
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
      <p>${escHtml((_due(n) ? STATUS['منشور'] : STATUS[n.status])?.next || '')}${n.status === 'مجدول' && !_due(n) ? ` الموعد: ${time(n.scheduledAt)}` : ''}</p>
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
