// ================================================================
// assets/js/admin-side-lists.js — Panel for the lists beside
// «المزيد من الأخبار»: on/off, name, stories, number, colour, order,
// new lists; and the tick boxes for them in the story form.
// ================================================================

import { escHtml, escJs }  from '/modules/sanitize.js';
import { sideLists, isBuiltIn, isMarked, LIST_SOURCES, LIST_COUNT, LIST_MAX } from '/modules/side-lists.js';

const $ = id => document.getElementById(id);
let _host = { read: () => ({}), save() {}, cats: () => [] };
const _lists  = () => sideLists(_host.read());
const _marked = () => _lists().filter(l => l.source === 'marked');

export function initSideLists(host) { _host = host; }

function _colors(l) {
  return l.color ? `--title-bg:${l.color};--title-text:${window.siteTheme.textOn(l.color)}` : '';
}
function _hint(l) {
  if (!l.active) return 'مخفية عن الزوار';
  if (l.source === 'marked') return `تظهر على الموقع عندما تحدد لها خبراً واحداً على الأقل من خانة «${l.name}» في نموذج الخبر`;
  if (l.source === 'read')   return 'تُحسب تلقائياً، وتظهر عندما يكون فيها ثلاثة أخبار على الأقل';
  if (l.source === 'cat' && !l.cat) return 'اختر القسم لتظهر القائمة';
  return 'تُحدّث تلقائياً';
}

export function renderSideLists() {
  _syncForm();
  const box = $('side-lists-admin');
  if (!box) return;
  const lists = _lists(), brand = getComputedStyle(document.body).getPropertyValue('--brand').trim();
  const option = (value, label, now) => `<option value="${escHtml(value)}"${value === now ? ' selected' : ''}>${escHtml(label)}</option>`;
  box.innerHTML = lists.map((l, i) => {
    const id = escJs(l.id), set = (field, value) => `onchange="updateSideList('${id}','${field}',${value})"`;
    const cats = _host.cats();
    if (l.cat && !cats.includes(l.cat)) cats.unshift(l.cat);
    return `<section class="side-list-row" data-list="${escHtml(l.id)}">
      <header>
        <label class="switch"><input type="checkbox" role="switch" aria-label="إظهار «${escHtml(l.name)}»" ${l.active ? 'checked' : ''} ${set('active', 'this.checked')}><span></span></label>
        <span class="title-sample" style="${_colors(l)}">${escHtml(l.name)}</span>
        <span class="hint" style="flex:1;min-width:160px;font-size:12px;color:var(--text-dim)">${escHtml(_hint(l))}</span>
        <button class="btn-secondary small" onclick="moveSideList('${id}',-1)" aria-label="نقل «${escHtml(l.name)}» للأعلى" ${i ? '' : 'disabled'}>↑</button>
        <button class="btn-secondary small" onclick="moveSideList('${id}',1)" aria-label="نقل «${escHtml(l.name)}» للأسفل" ${i < lists.length - 1 ? '' : 'disabled'}>↓</button>
        ${isBuiltIn(l.id) ? '' : `<button class="btn-secondary small" onclick="deleteSideList('${id}')" style="color:var(--red)">حذف</button>`}
      </header>
      <div class="fields">
        <label class="form-group"><span class="form-label">اسم القائمة</span><input class="form-input" maxlength="40" value="${escHtml(l.name)}" ${set('name', 'this.value')}></label>
        <label class="form-group"><span class="form-label">أخبار القائمة</span><select class="form-select" ${set('source', 'this.value')} ${isBuiltIn(l.id) ? 'disabled' : ''}>${LIST_SOURCES.map(s => option(s.value, s.label, l.source)).join('')}</select></label>
        ${l.source === 'cat' ? `<label class="form-group"><span class="form-label">القسم</span><select class="form-select" ${set('cat', 'this.value')}>${option('', 'اختر القسم', l.cat)}${cats.map(c => option(c, c, l.cat)).join('')}</select></label>` : ''}
        <label class="form-group"><span class="form-label">عدد الأخبار</span><input class="form-input" type="number" min="1" max="${LIST_MAX}" value="${l.count}" ${set('count', 'this.value')}></label>
        <div class="form-group"><span class="form-label">لون خلفية العنوان</span><div style="display:flex;align-items:center;gap:8px">
          <input type="color" aria-label="لون خلفية عنوان «${escHtml(l.name)}»" value="${escHtml(l.color || brand)}" ${set('color', 'this.value')} style="width:44px;height:36px;border:none;cursor:pointer;background:none">
          <button class="btn-secondary small" data-default onclick="updateSideList('${id}','color','')" ${l.color ? '' : 'hidden'}>لون الموقع</button>
          <span class="is-default" style="font-size:12px;color:var(--text-dim)" ${l.color ? 'hidden' : ''}>لون الموقع</span>
        </div></div>
      </div>
    </section>`;
  }).join('');
}

const _row = id => [...document.querySelectorAll('.side-list-row')].find(r => r.dataset.list === id);
function _save(lists) { _host.save(lists); renderSideLists(); }

window.updateSideList = (id, field, value) => {
  const lists = _lists(), l = lists.find(x => x.id === id);
  if (!l) return;
  l[field] = value;
  const clean = sideLists({ side_lists: lists });
  _host.save(clean);
  if (field === 'source' || (field === 'color' && !value)) renderSideLists();
  else {
    // Only this row changes: redrawing the page here would lose a click made while leaving a field.
    _syncForm();
    const now = clean.find(x => x.id === id), row = _row(id);
    row.querySelector('.title-sample').textContent = now.name;
    row.querySelector('.title-sample').style.cssText = _colors(now);
    row.querySelector('.hint').textContent = _hint(now);
    row.querySelector('[data-default]').hidden = !now.color;
    row.querySelector('.is-default').hidden = !!now.color;
    row.querySelector('input[type=number]').value = now.count;
    row.querySelector('input[maxlength]').value = now.name;
  }
  window.showToast?.('تم الحفظ');
};
window.addSideList = () => {
  const id = 'list_' + Date.now();
  _save([..._lists(), { id, name: 'قائمة جديدة', source: 'marked', cat: '', count: LIST_COUNT, active: true, color: '' }]);
  window.showToast?.('أُضيفت القائمة. اكتب اسمها واختر أخبارها');
  _row(id)?.querySelector('input[maxlength]').select();
};
window.moveSideList = (id, step) => {
  const lists = _lists(), at = lists.findIndex(l => l.id === id), to = at + step;
  if (at < 0 || to < 0 || to >= lists.length) return;
  [lists[at], lists[to]] = [lists[to], lists[at]];
  _save(lists);
};
window.deleteSideList = id => {
  const l = _lists().find(x => x.id === id);
  if (!l || isBuiltIn(id) || !confirm(`هل تريد حذف قائمة «${l.name}»؟ لن تُحذف أخبارها.`)) return;
  _save(_lists().filter(x => x.id !== id));
  window.showToast?.('حُذفت القائمة');
};

// ── THE STORY FORM ────────────────────────────────────────────────
const _boxes = () => [...document.querySelectorAll('#n-side-lists input')];

/** One tick box for each list filled by hand. «اختيارات المحرر» has its own box in the page. */
function _syncForm() {
  const wrap = $('n-side-lists');
  if (!wrap) return;
  const on = new Set(_boxes().filter(b => b.checked).map(b => b.value));
  $('n-picked-name').textContent = _lists().find(l => l.id === 'picks').name;
  wrap.innerHTML = _marked().filter(l => l.id !== 'picks').map(l => `<label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px">
    <input type="checkbox" value="${escHtml(l.id)}" style="width:14px;height:14px"${on.has(l.id) ? ' checked' : ''}>
    <span>${escHtml(l.name)}${l.active ? '' : ' (مخفية)'}</span>
  </label>`).join('');
}
export function setStoryLists(story) {
  _syncForm();
  _boxes().forEach(b => { b.checked = !!story && isMarked(story, b.value); });
}
/** The ticked lists, plus any the story is in that the form does not show. */
export function storyLists(story) {
  const boxes = _boxes(), shown = new Set(boxes.map(b => b.value));
  return [...boxes.filter(b => b.checked).map(b => b.value), ...(story?.lists || []).filter(id => !shown.has(id))];
}
export const markedListNames = story => _marked().filter(l => isMarked(story, l.id)).map(l => l.name);
