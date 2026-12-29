// ================================================================
// assets/js/admin-side-lists.js — Panel for the lists beside
// «المزيد من الأخبار»: on/off, name, stories, number, colour, order,
// new lists; and the tick boxes for them in the story form.
// ================================================================

import { escHtml, escJs }  from '/modules/sanitize.js';
import { sideLists, isBuiltIn, isMarked, listStories, listEvents, isOver, LIST_SOURCES, LIST_COUNT, LIST_MAX, EVENTS_MAX } from '/modules/side-lists.js';

const $ = id => document.getElementById(id);
let _host = { read: () => ({}), save() {}, cats: () => [], news: () => [], views: () => ({}) };
const _lists  = () => sideLists(_host.read());
const _marked = () => _lists().filter(l => l.source === 'marked');

export function initSideLists(host) { _host = host; }

function _colors(l) {
  return l.color ? `--title-bg:${l.color};--title-text:${window.siteTheme.textOn(l.color)}` : '';
}
const _shown = l => !l.active ? 0 : l.source === 'events' ? listEvents(l).length : listStories(l, _host.news(), _host.views()).length;

/** What visitors see of this list now, and what to do when they see nothing. */
function _hint(l) {
  if (!l.active) return 'مخفية عن الزوار';
  const n = _shown(l);
  if (l.source === 'events') return n ? `ظاهرة على الموقع الآن، عدد مواعيدها: ${n}` : 'لا تظهر على الموقع حتى تضيف موعداً قادماً له تاريخ وعنوان';
  if (n) return `ظاهرة على الموقع الآن، عدد أخبارها: ${n}`;
  if (l.id === 'readers') return 'يظهر عنوانها ورابط «شارك مقالتك» على الموقع. لا توجد فيها مقالات منشورة بعد';
  if (l.source === 'marked') return `لا تظهر على الموقع لأنها بلا أخبار. افتح خبراً منشوراً للتعديل وحدد خانة «${l.name}» لتظهر القائمة ولونها`;
  if (l.source === 'read')   return 'لا تظهر على الموقع حتى تُقرأ ثلاثة أخبار حديثة على الأقل';
  if (l.source === 'cat' && !l.cat) return 'لا تظهر على الموقع حتى تختار القسم';
  return 'لا تظهر على الموقع لأنه لا توجد أخبار منشورة لها';
}
/** The dates of a list, one row each. A date that is over leaves the site by itself. */
function _eventsHtml(l) {
  const id = escJs(l.id);
  const field = (i, name, label, value, more = '') => `<label class="form-group"><span class="form-label">${label}</span><input class="form-input" value="${escHtml(value)}" ${more} onchange="updateSideEvent('${id}',${i},'${name}',this)"></label>`;
  return `<div class="side-events-admin">
    <p>يظهر الأقرب أولاً، ويختفي كل موعد من الموقع وحده بعد انتهائه.</p>
    ${(l.events || []).map((e, i) => `<div class="fields" data-event="${i}">
      ${field(i, 'title', `العنوان${isOver(e) ? ' <b style="color:var(--orange)">(انتهى)</b>' : ''}`, e.title, 'maxlength="120" placeholder="مثال: معرض CES 2027"')}
      ${field(i, 'date', 'التاريخ', e.date, 'type="date"')}
      ${field(i, 'end', 'آخر يوم (اختياري)', e.end, 'type="date"')}
      ${field(i, 'place', 'المكان أو ملاحظة قصيرة', e.place, 'maxlength="80"')}
      ${field(i, 'url', 'الرابط (اختياري)', e.url, 'dir="ltr" placeholder="https://"')}
      <button class="btn-secondary small" onclick="deleteSideEvent('${id}',${i})" aria-label="حذف الموعد «${escHtml(e.title)}»" style="color:var(--red)">حذف</button>
    </div>`).join('')}
    <button class="btn-secondary small" onclick="addSideEvent('${id}')" ${(l.events || []).length < EVENTS_MAX ? '' : 'disabled'}>＋ إضافة موعد</button>
  </div>`;
}
const _state = l => !l.active ? 'off' : _shown(l) ? 'on' : 'empty';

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
        <span class="hint" data-state="${_state(l)}">${escHtml(_hint(l))}</span>
        <button class="btn-secondary small" onclick="moveSideList('${id}',-1)" aria-label="نقل «${escHtml(l.name)}» للأعلى" ${i ? '' : 'disabled'}>↑</button>
        <button class="btn-secondary small" onclick="moveSideList('${id}',1)" aria-label="نقل «${escHtml(l.name)}» للأسفل" ${i < lists.length - 1 ? '' : 'disabled'}>↓</button>
        ${isBuiltIn(l.id) ? '' : `<button class="btn-secondary small" onclick="deleteSideList('${id}')" style="color:var(--red)">حذف</button>`}
      </header>
      <div class="fields">
        <label class="form-group"><span class="form-label">اسم القائمة</span><input class="form-input" maxlength="40" value="${escHtml(l.name)}" ${set('name', 'this.value')}></label>
        <label class="form-group"><span class="form-label">أخبار القائمة</span><select class="form-select" ${set('source', 'this.value')} ${isBuiltIn(l.id) ? 'disabled' : ''}>${LIST_SOURCES.map(s => option(s.value, s.label, l.source)).join('')}</select></label>
        ${l.source === 'cat' ? `<label class="form-group"><span class="form-label">القسم</span><select class="form-select" ${set('cat', 'this.value')}>${option('', 'اختر القسم', l.cat)}${cats.map(c => option(c, c, l.cat)).join('')}</select></label>` : ''}
        <label class="form-group"><span class="form-label">${l.source === 'events' ? 'عدد المواعيد' : 'عدد الأخبار'}</span><input class="form-input" type="number" min="1" max="${LIST_MAX}" value="${l.count}" ${set('count', 'this.value')}></label>
        <div class="form-group"><span class="form-label">لون خلفية العنوان</span><div style="display:flex;align-items:center;gap:8px">
          <input type="color" aria-label="لون خلفية عنوان «${escHtml(l.name)}»" value="${escHtml(l.color || brand)}" ${set('color', 'this.value')} style="width:44px;height:36px;border:none;cursor:pointer;background:none">
          <button class="btn-secondary small" data-default onclick="updateSideList('${id}','color','')" ${l.color ? '' : 'hidden'}>لون الموقع</button>
          <span class="is-default" style="font-size:12px;color:var(--text-dim)" ${l.color ? 'hidden' : ''}>لون الموقع</span>
        </div></div>
      </div>
      ${l.source === 'events' ? _eventsHtml(l) : ''}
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
    row.querySelector('.hint').dataset.state = _state(now);
    row.querySelector('[data-default]').hidden = !now.color;
    row.querySelector('.is-default').hidden = !!now.color;
    row.querySelector('input[type=number]').value = now.count;
    row.querySelector('input[maxlength]').value = now.name;
  }
  const saved = clean.find(x => x.id === id);
  window.showToast?.(_state(saved) === 'empty' && id !== 'readers' ? `تم الحفظ. لن تظهر «${saved.name}» على الموقع حتى تكون فيها ${saved.source === 'events' ? 'مواعيد' : 'أخبار'}` : 'تم الحفظ');
};
// ── COMING DATES ──────────────────────────────────────────────────
window.updateSideEvent = (id, i, field, input) => {
  const lists = _lists(), l = lists.find(x => x.id === id), e = l?.events?.[i];
  if (!e) return;
  const typed = input.value.trim();
  e[field] = typed;
  const clean = sideLists({ side_lists: lists }), now = clean.find(x => x.id === id), row = _row(id);
  _host.save(clean);
  // Only the changed parts: redrawing here would lose a click made while leaving a field.
  input.value = now.events[i][field];
  if (field === 'date') row.querySelector(`[data-event="${i}"] input[onchange*="'end'"]`).value = now.events[i].end;
  row.querySelector('.hint').textContent = _hint(now);
  row.querySelector('.hint').dataset.state = _state(now);
  window.showToast?.(typed && !now.events[i][field] ? (field === 'url' ? 'لم يُحفظ الرابط. يجب أن يبدأ بـ https://' : 'آخر يوم يجب أن يكون بعد يوم البداية') : isOver(now.events[i]) ? 'تم الحفظ. هذا الموعد انتهى فلن يظهر على الموقع' : 'تم الحفظ');
};
window.addSideEvent = id => {
  const lists = _lists(), l = lists.find(x => x.id === id);
  if (!l) return;
  l.events = [...(l.events || []), { date: '', end: '', title: '', place: '', url: '' }];
  _save(lists);
  _row(id).querySelector(`[data-event="${l.events.length - 1}"] input`)?.focus();
};
window.deleteSideEvent = (id, i) => {
  const lists = _lists(), l = lists.find(x => x.id === id), e = l?.events?.[i];
  if (!e || (e.title && !confirm(`هل تريد حذف الموعد «${e.title}»؟`))) return;
  l.events.splice(i, 1);
  _save(lists);
  window.showToast?.('حُذف الموعد');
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
  if (!l || isBuiltIn(id) || !confirm(`هل تريد حذف قائمة «${l.name}»؟ ${l.source === 'events' ? 'ستُحذف مواعيدها معها.' : 'لن تُحذف أخبارها.'}`)) return;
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
