// ================================================================
// assets/js/admin-submissions.js — «مقالات القراء» in «قائمة الاعتماد».
// Articles sent from «شارك مقالتك» on the site (site-submit.js).
// Approving one makes a normal story marked for «مشاركات القراء».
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

/** host: { can(perm), cats(), newsRef(id), add(story), edit(id), toast, changed() } */
export function initSubmissions(host) { _host = host; }

const _mine = () => { const cats = _host.cats(); return _all.filter(s => !cats || cats.includes(s.cat)); };
export const waitingSubmissions = () => _mine().filter(s => s.status === 'pending').length;

export function watchSubmissions() {
  if (_stop || !['approve_articles', 'publish_articles', 'review_articles'].some(_host.can)) return;
  _stop = onSnapshot(query(collection(db, 'submissions'), orderBy('at', 'desc'), limit(100)), snap => {
    _all = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
    _host.changed();
  }, e => { console.warn('[Submissions]', e); _stop = null; });
}

/** Cards for the tab: waiting ones first, then those already accepted. */
export function submissionsHtml() {
  const add = _host.can('add_articles'), publish = add && _host.can('publish_articles');
  const decide = _host.can('approve_articles') || _host.can('publish_articles');
  return _mine().sort((a, b) => (a.status !== 'pending') - (b.status !== 'pending')).map(s => {
    const id = escJs(s.id), waiting = s.status === 'pending';
    return `<article class="comment-row submission">
      ${/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s.photo || '') ? `<img src="${s.photo}" alt="">` : ''}
      <header><strong>${escHtml(s.title)}</strong><time>${s.at?.toDate ? escHtml(WHEN.format(s.at.toDate())) : ''}</time></header>
      <div class="import-cat">${escHtml(s.cat)}، بقلم ${escHtml(s.name)} (<a href="mailto:${escHtml(s.email)}">${escHtml(s.email)}</a>)</div>
      <details><summary>قراءة المقالة</summary><p>${escHtml(s.text)}</p></details>
      <footer><span>${waiting ? '' : s.story ? `<a href="/article/${escHtml(s.story)}" target="_blank" rel="noopener">قُبلت، افتح الخبر</a>` : 'قُبلت'}</span>
        <span class="comment-actions">
          ${waiting && publish && decide ? `<button class="btn-primary" onclick="acceptSubmission('${id}', true)">نشر في مشاركات القراء</button>` : ''}
          ${waiting && add && decide ? `<button class="btn-secondary" onclick="acceptSubmission('${id}', false)">تعديل قبل النشر</button>` : ''}
          ${decide ? `<button class="btn-secondary is-danger" onclick="deleteSubmission('${id}')">${waiting ? 'رفض وحذف' : 'حذف من هنا'}</button>` : ''}
        </span></footer>
    </article>`;
  }).join('');
}

const _html = text => text.split(/\n+/).map(p => p.trim()).filter(Boolean).map(p => `<p>${escHtml(p)}</p>`).join('');
const _summary = text => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > 180 ? t.slice(0, 180).replace(/\s\S*$/, '') + '…' : t; };

window.acceptSubmission = async (id, publish) => {
  const s = _all.find(x => x.id === id);
  if (!s || s.status !== 'pending') return;
  const story = _host.story({ title: s.title, cat: s.cat, author: s.name, excerpt: _summary(s.text), content: _html(s.text), thumbnail: s.photo || '', lists: ['readers'], fromReader: true, status: publish ? 'منشور' : 'مسودة' });
  try {
    const batch = writeBatch(db); // both or neither, so an article is never published twice
    batch.update(doc(db, 'submissions', id), { status: 'accepted', story: String(story.id) });
    batch.set(_host.newsRef(story.id), JSON.parse(JSON.stringify(story)));
    await batch.commit();
  } catch (e) { console.warn('[Submissions]', e); _host.toast('لم تُحفظ المقالة. تحقق من صلاحيتك ومن الاتصال'); return; }
  siteChanged();
  _host.add(story);
  _host.toast(publish ? 'نُشرت المقالة في مشاركات القراء' : 'حُفظت المقالة مسودة');
  if (!publish) _host.edit(story.id);
};
window.deleteSubmission = async id => {
  const s = _all.find(x => x.id === id);
  if (!s || !confirm(s.status === 'pending' ? 'رفض هذه المقالة وحذفها نهائياً؟' : 'حذف هذه الرسالة؟ يبقى الخبر المنشور كما هو.')) return;
  try { await deleteDoc(doc(db, 'submissions', id)); _host.toast('حُذفت'); }
  catch (e) { console.warn('[Submissions]', e); _host.toast('لم تُحذف. تحقق من صلاحيتك ومن الاتصال'); }
};
