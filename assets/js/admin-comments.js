// ================================================================
// assets/js/admin-comments.js — «التعليقات»: nothing a reader writes
// is shown on the site until it is approved here.
// Documents: comments/{id} { article, name, text, status, at }
// ================================================================

import { db }             from '/modules/firebase.js';
import { siteChanged }    from '/modules/rev.js';
import { escHtml, escJs } from '/modules/sanitize.js';
import { collection, doc, query, orderBy, limit, onSnapshot, updateDoc, deleteDoc }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const $ = id => document.getElementById(id);
const WHEN = new Intl.DateTimeFormat('ar-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
const MAX = 300; // the newest ones

let _host = { story: () => null, toast: () => {}, allowed: () => false };
let _all = [], _tab = 'pending', _stop = null;

export function initComments(host) { _host = host; }

/** Live list, which also keeps the number beside the menu item right. */
export function watchComments() {
  if (_stop || !_host.allowed()) return;
  _stop = onSnapshot(query(collection(db, 'comments'), orderBy('at', 'desc'), limit(MAX)), snap => {
    _all = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
    const waiting = _all.filter(c => c.status === 'pending').length, badge = $('comments-badge');
    if (badge) { badge.textContent = waiting; badge.style.display = waiting ? 'inline' : 'none'; }
    renderComments();
  }, e => { console.warn('[Comments]', e); _stop = null; });
}

export function renderComments() {
  const box = $('comments-admin-list'); if (!box) return;
  document.querySelectorAll('#comments-tabs [data-tab]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.tab === _tab));
    b.querySelector('span').textContent = _all.filter(c => c.status === b.dataset.tab).length;
  });
  const list = _all.filter(c => c.status === _tab);
  box.innerHTML = list.map(c => {
    const story = _host.story(c.article);
    return `<article class="comment-row">
      <header><strong>${escHtml(c.name)}</strong><time>${c.at?.toDate ? escHtml(WHEN.format(c.at.toDate())) : ''}</time></header>
      <p>${escHtml(c.text)}</p>
      <footer>${story ? `<a href="/article/${escHtml(c.article)}" target="_blank" rel="noopener">${escHtml(story.title)}</a>` : '<span>الخبر محذوف</span>'}
        <span class="comment-actions">
          ${c.status === 'pending' ? `<button class="btn-primary" onclick="setCommentStatus('${escJs(c.id)}','approved')">نشر التعليق</button>`
    : `<button class="btn-secondary" onclick="setCommentStatus('${escJs(c.id)}','pending')">إخفاء من الموقع</button>`}
          <button class="btn-secondary is-danger" onclick="deleteComment('${escJs(c.id)}')">حذف</button>
        </span></footer>
    </article>`;
  }).join('') || `<p class="stats-empty">${_tab === 'pending' ? 'لا توجد تعليقات بانتظار المراجعة. يصل كل تعليق جديد إلى هنا أولاً.' : 'لا توجد تعليقات منشورة بعد.'}</p>`;
}

const attempt = async (job, done) => {
  try { await job(); siteChanged(); _host.toast(done); }
  catch (e) { console.warn('[Comments]', e); _host.toast('لم يُحفظ التغيير. تحقق من صلاحيتك ومن الاتصال'); }
};
window.showCommentsTab  = tab => { _tab = tab; renderComments(); };
window.setCommentStatus = (id, status) => attempt(() => updateDoc(doc(db, 'comments', id), { status }), status === 'approved' ? 'نُشر التعليق' : 'أُخفي التعليق');
window.deleteComment    = id => confirm('حذف هذا التعليق نهائياً؟') && attempt(() => deleteDoc(doc(db, 'comments', id)), 'حُذف التعليق');
