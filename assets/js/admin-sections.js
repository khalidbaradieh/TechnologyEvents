// ================================================================
// assets/js/admin-sections.js — «أقسام الأخبار» in the panel: the fixed
// blocks of the home page («الأقسام المدمجة»), the sections you make
// («الأقسام المخصصة»), and the tick boxes for them in the story form.
// A field is saved when you leave it, never while you are typing.
// ================================================================

import { db }              from '/modules/firebase.js';
import { siteChanged }     from '/modules/rev.js';
import { doc, setDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { DB }              from '/config.js';
import { escHtml, escJs }  from '/modules/sanitize.js';
import { customSections, sectionStories, inSection, homeBlocks, HOME_BLOCKS, SECTION_SOURCES, SECTION_MAX } from '/modules/sections.js';

const LAYOUTS = [
  { value: 'scroll',   label: 'تمرير أفقي' },
  { value: 'grid',     label: 'شبكة بطاقات' },
  { value: 'list',     label: 'قائمة عمودية' },
  { value: 'featured', label: 'خبر كبير مع أخبار جانبية' },
];
const LOCATIONS = [
  { value: 'after-hero',     label: 'بعد الخبر الرئيسي' },
  { value: 'after-trending', label: 'بعد آخر الأخبار' },
  { value: 'after-grid',     label: 'بعد المزيد من الأخبار' },
  { value: 'before-footer',  label: 'قبل التذييل' },
];
const SORTS = [
  { value: 'newest', label: 'الأحدث أولاً' },
  { value: 'views',  label: 'الأكثر قراءة' },
];

const $ = id => document.getElementById(id);
const REF = () => doc(db, DB.SETTINGS, 'custom_sections');
let _host = { cats: () => [], news: () => [], views: () => ({}), site: () => ({}), homeChanged() {} };
let _saved = [], _home = {}, _loaded = false, _stop = null;

export function initSections(host) { _host = host; }
const _sections = () => customSections(_saved, _host.news());

async function _save(list) {
  const before = _saved;
  _saved = list;
  try { await setDoc(REF(), { items: list }, { merge: true }); siteChanged(); return true; }
  catch (e) {
    console.warn('[Sections]', e);
    _saved = before; _render();
    window.showToast?.('لم يُحفظ التغيير. تحقق من صلاحيتك ومن الاتصال');
    return false;
  }
}

// ── THE FIXED BLOCKS ──────────────────────────────────────────────
/** The settings of these blocks now, as the site uses them. */
export const homeNow = () => homeBlocks(_home, _host.site());
const BLOCKS = [ // in the order of the home page
  { id: 'hero', name: 'الخبر الرئيسي', about: 'أحدث خبر، أو الخبر الذي تثبّته في البانر', off: 'مخفي، ويظهر خبره أول القائمة التي تليه', fields: {
    height: 'ارتفاع الخبر بالبكسل (300 إلى 640)', excerpt: 'ملخص الخبر' } },
  { id: 'latest', name: 'آخر الأخبار', about: 'تبدأ بالأخبار المثبّتة ثم الأحدث', off: 'مخفي، وتظهر أخباره في قائمة «المزيد من الأخبار»', fields: {
    name: 'العنوان', count: 'عدد الأخبار (1 إلى 15)', columns: 'أخبار كل صف على الحاسوب' } },
  { id: 'topics', name: 'شريط المواضيع', about: 'يختار منه القارئ مواضيع قائمة «المزيد من الأخبار»', off: 'مخفي عن الزوار', fields: { name: 'العنوان' } },
  { id: 'more', name: 'المزيد من الأخبار', about: 'بقية الأخبار، وزر «عرض المزيد» يضيف العدد نفسه كل مرة', off: 'مخفي مع شريط المواضيع، وتبقى القوائم الجانبية', fields: {
    name: 'العنوان', count: 'عدد الأخبار (1 إلى 30)' } },
];
function _blockHint(b, now) {
  if (!now[b.id].active) return b.off;
  if (b.id === 'topics' && !now.more.active) return 'لا يظهر لأن «المزيد من الأخبار» مخفي';
  const { count, columns } = now[b.id];
  return b.id === 'latest' && count % columns ? `${b.about}. الصف الأخير غير مكتمل على الحاسوب` : b.about;
}
const _blockState = (b, now) => !now[b.id].active ? 'off' : b.id === 'topics' && !now.more.active ? 'empty' : 'on';

export function renderBuiltInSections() {
  const cont = $('builtin-sections-list');
  if (!cont) return;
  const now = homeNow(), off = _loaded ? '' : 'disabled';
  cont.innerHTML = BLOCKS.map(b => {
    const set = (field, value = 'this.value') => `data-field="${field}" onchange="updateHomeBlock('${b.id}','${field}',${value})" ${off}`;
    const select = (field, options) => `<select class="form-select" ${set(field, field === 'excerpt' ? "this.value==='1'" : undefined)}>${options.map(([v, label]) =>
      `<option value="${v}"${Number(now[b.id][field]) === v ? ' selected' : ''}>${label}</option>`).join('')}</select>`;
    const control = field => {
      const v = now[b.id][field], limits = HOME_BLOCKS[b.id][field];
      if (field === 'name') return `<input class="form-input" maxlength="40" value="${escHtml(v)}" placeholder="${escHtml(limits)}" ${set(field)}>`;
      if (field === 'excerpt') return select(field, [[1, 'ظاهر'], [0, 'مخفي']]);
      if (field === 'columns') return select(field, [[2, 'خبران'], [3, 'ثلاثة أخبار'], [4, 'أربعة أخبار']]);
      return `<input class="form-input" type="number" min="${limits[1]}" max="${limits[2]}"${field === 'height' ? ' step="10"' : ''} value="${v}" ${set(field)}>`;
    };
    return `<section class="side-list-row" data-block="${b.id}">
      <header>
        <label class="switch"><input type="checkbox" role="switch" aria-label="إظهار «${b.name}»" ${now[b.id].active ? 'checked' : ''} ${set('active', 'this.checked')}><span></span></label>
        <strong style="font-size:14px;color:var(--text)">${b.name}</strong>
        <span class="hint" data-state="${_blockState(b, now)}">${escHtml(_blockHint(b, now))}</span>
      </header>
      <div class="fields">${Object.entries(b.fields).map(([field, label]) => `<label class="form-group"><span class="form-label">${label}</span>${control(field)}</label>`).join('')}</div>
    </section>`;
  }).join('');
}

/** Only the texts and values change: drawing the rows again would lose what you type in the next field. */
function _syncBlocks() {
  const now = homeNow();
  for (const b of BLOCKS) {
    const row = document.querySelector(`[data-block="${b.id}"]`);
    if (!row) return;
    row.querySelector('.hint').textContent = _blockHint(b, now);
    row.querySelector('.hint').dataset.state = _blockState(b, now);
    row.querySelectorAll('[data-field]').forEach(el => {
      const v = now[b.id][el.dataset.field];
      if (el.type === 'checkbox') el.checked = v; else if (el !== document.activeElement) el.value = typeof v === 'boolean' ? Number(v) : v;
    });
  }
  _host.homeChanged();
}

export async function updateHomeBlock(id, field, value) {
  if (!_loaded || !(field in (HOME_BLOCKS[id] || {}))) return;
  const before = _home, limits = HOME_BLOCKS[id][field];
  const now = homeBlocks({ ..._home, [id]: { ..._home[id], [field]: value } }, _host.site())[id][field];
  _home = { ..._home, [id]: { ..._home[id], [field]: now } };
  const el = document.querySelector(`[data-block="${id}"] [data-field="${field}"]`);
  if (el && el.type !== 'checkbox' && typeof now !== 'boolean') el.value = now;
  _syncBlocks();
  try { await setDoc(REF(), { home: { [id]: { [field]: now } } }, { merge: true }); siteChanged(); }
  catch (e) {
    console.warn('[Sections]', e);
    _home = before; renderBuiltInSections(); _host.homeChanged();
    return window.showToast?.('لم يُحفظ التغيير. تحقق من صلاحيتك ومن الاتصال');
  }
  const block = BLOCKS.find(b => b.id === id);
  window.showToast?.(Array.isArray(limits) && Number(value) !== now ? `تم حفظ ${now}. المسموح من ${limits[1]} إلى ${limits[2]}`
    : field === 'active' ? (now ? `«${block.name}» ظاهر الآن على الموقع` : `أُخفي «${block.name}» عن الموقع`) : 'تم الحفظ');
}

// ── YOUR SECTIONS ─────────────────────────────────────────────────
const _count = s => s.active ? sectionStories(s, _host.news(), _host.views()).length : 0;
const _state = s => !s.active ? 'off' : _count(s) ? 'on' : 'empty';

/** What visitors see of this section now, and what to do when they see nothing. */
function _hint(s) {
  if (!s.active) return 'مخفي عن الزوار';
  const n = _count(s);
  if (n) return `ظاهر في الصفحة الرئيسية ${(LOCATIONS.find(l => l.value === s.location) || LOCATIONS[2]).label}، عدد أخباره: ${n}`;
  if (s.source === 'cat') return s.cat ? 'لا يظهر على الموقع لأن هذا القسم بلا أخبار منشورة' : 'لا يظهر على الموقع حتى تختار القسم';
  return `لا يظهر على الموقع لأنه بلا أخبار. افتح خبراً منشوراً للتعديل وحدد خانة «${s.name}»، أو غيّر «أخبار القسم»`;
}
const _colors = s => s.color ? `--title-bg:${s.color};--title-text:${window.siteTheme.textOn(s.color)}` : '';

function _render() {
  _syncForm();
  const box = $('custom-sections-list');
  if (!box) return;
  const list = _sections(), brand = getComputedStyle(document.body).getPropertyValue('--brand').trim();
  if (!list.length) {
    box.innerHTML = '<p class="stats-empty">لا توجد أقسام مخصصة بعد. اضغط «إضافة قسم» للإنشاء.</p>';
    return;
  }
  const option = (o, now) => `<option value="${escHtml(o.value)}"${o.value === now ? ' selected' : ''}>${escHtml(o.label)}</option>`;
  box.innerHTML = list.map(s => {
    const id = escJs(s.id), set = (field, value = 'this.value') => `onchange="updateSection('${id}','${field}',${value})"`;
    const field = (label, control) => `<label class="form-group"><span class="form-label">${label}</span>${control}</label>`;
    const select = (name, options, now) => `<select class="form-select" ${set(name)}>${options.map(o => option(o, now)).join('')}</select>`;
    const cats = [...new Set([s.cat, ..._host.cats()])].filter(Boolean).map(c => ({ value: c, label: c }));
    return `<section class="side-list-row" data-section="${escHtml(s.id)}">
      <header>
        <label class="switch"><input type="checkbox" role="switch" aria-label="إظهار «${escHtml(s.name)}»" ${s.active ? 'checked' : ''} ${set('active', 'this.checked')}><span></span></label>
        <span class="title-sample" style="${_colors(s)}">${escHtml(s.name)}</span>
        <span class="hint" data-state="${_state(s)}">${escHtml(_hint(s))}</span>
        <button class="btn-secondary small" onclick="deleteSection('${id}')" style="color:var(--red)">حذف</button>
      </header>
      <div class="fields">
        ${field('اسم القسم', `<input class="form-input" data-field="name" maxlength="60" value="${escHtml(s.name)}" ${set('name')}>`)}
        ${field('أخبار القسم', select('source', SECTION_SOURCES, s.source))}
        ${s.source === 'cat' ? field('القسم', select('cat', [{ value: '', label: 'اختر القسم' }, ...cats], s.cat)) : ''}
        ${field('موقع الظهور', select('location', LOCATIONS, s.location))}
        ${field('طريقة العرض', select('layout', LAYOUTS, s.layout))}
        ${field('ترتيب الأخبار', select('sort', SORTS, s.sort))}
        ${field('عدد الأخبار', `<input class="form-input" data-field="maxItems" type="number" min="1" max="${SECTION_MAX}" value="${s.maxItems}" ${set('maxItems')}>`)}
        ${field('وصف (اختياري)', `<input class="form-input" data-field="description" maxlength="200" value="${escHtml(s.description || '')}" placeholder="يظهر تحت اسم القسم" ${set('description')}>`)}
        <div class="form-group"><span class="form-label">لون خلفية العنوان</span><div style="display:flex;align-items:center;gap:8px">
          <input type="color" aria-label="لون خلفية عنوان «${escHtml(s.name)}»" value="${escHtml(s.color || brand)}" ${set('color')} style="width:44px;height:36px;border:none;cursor:pointer;background:none">
          ${s.color ? `<button class="btn-secondary small" onclick="updateSection('${id}','color','')">بلا لون</button>` : '<span style="font-size:12px;color:var(--text-dim)">بلا لون</span>'}
        </div></div>
      </div>
    </section>`;
  }).join('');
}

export async function addSection() {
  if (!_loaded) return;
  const id = 'section_' + Date.now();
  const saved = _save([..._saved, { id, newsFlag: id, name: 'قسم جديد', description: '', source: 'newest', cat: '', layout: 'scroll',
    location: 'after-trending', sort: 'newest', maxItems: 8, color: '', active: false, showTitle: true, createdAt: new Date().toISOString() }]);
  _render();
  document.querySelector(`[data-section="${id}"] [data-field=name]`)?.select();
  if (await saved) window.showToast?.('أُضيف القسم. اكتب اسمه، واختر أخباره، ثم فعّله');
}
export async function updateSection(id, field, value) {
  const now = _sections().find(s => s.id === id);
  if (!now) return;
  // The source is written with every change, so ticking a story later does not change it by itself.
  const saved = _save(_saved.map(s => s.id === id ? { ...s, source: now.source, color: now.color, [field]: field === 'maxItems' ? Number(value) : value } : s));
  const s = _sections().find(x => x.id === id), row = document.querySelector(`[data-section="${CSS.escape(id)}"]`);
  if (field === 'source' || field === 'color') _render();
  else if (row) {
    // Only this row changes: drawing the page again would lose what you type in the next field.
    row.querySelector('.title-sample').textContent = s.name;
    row.querySelector('.hint').textContent = _hint(s);
    row.querySelector('.hint').dataset.state = _state(s);
    row.querySelector('[data-field=name]').value = field === 'name' ? s.name : row.querySelector('[data-field=name]').value;
    if (field === 'maxItems') row.querySelector('[data-field=maxItems]').value = s.maxItems;
    _syncForm();
  }
  if (await saved) window.showToast?.(_state(s) === 'empty' ? `تم الحفظ. لن يظهر «${s.name}» على الموقع حتى تكون فيه أخبار`
    : field === 'active' ? (s.active ? `«${s.name}» ظاهر الآن على الموقع` : `أُخفي «${s.name}» عن الموقع`) : 'تم الحفظ');
}
export async function deleteSection(id) {
  const s = _sections().find(x => x.id === id);
  if (!s || !confirm(`هل تريد حذف قسم «${s.name}»؟ لن تُحذف أخباره.`)) return;
  const saved = _save(_saved.filter(x => x.id !== id));
  _render();
  if (await saved) window.showToast?.('حُذف القسم');
}

// ── THE STORY FORM ────────────────────────────────────────────────
const _boxes = () => [...document.querySelectorAll('#n-custom-sections-wrap input')];

/** One tick box for each visible section filled by hand. */
function _syncForm() {
  const wrap = $('n-custom-sections-wrap');
  if (!wrap) return;
  const list = _sections().filter(s => s.active && s.source === 'marked'), on = new Set(_boxes().filter(b => b.checked).map(b => b.value));
  wrap.style.display = list.length ? '' : 'none';
  wrap.innerHTML = list.length ? `<label class="form-label">إظهار في الأقسام المخصصة</label>
    <div style="background:var(--dark-3);border:1px solid var(--border-dim);border-radius:var(--radius);padding:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px">
      ${list.map(s => `<label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px">
        <input type="checkbox" value="${escHtml(s.id)}" style="width:14px;height:14px"${on.has(s.id) ? ' checked' : ''}><span>${escHtml(s.name)}</span></label>`).join('')}
    </div>` : '';
}
/** { section: true|false } for the boxes in the form; other sections of the story stay as they are. */
export const checkedSections = () => Object.fromEntries(_boxes().map(b => [_saved.find(s => s.id === b.value)?.newsFlag || b.value, b.checked]));
export function setStorySections(story) {
  _syncForm();
  _boxes().forEach(b => { b.checked = !!story && inSection(story, _saved.find(s => s.id === b.value) || { id: b.value }); });
}

export function initAdminSections() {
  renderBuiltInSections();
  _render();
  _stop ??= onSnapshot(REF(), snap => {
    if (snap.metadata.hasPendingWrites) return; // our own change, already on the page
    _saved = snap.data()?.items || []; _home = snap.data()?.home || {}; _loaded = true;
    if (!$('builtin-sections-list')?.contains(document.activeElement)) renderBuiltInSections();
    _host.homeChanged();
    if (!$('custom-sections-list')?.contains(document.activeElement)) _render(); else _syncForm();
  }, e => { console.warn('[Sections]', e); _stop = null; });
}

// ── THE THREE PARTS OF THE PAGE ───────────────────────────────────
const PARTS = ['main', 'side', 'own'];
export function showHomePart(part) {
  for (const p of PARTS) {
    const tab = $(`home-tab-${p}`), on = p === part;
    tab.setAttribute('aria-selected', on);
    tab.tabIndex = on ? 0 : -1;
    $(`home-part-${p}`).hidden = !on;
  }
}
document.querySelector('.home-parts')?.addEventListener('keydown', e => {
  const step = { ArrowLeft: 1, ArrowRight: -1 }[e.key], at = PARTS.findIndex(p => e.target.id === `home-tab-${p}`); // right to left
  if (!step || at < 0) return;
  e.preventDefault();
  const next = PARTS[(at + step + PARTS.length) % PARTS.length];
  showHomePart(next); $(`home-tab-${next}`).focus();
});

window.showHomePart = showHomePart;
window.updateHomeBlock = updateHomeBlock;
window.addSection = addSection;
window.updateSection = updateSection;
window.deleteSection = deleteSection;
