// ================================================================
// assets/js/site-submit.js — «شارك مقالتك»: a reader sends an article.
// It waits in the panel («قائمة الاعتماد» ← «مقالات القراء») and is not
// public until someone approves it (admin-submissions.js).
// ================================================================

import { fire }    from '/assets/js/site-db.js';
import { siteCats } from '/assets/js/site-cards.js';
import { isRobot, startClock, tell, busy } from '/assets/js/site-forms.js';
import { escHtml } from '/modules/sanitize.js';

const dialog = document.getElementById('submit-modal'), sent = document.getElementById('sent-modal'), form = document.getElementById('submit-form');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, MIN_TEXT = 200, MAX_PHOTO = 500_000; // the same limits as firestore.rules

export function openSubmitModal() {
  if (dialog.open) return;
  const select = form.elements.cat, was = select.value;
  select.innerHTML = '<option value="">اختر القسم</option>' + siteCats().map(c => `<option>${escHtml(c.name)}</option>`).join('');
  select.value = was;
  tell(form, '');
  startClock(form);
  dialog.showModal();
  form.elements.title.focus();
}
export const closeSubmitModal = () => { sent.close(); dialog.close(); };
sent.addEventListener('close', () => dialog.close()); // also when it is closed with Esc

/** The photo as a small JPEG. Drawing it again also drops the place and device a phone hides in it. */
async function _photo(file) {
  if (!file) return '';
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  for (const [width, quality] of [[1280, .8], [1000, .7], [720, .6]]) {
    const scale = Math.min(1, width / Math.max(img.width, img.height)), canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    const draw = canvas.getContext('2d');
    draw.fillStyle = '#fff'; draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', quality);
    if (data.length <= MAX_PHOTO) return data;
  }
  throw new Error('photo');
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const f = form.elements, [title, cat, text, name, email] = ['title', 'cat', 'text', 'name', 'email'].map(k => f[k].value.trim());
  const [field, bad] = title.length < 10 ? ['title', 'اكتب عنواناً من ١٠ أحرف على الأقل'] : !cat ? ['cat', 'اختر القسم']
    : text.length < MIN_TEXT ? ['text', 'اكتب نص المقالة، من ٢٠٠ حرف على الأقل'] : name.length < 2 ? ['name', 'اكتب اسمك']
    : !EMAIL.test(email) ? ['email', 'اكتب بريدك الإلكتروني كاملاً، مثل name@example.com'] : !f.agree.checked ? ['agree', 'أكّد أن المقالة من كتابتك'] : [];
  if (bad) { tell(form, bad, true); f[field].focus(); return; }
  const done = busy(form, 'جارٍ الإرسال…');
  let photo;
  try { photo = await _photo(f.photo.files[0]); }
  catch (_) { done(); return tell(form, 'تعذّر فتح الصورة. اختر صورة JPG أو PNG.', true); }
  try {
    if (!isRobot(form)) {
      const { db, addDoc, collection, serverTimestamp } = await fire();
      await addDoc(collection(db, 'submissions'), { title, cat, text, name, email, photo, status: 'pending', at: serverTimestamp() });
    }
    form.reset();
    tell(form, '');
    sent.showModal();
  } catch (err) {
    console.warn('[Submit]', err);
    tell(form, 'لم تُرسل المقالة. تحقق من اتصالك ثم حاول مرة أخرى.', true);
  }
  done();
});
