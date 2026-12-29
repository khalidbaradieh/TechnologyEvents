// ================================================================
// assets/js/admin-submissions.js — «مقالات القراء» in «قائمة الاعتماد».
// Articles sent from «شارك مقالتك» on the site (site-submit.js).
// Opening one shows it in the story form, where the reviewer picks its status.
// Saving there makes it a story in the news list, marked for «مشاركات القراء».
// Documents: submissions/{id} { title, cat, text, name, email, photo, status, at, story }
// ================================================================

import { db }             from '/modules/firebase.js';
import { siteChanged }    from '/modules/rev.js';
import { escHtml, escJs } from '/modules/sanitize.js';
import { collection, doc, query, orderBy, limit, onSnapshot, writeBatch, deleteDoc }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const $ = id => document.getElementById(id);
const WHEN = new Intl.DateTimeFormat('ar-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
let _host = null, _all = [], _stop = null;

/** host: { can(perm), cats(), newsRef(id), review(story, save), assign(story, save), toast, changed() } */
export function initSubmissions(host) { _host = host; }

const _mine = () => { const cats = _host.cats(); return _all.filter(s => !cats || cats.includes(s.cat)); };
export const pendingSubmissions = () => _mine().filter(s => s.status === 'pending');
export const waitingSubmissions = () => pendingSubmissions().length;

export function watchSubmissions() {
  if (_stop || !['approve_articles', 'publish_articles', 'review_articles'].some(_host.can)) return;
  _stop = onSnapshot(query(collection(db, 'submissions'), orderBy('at', 'desc'), limit(100)), snap => {
    _all = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
    _host.changed();
  }, e => { console.warn('[Submissions]', e); _stop = null; });
}

/** Cards for the tab: the waiting ones; those already decided are folded below. */
export function submissionsHtml() {
  const decide = _host.can('approve_articles') || _host.can('publish_articles'), open = decide && _host.can('add_articles');
  const card = s => {
    const id = escJs(s.id), waiting = s.status === 'pending';
    return `<article class="comment-row submission">
      ${/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s.photo || '') ? `<img src="${s.photo}" alt="">` : ''}
      <header><strong>${escHtml(s.title)}</strong><time>${s.at?.toDate ? escHtml(WHEN.format(s.at.toDate())) : ''}</time></header>
      <div class="import-cat">${escHtml(s.cat)}، بقلم ${escHtml(s.name)} (<a href="mailto:${escHtml(s.email)}">${escHtml(s.email)}</a>)</div>
      <details><summary>قراءة المقالة</summary><p>${escHtml(s.text)}</p></details>
      <footer><span></span><span class="comment-actions">
        ${waiting && open ? `<button class="btn-primary" onclick="reviewSubmission('${id}')">فتح للمراجعة</button>` : ''}
        ${waiting && open && _host.can('assign_articles') ? `<button class="btn-secondary" onclick="reviewSubmission('${id}',true)">إسناد</button>` : ''}
        ${decide ? `<button class="btn-secondary is-danger" onclick="deleteSubmission('${id}')">${waiting ? 'رفض وحذف' : 'حذف الرسالة'}</button>` : ''}
      </span></footer>
    </article>`;
  };
  const all = _mine(), waiting = all.filter(s => s.status === 'pending'), decided = all.filter(s => s.status !== 'pending');
  if (!all.length) return '';
  return (waiting.map(card).join('') || '<p class="stats-empty">راجعت كل مقالات القراء. تصل المقالات الجديدة إلى هنا.</p>') +
    (decided.length ? `<details class="decided"><summary>رسائل راجعتها (${decided.length})، ومقالاتها الآن في قائمة الأخبار</summary>${decided.map(card).join('')}</details>` : '');
}

const _html = text => text.split(/\n+/).map(p => p.trim()).filter(Boolean).map(p => `<p>${escHtml(p)}</p>`).join('');
const _summary = text => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > 180 ? t.slice(0, 180).replace(/\s\S*$/, '') + '…' : t; };

/** Open it in the story form, or give it to a reviewer: it then waits in «بانتظار المراجعة». */
window.reviewSubmission = (id, assign = false) => {
  const s = _all.find(x => x.id === id);
  if (!s || s.status !== 'pending') return;
  _host[assign ? 'assign' : 'review']({
    title: s.title, cat: s.cat, author: s.name, excerpt: _summary(s.text), content: _html(s.text), thumbnail: s.photo || '',
    lists: ['readers'], fromReader: true, createdAt: (s.at?.toDate?.() || new Date()).toISOString(),
  }, async story => {
    try {
      const batch = writeBatch(db); // both or neither, so an article never becomes two stories
      batch.update(doc(db, 'submissions', id), { status: 'accepted', story: String(story.id) });
      batch.set(_host.newsRef(story.id), JSON.parse(JSON.stringify(story)));
      await batch.commit();
    } catch (e) {
      console.warn('[Submissions]', e);
      _host.toast('لم تُحفظ. ربما راجعها عضو آخر، أو انقطع الاتصال، أو لا تملك الصلاحية');
      return false;
    }
    siteChanged();
    return true;
  });
};
window.deleteSubmission = async id => {
  const s = _all.find(x => x.id === id);
  if (!s || !confirm(s.status === 'pending' ? 'رفض هذه المقالة وحذفها نهائياً؟' : 'حذف هذه الرسالة؟ يبقى الخبر المنشور كما هو.')) return;
  try { await deleteDoc(doc(db, 'submissions', id)); _host.toast('حُذفت'); }
  catch (e) { console.warn('[Submissions]', e); _host.toast('لم تُحذف. تحقق من صلاحيتك ومن الاتصال'); }
};
