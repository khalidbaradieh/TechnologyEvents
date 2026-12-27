// ================================================================
// assets/js/site-comments.js — Readers' comments under a story.
// A new comment waits in the panel («التعليقات»); only approved ones
// arrive here, with the text of the story (site-data.js).
// ================================================================

import { fire }                     from '/assets/js/site-db.js';
import { fullDate, storyDay }       from '/assets/js/site-cards.js';
import { isRobot, startClock, tell, busy } from '/assets/js/site-forms.js';
import { escHtml }                  from '/modules/sanitize.js';
import { lsGet, lsSet, toArabicDigits } from '/modules/helpers.js';

const form = document.getElementById('comment-form'), list = document.getElementById('comments-list');
const WAIT_MS = 30e3; // between two comments from one browser

export function showComments(comments = []) {
  const n = comments.length;
  document.getElementById('comments-title').textContent = n ? `التعليقات (${toArabicDigits(n)})` : 'التعليقات';
  list.innerHTML = comments.map(c => `<article class="comment"><header><b>${escHtml(c.name)}</b>${c.at ? `<time>${escHtml(fullDate(storyDay({ id: c.at })))}</time>` : ''}</header><p>${escHtml(c.text)}</p></article>`).join('');
}
export function resetComments() {
  showComments();
  tell(form, '');
  startClock(form);
}

form.elements.name.value = lsGet('atq_comment_name') || '';
form.addEventListener('submit', async e => {
  e.preventDefault();
  const name = form.elements.name.value.trim(), text = form.elements.text.value.trim(), id = String(window._currentArticle?.id || '');
  if (name.length < 2) return tell(form, 'اكتب اسمك أولاً.', true);
  if (text.length < 2) return tell(form, 'اكتب تعليقك أولاً.', true);
  if (Date.now() - (Number(lsGet('atq_comment_at')) || 0) < WAIT_MS) return tell(form, 'انتظر نصف دقيقة قبل إرسال تعليق آخر.', true);
  const done = busy(form, 'جارٍ الإرسال…');
  try {
    if (!isRobot(form)) {
      const { db, addDoc, collection, serverTimestamp } = await fire();
      await addDoc(collection(db, 'comments'), { article: id, name, text, status: 'pending', at: serverTimestamp() });
    }
    lsSet('atq_comment_at', String(Date.now()));
    lsSet('atq_comment_name', name);
    form.elements.text.value = '';
    tell(form, 'وصل تعليقك. سيظهر هنا بعد أن يراجعه فريق التحرير.');
  } catch (err) {
    console.warn('[Comments]', err);
    tell(form, 'لم يُرسل التعليق. تحقق من اتصالك ثم حاول مرة أخرى.', true);
  }
  done();
});
