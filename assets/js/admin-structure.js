// ================================================================
// assets/js/admin-structure.js — «هيكل الموقع» in the panel: the links of the
// top menu and the buttons beside it, the look of the home page and of the others, the buttons
// of a story page, the footer with the newsletter, and the general settings.
// The sections, its first tab, are in admin.js. Each tab has its own permission.
// A field is saved when you leave it, never while you are typing.
// ================================================================

import { escHtml, cleanHtml, safeUrl } from '/modules/sanitize.js';
import { partTabs } from '/assets/js/admin-tabs.js';
import { DESIGN, designSettings, designClasses, PAGE_DESIGN, pageDesign, pageClasses, generalSettings } from '/modules/sections.js';

const $ = id => document.getElementById(id);
const copy = v => JSON.parse(JSON.stringify(v));
// read(): the saved settings; save(keys): true when the database took them
let _host = { read: () => ({}), save: async () => false, control() {}, home: () => ({}) };
export function initStructure(host) { _host = host; }

const _toast = text => window.showToast?.(text);
async function _save(keys, said = 'تم الحفظ') {
  if (await _host.save(keys)) _toast(said);
}

// ── Pieces used in every row ──────────────────────────────────────
const _switch = (on, label, call) => `<label class="switch"><input type="checkbox" role="switch" aria-label="${escHtml(label)}" ${on ? 'checked' : ''} onchange="${call}"><span></span></label>`;
const _field = (label, control) => `<label class="form-group"><span class="form-label">${label}</span>${control}</label>`;
const _input = (value, call, more = '') => `<input class="form-input" value="${escHtml(value ?? '')}" onchange="${call}" ${more}>`;
const _moves = (call, i, last, name) => `
  <button class="btn-view" onclick="${call(-1)}" ${i === 0 ? 'disabled' : ''} aria-label="تقديم ${escHtml(name)}" title="تقديم">↑</button>
  <button class="btn-view" onclick="${call(1)}" ${i === last ? 'disabled' : ''} aria-label="تأخير ${escHtml(name)}" title="تأخير">↓</button>`;
const _hint = (state, text) => `<span class="hint" data-state="${state}">${escHtml(text)}</span>`;
const _swap = (list, i, step) => { const to = i + step; if (!list[i] || !list[to]) return false; [list[i], list[to]] = [list[to], list[i]]; return true; };
/** An address people can open: a full one, or a page of this site that starts with «/». */
const _address = v => { const s = String(v ?? '').trim(); return /^(https?:\/\/|mailto:|tel:|\/(?!\/))/i.test(s) ? safeUrl(s) : ''; };
const BAD_ADDRESS = 'لم يُحفظ الرابط. يجب أن يبدأ بـ https:// أو / لصفحة من الموقع';

// ── THE TOP MENU: nav_menu ────────────────────────────────────────
// «الرئيسية» is always first, then the sections, then these links.
function _nav() {
  const all = copy(_host.read().nav_menu || []).filter(l => l && l.type !== 'cat'); // older menus still list the sections
  return { home: all.find(l => l.type === 'home') || { label: 'الرئيسية', cat: 'الكل', type: 'home' }, links: all.filter(l => l.type !== 'home') };
}
const _saveNav = (nav, said) => _save({ nav_menu: [nav.home, ...nav.links] }, said);
const _navReady = l => l.label?.trim() && (l.type === 'allnews' || _address(l.cat));

function renderNavMenu() {
  const { home, links } = _nav(), last = links.length - 1;
  $('nav-menu-editor').innerHTML = `<section class="side-list-row">
      <header><strong class="row-name">الرابط الأول</strong>${_hint('on', 'يفتح الصفحة الرئيسية، ويظهر دائماً')}</header>
      <div class="fields">${_field('الاسم', _input(home.label?.trim(), 'updateNavHome(this)', 'maxlength="30" placeholder="الرئيسية"'))}</div>
    </section>` + links.map((l, i) => `<section class="side-list-row" data-nav="${i}">
      <header>
        ${_switch(l.active !== false, `إظهار «${l.label}»`, `updateNavItem(${i},'active',this)`)}
        <strong class="row-name">${escHtml(l.label || 'رابط بلا اسم')}</strong>
        ${l.active === false ? _hint('off', 'مخفي عن الزوار') : _navReady(l) ? _hint('on', 'ظاهر بعد الأقسام') : _hint('empty', 'لن يظهر حتى تكتب اسمه ورابطه')}
        <span class="row-tools">${_moves(s => `moveNavItem(${i},${s})`, i, last, l.label)}<button class="btn-del" onclick="deleteNavItem(${i})">حذف</button></span>
      </header>
      <div class="fields">
        ${_field('الاسم', _input(l.label, `updateNavItem(${i},'label',this)`, 'maxlength="30"'))}
        ${_field('يفتح', `<select class="form-select" onchange="updateNavItem(${i},'type',this)"><option value="url">رابطاً تكتبه</option><option value="allnews"${l.type === 'allnews' ? ' selected' : ''}>صفحة كل الأخبار</option></select>`)}
        ${l.type === 'allnews' ? '' : _field('الرابط', _input(l.cat || l.url, `updateNavItem(${i},'cat',this)`, 'dir="ltr" placeholder="https://… أو /about"'))}
      </div>
    </section>`).join('');
}
const HEADER = { // savePageControl's name, the key in site_buttons, what the reader sees
  search: ['search-box', 'البحث', 'يفتح البحث في الأخبار'], push: ['push-btn', 'جرس التنبيهات', 'إيقافه يوقف أيضاً إرسال تنبيهات الأخبار العاجلة إلى الهواتف'],
  theme: ['theme-btn', 'الوضع الداكن والفاتح', 'يغيّر القارئ وضع الموقع بنفسه'], subscribe: ['subscribe-btn', 'زر الاشتراك', 'ينقل القارئ إلى النشرة البريدية'],
};
function renderHeaderButtons() {
  const s = _host.read(), on = s.site_buttons || {};
  $('header-buttons-editor').innerHTML = Object.entries(HEADER).map(([key, [id, name, about]]) => `<section class="side-list-row one-line">
    <header>${_switch(on[id] !== false, `إظهار «${name}»`, `showHeaderButton('${key}',this)`)}<strong class="row-name">${name}</strong>
      ${on[id] !== false ? _hint('on', about) : _hint('off', key === 'push' ? 'مخفي، ولا يُرسل أي تنبيه إلى الهواتف' : 'مخفي عن الزوار')}
      ${key === 'subscribe' ? `<span class="row-tools"><input class="form-input" aria-label="النص على زر الاشتراك" title="النص على الزر" maxlength="24" value="${escHtml(s.subscribe_text || '')}" placeholder="النشرة البريدية" onchange="updateSiteText('subscribe_text',this)"></span>` : ''}</header>
  </section>`).join('');
}
window.showHeaderButton = (key, el) => { _host.control(key, el.checked); _keepFocus(renderHeaderButtons); };
/** A text of the site that goes back to the written one when emptied. */
window.updateSiteText = (key, el) => { el.value = el.value.trim(); _save({ [key]: el.value }); };
window.updateNavHome = el => { const nav = _nav(); nav.home.label = el.value.trim() || 'الرئيسية'; el.value = nav.home.label; _saveNav(nav); };
window.updateNavItem = (i, field, el) => {
  const nav = _nav(), l = nav.links[i];
  if (!l) return;
  const v = el.type === 'checkbox' ? el.checked : el.value.trim();
  if (field === 'cat' && v && !_address(v)) { el.value = l.cat || ''; return _toast(BAD_ADDRESS); }
  l[field] = v;
  _saveNav(nav, field === 'active' ? (v ? 'الرابط ظاهر في القائمة' : 'أُخفي الرابط من القائمة') : 'تم الحفظ');
  _keepFocus(renderNavMenu);
};
window.addNavMenuItem = () => {
  const nav = _nav();
  nav.links.push({ label: 'رابط جديد', cat: '', type: 'url', active: true });
  _saveNav(nav, 'أُضيف الرابط. اكتب اسمه وعنوانه');
  renderNavMenu();
  document.querySelector(`[data-nav="${nav.links.length - 1}"] input.form-input`)?.select();
};
window.moveNavItem = (i, step) => { const nav = _nav(); if (_swap(nav.links, i, step)) { _saveNav(nav, 'تم حفظ الترتيب'); renderNavMenu(); } };
window.deleteNavItem = i => {
  const nav = _nav(), l = nav.links[i];
  if (!l || (_navReady(l) && !confirm(`هل تريد حذف الرابط «${l.label}» من القائمة؟`))) return;
  nav.links.splice(i, 1); _saveNav(nav, 'حُذف الرابط'); renderNavMenu();
};

/** Draw again after the click that ended the typing, and stay in the same field. */
function _keepFocus(draw) {
  setTimeout(() => {
    const page = $('page-site-structure'), all = () => [...page.querySelectorAll('input, select, button, summary, [contenteditable]')], at = all().indexOf(document.activeElement);
    const typed = document.activeElement?.value, from = document.activeElement?.selectionStart, call = document.activeElement?.getAttribute('onchange');
    draw();
    const same = all()[at];
    if (at < 0 || !same || same.getAttribute('onchange') !== call) return;
    if (typed !== undefined && same.type !== 'checkbox') same.value = typed;
    same.focus({ preventScroll: true });
    if (from != null) try { same.setSelectionRange(from, from); } catch (_) { /* not a text field */ }
  }, 200);
}

// ── THE STORY PAGE: interactions, interaction_labels, interaction_order ──
const BUTTONS = { // the names as site.html has them
  like: ['إعجاب', 'مع عدد الإعجابات'], bookmark: ['حفظ', 'يحفظ الخبر في «المفضلة»'], share: ['مشاركة', 'قائمة المشاركة في جهاز القارئ'],
  whatsapp: ['واتساب', 'مشاركة على واتساب'], twitter: ['X', 'مشاركة على إكس'], facebook: ['فيسبوك', 'مشاركة على فيسبوك'],
  copy: ['نسخ الرابط', 'ينسخ رابط الخبر'], print: ['طباعة', 'يطبع الخبر'],
};
const _order = () => { const known = Object.keys(BUTTONS), saved = (_host.read().interaction_order || []).filter(k => known.includes(k)); return [...new Set([...saved, ...known])]; };

function renderStoryPage() {
  const s = _host.read(), on = s.interactions || {}, names = s.interaction_labels || {}, order = _order();
  $('interactions-editor').innerHTML = order.map((k, i) => `<section class="side-list-row one-line">
    <header>
      ${_switch(on[k] !== false, `إظهار زر «${BUTTONS[k][0]}»`, `updateInteraction('${k}',this)`)}
      <strong class="row-name">${BUTTONS[k][0]}</strong>
      ${on[k] === false ? _hint('off', 'مخفي عن الزوار') : _hint('on', BUTTONS[k][1])}
      <span class="row-tools"><input class="form-input" aria-label="النص على زر «${BUTTONS[k][0]}»" title="النص على الزر" maxlength="24" value="${escHtml((names[k] || '').trim())}" placeholder="${BUTTONS[k][0]}" onchange="updateInteractionLabel('${k}',this)">
      ${_moves(step => `moveInteraction('${k}',${step})`, i, order.length - 1, BUTTONS[k][0])}</span>
    </header>
  </section>`).join('');
}
window.updateInteraction = (key, el) => {
  _save({ interactions: { ..._host.read().interactions, [key]: el.checked } }, el.checked ? 'ظاهر الآن في صفحة الخبر' : 'أُخفي من صفحة الخبر');
  _keepFocus(renderStoryPage);
};
window.updateInteractionLabel = (key, el) => {
  const v = el.value.trim();
  _save({ interaction_labels: { ..._host.read().interaction_labels, [key]: v === BUTTONS[key][0] ? '' : v } });
};
window.moveInteraction = (key, step) => { const order = _order(); if (_swap(order, order.indexOf(key), step)) { _save({ interaction_order: order }, 'تم حفظ الترتيب'); renderStoryPage(); } };
window.restoreInteractionDefaults = () => {
  if (!confirm('هل تريد إظهار كل الأزرار وإعادة أسمائها وترتيبها إلى الأصل؟')) return;
  const { related } = _host.read().interactions || {}; // an older choice for «أخبار ذات صلة», which is on another page now
  _save({ interactions: related === undefined ? {} : { related }, interaction_labels: {}, interaction_order: [] }, 'أُعيد الضبط');
  renderStoryPage();
};

// ── THE FOOTER ────────────────────────────────────────────────────
const _links = (...rows) => rows.map(([id, label, url = '']) => ({ id, label, url, active: true, content: '' }));
const COLUMNS = {
  sections: { name: 'الأقسام', key: 'sections' },
  company:  { name: 'الموقع', key: 'footer_company', links: _links([1, 'من نحن'], [2, 'فريق التحرير'], [6, 'سياسة التحرير'], [7, 'التصحيحات'], [3, 'أعلن معنا'], [4, 'سياسة الخصوصية'], [5, 'تواصل معنا']) },
  more:     { name: 'المزيد', key: 'footer_more', links: _links([1, 'النشرة البريدية'], [2, 'خلاصة RSS', '/rss.xml'], [3, 'خريطة الموقع', '/sitemap.xml'], [4, 'شروط الاستخدام'], [5, 'سياسة الكوكيز'], [6, 'إمكانية الوصول']) },
};
const _col = col => copy(_host.read()[COLUMNS[col].key] || COLUMNS[col].links);
const _saveCol = (col, items, said) => _save({ [COLUMNS[col].key]: items }, said);
const IN_LAST_LINE = /سياسة (الخصوصية|الكوكيز)|شروط|إمكانية الوصول/; // as in site-ui.js
const _open = new Set(); // the links whose details are open

function _linkRow(col, l, i, last) {
  const at = `'${col}',${i}`, name = (l.label || '').trim() || 'رابط بلا اسم';
  const hint = l.active === false ? _hint('off', 'مخفي عن الزوار') : _hint('on', IN_LAST_LINE.test(name) ? 'في آخر سطر من الصفحة' : l.url ? 'يفتح رابطاً' : 'يفتح صفحة في الموقع');
  const tool = (cmd, text, title) => `<button type="button" class="rte-btn" title="${title}" aria-label="${title}" onmousedown="event.preventDefault()" onclick="footerRteCmd('${cmd}')">${text}</button>`;
  return `<details class="link-row" data-link="${col}-${l.id}" ${_open.has(`${col}-${l.id}`) ? 'open' : ''} ontoggle="footerLinkOpened(this)">
    <summary>
      ${_switch(l.active !== false, `إظهار «${name}»`, `updateFooterLink(${at},'active',this)`)}
      <strong class="row-name">${escHtml(name)}</strong>${hint}
      <span class="row-tools">${_moves(s => `event.preventDefault();moveFooterLink(${at},${s})`, i, last, name)}
        <span class="btn-edit">تعديل</span><button class="btn-del" onclick="event.preventDefault();deleteFooterLink(${at})">حذف</button></span>
    </summary>
    <div class="link-body">
      <div class="fields">
        ${_field('الاسم', _input(l.label, `updateFooterLink(${at},'label',this)`, 'maxlength="40"'))}
        ${_field('الرابط (اختياري)', _input(l.url, `updateFooterLink(${at},'url',this)`, 'dir="ltr" placeholder="https://… أو /latest"'))}
      </div>
      <div class="form-label">محتوى الصفحة، إذا تركت الرابط فارغاً. وإذا تركت المحتوى فارغاً يظهر النص الجاهز للصفحات المعروفة مثل «من نحن»</div>
      <div class="link-tools">${tool('bold', '<b>B</b>', 'عريض')}${tool('italic', '<i>I</i>', 'مائل')}${tool('underline', '<u>U</u>', 'تحته خط')}${tool('insertUnorderedList', '≡', 'قائمة نقطية')}${tool('insertOrderedList', '1.', 'قائمة مرقمة')}</div>
      <div class="link-text" contenteditable="true" role="textbox" aria-multiline="true" aria-label="محتوى صفحة «${escHtml(name)}»" onblur="updateFooterText(${at},this)">${cleanHtml(l.content || '')}</div>
    </div>
  </details>`;
}

function renderFooter() {
  const s = _host.read(), cols = s.footer_cols || {}, shown = s.site_buttons?.['site-footer'] !== false;
  $('footer-main').innerHTML = `<section class="side-list-row">
    <header>${_switch(shown, 'إظهار الفوتر', 'showFooter(this)')}<strong class="row-name">الفوتر</strong>${shown ? _hint('on', 'أسفل كل صفحات الموقع') : _hint('off', 'مخفي عن الزوار، ومعه نموذج النشرة البريدية')}</header>
    <div class="fields wide">
      ${_field('وصف الموقع', `<textarea class="form-textarea" maxlength="400" onchange="updateFooterText1('footer_desc',this)">${escHtml(s.footer_desc || '')}</textarea>`)}
      ${_field('نص حقوق النشر. السنة تتغير وحدها', _input(s.footer_copy, "updateFooterText1('footer_copy',this)", 'maxlength="160" placeholder="© ٢٠٢٦ العلوم والتقنية · جميع الحقوق محفوظة"'))}
    </div>
  </section>`;
  $('footer-columns').innerHTML = Object.entries(COLUMNS).map(([col, c]) => {
    const on = cols[col]?.active !== false, items = c.links ? _col(col) : [];
    return `<section class="side-list-row">
      <header>${_switch(on, `إظهار عمود «${c.name}»`, `updateFooterCol('${col}','active',this)`)}
        <strong class="row-name">عمود «${escHtml(cols[col]?.name || c.name)}»</strong>${on ? _hint('on', c.links ? 'ظاهر في الفوتر' : 'تختار أقسامه من تبويب «الأقسام والتصنيفات»') : _hint('off', c.links ? 'العمود مخفي. الشروط والسياسات تبقى في آخر الصفحة' : 'مخفي عن الزوار')}
        <span class="row-tools"><input class="form-input" aria-label="عنوان عمود «${c.name}»" title="عنوان العمود" maxlength="30" value="${escHtml(cols[col]?.name || '')}" placeholder="${c.name}" onchange="updateFooterCol('${col}','name',this)">
        ${c.links ? `<button class="btn-secondary" onclick="addFooterLink('${col}')">＋ إضافة رابط</button>` : ''}</span></header>
      ${c.links ? `<div class="link-rows">${items.map((l, i) => _linkRow(col, l, i, items.length - 1)).join('') || '<p class="hint">لا توجد روابط في هذا العمود، فلا يظهر.</p>'}</div>` : ''}
    </section>`;
  }).join('');
  renderNewsletter();
  renderSocial();
}
function renderNewsletter() {
  const s = _host.read(), on = s.site_buttons?.['site-newsletter'] !== false, footer = s.site_buttons?.['site-footer'] !== false;
  $('newsletter-editor').innerHTML = `<section class="side-list-row">
    <header>${_switch(on, 'إظهار نموذج النشرة البريدية', 'showNewsletter(this)')}<strong class="row-name">نموذج الاشتراك</strong>${!on ? _hint('off', 'مخفي عن الزوار') : footer ? _hint('on', 'أعلى الفوتر في كل صفحة') : _hint('empty', 'لا يظهر لأن الفوتر مخفي')}</header>
    <div class="fields wide">
      ${_field('العنوان', _input(s.newsletter_title, "updateSiteText('newsletter_title',this)", 'maxlength="120" placeholder="أهم أخبار العلوم والتقنية في رسالة واحدة كل أسبوع"'))}
      ${_field('النص تحت العنوان (اختياري)', `<textarea class="form-textarea" maxlength="300" onchange="updateSiteText('newsletter_sub',this)">${escHtml(s.newsletter_sub || '')}</textarea>`)}
    </div>
  </section>`;
}
window.showNewsletter = el => { _host.control('newsletter', el.checked); _keepFocus(renderFooter); };
window.showFooter = el => { _host.control('footer', el.checked); _keepFocus(renderFooter); };
window.updateFooterText1 = (key, el) => {
  const v = el.value.trim();
  if (!v) { el.value = _host.read()[key] || ''; return _toast('اكتب نصاً. الحقل الفارغ لا يُحفظ'); }
  _save({ [key]: v });
};
window.updateFooterCol = (col, field, el) => {
  const cols = _host.read().footer_cols || {}, v = field === 'active' ? el.checked : el.value.trim();
  _save({ footer_cols: { ...cols, [col]: { ...cols[col], [field]: v } } }, field === 'active' ? (v ? 'العمود ظاهر في الفوتر' : 'أُخفي العمود من الفوتر') : 'تم الحفظ');
  _keepFocus(renderFooter);
};
window.footerLinkOpened = el => { el.open ? _open.add(el.dataset.link) : _open.delete(el.dataset.link); };
window.updateFooterLink = (col, i, field, el) => {
  const items = _col(col), l = items[i];
  if (!l) return;
  const v = field === 'active' ? el.checked : el.value.trim();
  if (field === 'label' && !v) { el.value = l.label || ''; return _toast('اكتب اسم الرابط'); }
  if (field === 'url' && v && !_address(v) && !/^#filter:/.test(v)) { el.value = l.url || ''; return _toast(BAD_ADDRESS); }
  l[field] = v;
  _saveCol(col, items, field === 'active' ? (v ? 'الرابط ظاهر في الفوتر' : 'أُخفي الرابط من الفوتر') : 'تم الحفظ');
  _keepFocus(renderFooter);
};
window.updateFooterText = (col, i, el) => {
  const items = _col(col), text = el.textContent.trim() || el.querySelector('img') ? cleanHtml(el.innerHTML) : '';
  if (!items[i] || cleanHtml(items[i].content || '') === cleanHtml(el.innerHTML) || (!text && !items[i].content)) return;
  items[i].content = text;
  _saveCol(col, items, 'تم حفظ محتوى الصفحة');
};
window.footerRteCmd = cmd => { if (document.activeElement?.matches('.link-text')) document.execCommand(cmd); else _toast('اضغط داخل النص أولاً'); };
window.addFooterLink = col => {
  const items = _col(col), id = Date.now();
  items.push({ id, label: 'رابط جديد', url: '', active: false, content: '' });
  _open.add(`${col}-${id}`);
  _saveCol(col, items, 'أُضيف الرابط مخفياً. اكتب اسمه ثم أظهره');
  renderFooter();
  document.querySelector(`[data-link="${col}-${id}"] .link-body input`)?.select();
};
window.moveFooterLink = (col, i, step) => { const items = _col(col); if (_swap(items, i, step)) { _saveCol(col, items, 'تم حفظ الترتيب'); renderFooter(); } };
window.deleteFooterLink = (col, i) => {
  const items = _col(col), l = items[i];
  if (!l || !confirm(`هل تريد حذف «${(l.label || '').trim()}» من الفوتر؟${l.content ? ' سيُحذف محتوى صفحته معه.' : ''}`)) return;
  items.splice(i, 1); _saveCol(col, items, 'حُذف الرابط'); renderFooter();
};

// ── SOCIAL ACCOUNTS: social_media ─────────────────────────────────
const _social = () => copy(_host.read().social_media || ['تويتر/X', 'لينكدإن', 'يوتيوب', 'إنستغرام', 'فيسبوك', 'تيك توك'].map(name => ({ name, icon: '', url: '' })));
function renderSocial() {
  const list = _social(), last = list.length - 1;
  $('social-media-list').innerHTML = list.map((s, i) => `<section class="side-list-row one-line" data-social="${i}">
    <header>
      <input class="form-input" aria-label="اسم الحساب" maxlength="30" value="${escHtml(s.name || '')}" placeholder="الاسم" onchange="updateSocial(${i},'name',this)">
      <input class="form-input grow" aria-label="رابط حساب ${escHtml(s.name || '')}" dir="ltr" value="${escHtml(s.url || '')}" placeholder="https://…" onchange="updateSocial(${i},'url',this)">
      ${/^https?:/i.test(s.url || '') ? _hint('on', 'ظاهر') : _hint('empty', 'يظهر بعد إضافة رابطه')}
      <span class="row-tools">${_moves(step => `moveSocial(${i},${step})`, i, last, s.name)}<button class="btn-del" onclick="deleteSocial(${i})">حذف</button></span>
    </header>
  </section>`).join('') || '<p class="hint">لا توجد حسابات.</p>';
}
window.updateSocial = (i, field, el) => {
  const list = _social(), v = el.value.trim();
  if (!list[i]) return;
  if (field === 'url' && v && !/^https?:\/\/\S+$/i.test(v)) { el.value = list[i].url || ''; return _toast('لم يُحفظ الرابط. يجب أن يبدأ بـ https://'); }
  list[i][field] = v;
  _save({ social_media: list });
  _keepFocus(renderSocial);
};
window.addSocial = () => { const list = _social(); list.push({ name: '', icon: '', url: '' }); _save({ social_media: list }, 'أُضيف الحساب. اكتب اسمه ورابطه'); renderSocial(); document.querySelector(`[data-social="${list.length - 1}"] input`)?.focus(); };
window.moveSocial = (i, step) => { const list = _social(); if (_swap(list, i, step)) { _save({ social_media: list }, 'تم حفظ الترتيب'); renderSocial(); } };
window.deleteSocial = i => {
  const list = _social(), s = list[i];
  if (!s || (s.url && !confirm(`هل تريد حذف حساب «${s.name}»؟`))) return;
  list.splice(i, 1); _save({ social_media: list }, 'حُذف الحساب'); renderSocial();
};

// ── GENERAL and DESIGN: rows of switches, choices and numbers, settings/site → general and design ──
// [title, [[key, name, about, choices, the text while a switch is off]]]
const GENERAL_ROWS = [
  ['ما يظهر في البطاقات والقوائم', [
    ['cardCat', 'اسم القسم', 'في الخبر الرئيسي والبطاقات والقوائم'],
    ['cardDate', 'التاريخ', 'في الخبر الرئيسي والبطاقات والقوائم']]],
  ['ما يظهر داخل الخبر', [
    ['storyCat', 'اسم القسم', 'فوق العنوان'],
    ['storyAuthor', 'اسم الكاتب', 'تحت العنوان'],
    ['storyDate', 'تاريخ النشر', 'تحت العنوان'],
    ['storyUpdated', 'تاريخ آخر تحديث', 'تحت العنوان، إن عُدّل الخبر بعد نشره'],
    ['storyMinutes', 'مدة القراءة', 'تحت العنوان'],
    ['storyViews', 'عدد القراءات', 'تحت العنوان. تبقى الأعداد في الإحصائيات عند إخفائه'],
    ['storySummary', 'الملخص', 'فوق نص الخبر'],
    ['storyTags', 'الكلمات المفتاحية', 'أسفل نص الخبر'],
    ['storyTextsize', 'زرّا حجم الخط', 'أعلى الخبر']]],
  ['التنقل في الصفحة', [
    ['scrolltop', 'زر العودة للأعلى', 'يظهر عند النزول في الصفحة'],
    ['progress', 'شريط التقدم في القراءة', 'خط رفيع أعلى الخبر يبيّن كم بقي منه'],
    ['head', 'رأس الموقع عند النزول', 'الشعار والقائمة العلوية', { hide: 'يختفي ويعود عند الصعود', stay: 'يبقى ظاهراً' }]]],
  ['القراءة', [
    ['size', 'حجم خط الخبر عند فتحه', 'يبقى للقارئ اختياره إن غيّره بنفسه', { 0: 'صغير', 1: 'عادي', 2: 'كبير', 3: 'كبير جداً' }]]],
];
const SIZE = { small: 'صغير', normal: 'عادي', large: 'كبير' }, TALL = { short: 'قصير', normal: 'عادي', tall: 'طويل' };
const FAR = { tight: 'متقاربة', normal: 'عادية', loose: 'متباعدة' }, CORNERS = { square: 'حادة', soft: 'ناعمة', round: 'مستديرة' };
const HEADS = { text: 'نص فقط', line: 'تحته خط ملوّن', fill: 'بخلفية ملوّنة' }, SMALL_HEADS = { text: 'نص عادي', line: 'تحته خط ملوّن', color: 'نص ملوّن' };
const ALIGN = { right: 'يمين', center: 'وسط' }, ROW_PHOTO = { ...SIZE, small: 'صغيرة', normal: 'عادية', large: 'كبيرة', none: 'بلا صور' };
const PHONE_CARDS = { stack: 'واحدة في كل صف', two: 'اثنتان في كل صف', row: 'صورة صغيرة بجانب العنوان' };
const or = (first, options) => ({ same: first, ...options }), PC = 'كالحاسوب', HOME = 'كالصفحة الرئيسية';
const _px = key => `بالبكسل، من ${DESIGN[key][1]} إلى ${DESIGN[key][2]}`;
// The parts of each design tab: [part, its name, its rows]
const DESIGN_PARTS = [['pc', 'الحاسوب', [
  ['الخبر الرئيسي', [
    ['height', 'ارتفاع الخبر الرئيسي', _px('height'), 'number'],
    ['lead', 'مكان العنوان', 'فوق الصورة أو بجانبها', { over: 'فوق الصورة', beside: 'بجانب الصورة' }],
    ['leadTitle', 'حجم العنوان', 'عنوان الخبر الرئيسي وحده', SIZE],
    ['leadAlign', 'محاذاة العنوان', 'على الحاسوب والهاتف', ALIGN]]],
  ['المسافات', [
    ['width', 'عرض الصفحة', 'في كل صفحات الموقع', { narrow: 'ضيق', normal: 'عادي', wide: 'واسع' }],
    ['space', 'المسافة بين أجزاء الصفحة', 'بين «آخر الأخبار» والمواضيع والقوائم والأقسام المخصصة', FAR],
    ['gap', 'المسافة بين البطاقات', 'في «آخر الأخبار» والأقسام المخصصة', FAR]]],
  ['الخطوط الفاصلة', [
    ['rowLines', 'بين أخبار القوائم', 'خط رفيع بين كل خبر والذي يليه', null, 'بلا خطوط'],
    ['cardLines', 'بين البطاقات', 'خطوط شبكية بين البطاقات، مع شكل البطاقة «بسيط» فقط', null, 'بلا خطوط'],
    ['sectionLines', 'فوق كل جزء من الصفحة', 'خط بعرض الصفحة يفصل الأجزاء', null, 'بلا خطوط'],
    ['sideLine', 'بجانب القوائم الجانبية', 'خط طولي على الشاشات الكبيرة', null, 'بلا خط']]],
  ['البطاقات', [
    ['card', 'شكل البطاقة', 'في «آخر الأخبار» والأقسام المخصصة', { plain: 'بسيط', border: 'بإطار', fill: 'بخلفية' }],
    ['corners', 'زوايا الصور', 'في الخبر الرئيسي والبطاقات والقوائم', CORNERS],
    ['photo', 'ارتفاع صورة البطاقة', 'لا يغيّر ارتفاع الخبر الرئيسي', TALL],
    ['title', 'حجم عنوان البطاقة', 'لا يغيّر عنوان الخبر الرئيسي ولا القوائم', SIZE]]],
  ['المزيد من الأخبار', [
    ['rowPhoto', 'حجم الصور', 'الصورة بجانب كل خبر في القائمة', ROW_PHOTO],
    ['rowTitle', 'حجم العناوين', 'عناوين الأخبار في القائمة', SIZE]]],
  ['عناوين الأجزاء والقوائم الجانبية', [
    ['heading', 'شكل عناوين الأجزاء', 'مثل «آخر الأخبار» و«المزيد من الأخبار»', HEADS],
    ['headSize', 'حجم عناوين الأجزاء', 'على الحاسوب', SIZE],
    ['side', 'مكان القوائم الجانبية', 'على الشاشات الكبيرة', { left: 'يسار الصفحة', right: 'يمين الصفحة' }],
    ['sideWidth', 'عرض القوائم الجانبية', 'على الشاشات الكبيرة', { narrow: 'ضيق', normal: 'عادي', wide: 'واسع' }]]],
]], ['phone', 'الهاتف', [
  ['الخبر الرئيسي', [
    ['mHeight', 'ارتفاع الخبر الرئيسي', _px('mHeight'), 'number'],
    ['mEdge', 'عرض الصورة', 'بعرض الشاشة أو بهامش على الجانبين', { edge: 'بعرض الشاشة', inset: 'بهامش' }],
    ['mLeadTitle', 'حجم العنوان', 'عنوان الخبر الرئيسي وحده', SIZE],
    ['mExcerpt', 'ملخص الخبر', 'إن كان ظاهراً على الحاسوب', null, 'مخفي على الهاتف']]],
  ['المسافات', [
    ['mSpace', 'المسافة بين أجزاء الصفحة', 'على الهاتف', or(PC, FAR)],
    ['mGap', 'المسافة بين البطاقات', 'على الهاتف', or(PC, FAR)]]],
  ['البطاقات', [
    ['mLayout', 'ترتيب البطاقات', 'في «آخر الأخبار» والأقسام المخصصة الشبكية', PHONE_CARDS],
    ['mPhoto', 'ارتفاع صورة البطاقة', 'على الهاتف', or(PC, TALL)],
    ['mTitle', 'حجم عنوان البطاقة', 'مع بطاقة واحدة في كل صف', or(PC, SIZE)]]],
  ['المزيد من الأخبار', [
    ['mRowPhoto', 'حجم الصور', 'الصورة بجانب كل خبر في القائمة', ROW_PHOTO],
    ['mRowTitle', 'حجم العناوين', 'عناوين الأخبار في القائمة', SIZE]]],
  ['بقية الصفحة', [
    ['mHeadSize', 'حجم عناوين الأجزاء', 'مثل «آخر الأخبار»', SIZE],
    ['mTopics', 'شريط المواضيع', 'سطر يُسحب باليد أو أكثر من سطر', { scroll: 'سطر واحد يُسحب', wrap: 'كلها ظاهرة' }],
    ['mSide', 'القوائم الجانبية', 'تأتي بعد «المزيد من الأخبار»', null, 'مخفية على الهاتف']]],
]]];
const PAGE_PARTS = [['story', 'صفحة الخبر', [
  ['العنوان والصورة', [
    ['sTitle', 'حجم العنوان', 'على الحاسوب', SIZE],
    ['sAlign', 'محاذاة العنوان', 'مع القسم والتاريخ', ALIGN],
    ['sPlace', 'مكان الصورة', 'بعد العنوان أو قبله', { after: 'بعد العنوان', top: 'فوق العنوان' }],
    ['sPhoto', 'ارتفاع الصورة', '«كاملة» تعرضها بلا قص', { short: 'قصير', normal: 'عادي', full: 'كاملة' }],
    ['sCorners', 'زوايا الصورة', 'على الهاتف مع «بهامش» فقط', CORNERS]]],
  ['النص', [
    ['sWidth', 'عرض عمود النص', 'على الشاشات الكبيرة', { narrow: 'ضيق', normal: 'عادي', wide: 'واسع' }],
    ['sLine', 'المسافة بين السطور', 'حجم الخط في «إعدادات عامة»', FAR],
    ['sPara', 'المسافة بين الفقرات', 'في نص الخبر', FAR],
    ['sSummary', 'شكل الملخص', 'فوق النص', { plain: 'نص ملوّن', line: 'بجانبه خط ملوّن', box: 'بخلفية' }],
    ['sHeads', 'العناوين داخل النص', 'العناوين الفرعية', SMALL_HEADS]]],
  ['أسفل الخبر', [
    ['sSources', 'شكل المصادر', 'قائمة المصادر آخر النص', { box: 'بخلفية', plain: 'بلا خلفية' }],
    ['sTags', 'شكل الكلمات المفتاحية', 'أسفل النص', { links: 'روابط', chips: 'مربعات بخلفية' }],
    ['sShare', 'شكل أزرار المشاركة', 'الأزرار نفسها في «التفاعل مع الأخبار»', { border: 'بإطار', fill: 'بخلفية' }]]],
  ['أخبار ذات صلة', [
    ['sSide', 'مكان القائمة', 'على الشاشات الكبيرة', { left: 'يسار الخبر', right: 'يمين الخبر', below: 'أسفل الخبر' }],
    ['sRel', 'شكل عنوان القائمة', 'على الحاسوب والهاتف', { fill: HEADS.fill, line: HEADS.line, text: HEADS.text }],
    ['sRelLines', 'خطوط بين أخبارها', 'خط رفيع بين كل خبر والذي يليه', null, 'بلا خطوط']]],
  ['على الهاتف', [
    ['smTitle', 'حجم العنوان', 'على الهاتف وحده', SIZE],
    ['smText', 'حجم نص الخبر', 'على الهاتف وحده. يبقى للقارئ تكبيره وتصغيره', SIZE],
    ['smPhoto', 'عرض الصورة', 'بعرض الشاشة أو بهامش على الجانبين', { edge: 'بعرض الشاشة', inset: 'بهامش' }],
    ['smShare', 'أزرار المشاركة', 'أكثر من سطر أو سطر يُسحب باليد', { wrap: 'كلها ظاهرة', scroll: 'سطر واحد يُسحب' }],
    ['smRel', 'أخبار ذات صلة', 'أسفل الخبر', null, 'مخفية على الهاتف']]],
]], ['lists', 'قوائم الأخبار', [
  ['البطاقات', [
    ['lCard', 'شكل البطاقة', 'في الأقسام والبحث والكتّاب والمفضلة وكل الأخبار', or(HOME, { plain: 'بسيط', lines: 'بخطوط شبكية', border: 'بإطار', fill: 'بخلفية' })],
    ['lGap', 'المسافة بين البطاقات', 'على الحاسوب والهاتف', or(HOME, FAR)],
    ['lPhoto', 'ارتفاع صورة البطاقة', 'على الحاسوب والهاتف', or(HOME, TALL)],
    ['lTitle', 'حجم عنوان البطاقة', 'على الحاسوب والهاتف', or(HOME, SIZE)]]],
  ['العنوان', [['lHead', 'شكل عنوان الصفحة', 'اسم القسم أو «كل الأخبار»', HEADS]]],
  ['على الهاتف', [['lmLayout', 'ترتيب البطاقات', 'على الهاتف وحده', PHONE_CARDS]]],
]], ['info', 'الصفحات الثابتة', [
  ['من نحن وتواصل معنا والسياسات وبقية صفحات الفوتر', [
    ['iWidth', 'عرض النص', 'على الشاشات الكبيرة', { narrow: 'ضيق', normal: 'عادي', wide: 'واسع' }],
    ['iTitle', 'حجم العنوان', 'على الحاسوب', SIZE],
    ['iAlign', 'محاذاة العنوان', 'على الحاسوب والهاتف', ALIGN],
    ['iHeads', 'العناوين داخل النص', 'العناوين الفرعية', SMALL_HEADS]]],
]]];
const _rows = (rows, now, call) => rows.map(([title, list]) => `<h2 class="part-title">${title}</h2><div class="part-rows tight">${list.map(([key, name, about, options, off = 'مخفي عن الزوار']) => `
    <section class="side-list-row one-line"><header>
      ${options ? '' : _switch(now[key], `${title}: ${name}`, `${call}('${key}',this.checked)`)}
      <strong class="row-name">${name}</strong>${options ? `<span class="hint">${about}</span>` : now[key] ? _hint('on', about) : _hint('off', off)}
      ${options === 'number' ? `<span class="row-tools"><input class="form-input" type="number" step="10" min="${DESIGN[key][1]}" max="${DESIGN[key][2]}" aria-label="${title}: ${name}" value="${now[key]}" onchange="${call}('${key}',this.value)"></span>`
      : options ? `<span class="row-tools"><select class="form-select" aria-label="${title}: ${name}" onchange="${call}('${key}',this.value)">${Object.entries(options).map(([v, label]) => `<option value="${v}"${v === now[key] ? ' selected' : ''}>${label}</option>`).join('')}</select></span>` : ''}
    </header></section>`).join('')}</div>`).join('');
/** Draw again and stay on the control that was used. */
function _again(draw, call, key) { draw(); document.querySelector(`[onchange^="${call}('${key}'"]`)?.focus({ preventScroll: true }); }

function renderGeneral() {
  const s = _host.read();
  $('general-editor').innerHTML = _rows(GENERAL_ROWS, { ...generalSettings(s, _host.home()), scrolltop: s.site_buttons?.['scroll-top'] !== false }, 'saveGeneral');
}
window.saveGeneral = async (key, value) => {
  if (key === 'scrolltop') _host.control(key, value);
  else await _save({ general: { ..._host.read().general, [key]: value } });
  _again(renderGeneral, 'saveGeneral', key);
};

const _design = () => designSettings(_host.read(), _host.home()), _part = { design: 'pc', pages: 'story' };
/** The buttons that choose a part of a design tab, and its rows. */
function _designPart(tab, parts, now, call) {
  const [, , rows] = parts.find(p => p[0] === _part[tab]);
  $(`${tab}-editor`).innerHTML = `<div class="part-choice" role="group" aria-label="الجزء الذي تضبطه">${parts.map(([id, name]) =>
    `<button type="button" aria-pressed="${id === _part[tab]}" onclick="showDesignPart('${tab}','${id}')">${name}</button>`).join('')}</div>` + _rows(rows, now, call);
}
window.showDesignPart = (tab, part) => {
  _part[tab] = part; DRAW[tab]();
  document.querySelector(`#${tab}-editor [aria-pressed="true"]`).focus({ preventScroll: true });
};

// Small drawings of the pages, with the same classes the site gets
const _times = (html, n) => html.repeat(n), LINES = n => _times('<b></b>', n);
const _drawing = (phone, classes, html, more = '') => `<figure class="dp-frame${phone ? ' is-phone' : ''}"><div class="dp ${classes.join(' ')}"${more}>${html}</div><figcaption>${phone ? 'الهاتف' : 'الحاسوب'}</figcaption></figure>`;
const CARD = `<div class="dp-card"><i></i><span>${LINES(2)}</span></div>`, ROW = '<div class="dp-row"><i></i><b></b></div>';
function _homeDrawing(now, phone) {
  const height = phone ? now.mHeight / 4.6 : now.height / 6.4;
  return _drawing(phone, designClasses(now), `<div class="dp-lead"><i></i><span>${LINES(2)}<small></small></span></div>
    <div class="dp-part"><span class="dp-title">آخر الأخبار</span><div class="dp-cards">${_times(CARD, phone ? 4 : 6)}</div></div>
    ${phone ? `<div class="dp-topics">${_times('<b></b>', 7)}</div>` : ''}
    <div class="dp-part dp-more"><div><span class="dp-title">المزيد من الأخبار</span>${_times(ROW, 4)}</div><div class="dp-side"><em></em>${LINES(5)}</div></div>`, ` style="--lead:${Math.round(height)}px"`);
}
function renderDesign() {
  const now = _design();
  _designPart('design', DESIGN_PARTS, now, 'saveDesign');
  $('design-preview').innerHTML = _homeDrawing(now, _part.design === 'phone');
}
function _pagesDrawing(now, phone) {
  const look = [...designClasses(_design()), ...pageClasses(now)];
  if (_part.pages === 'lists') return _drawing(phone, look, `<div class="dp-list"><span class="dp-title">الفضاء</span><div class="dp-cards">${_times(CARD, phone ? 4 : 9)}</div></div>`);
  if (_part.pages === 'info') return _drawing(phone, look, `<div class="dp-info"><h4></h4>${LINES(4)}<h5>عنوان</h5>${LINES(5)}<h5>عنوان</h5>${LINES(3)}</div>`);
  return _drawing(phone, look, `<div class="dp-story"><div class="dp-text"><h4></h4><i></i><p>${LINES(2)}</p><div class="dp-body">${LINES(4)}<h5>عنوان</h5>${LINES(3)}</div>
    <div class="dp-src">${LINES(2)}</div><div class="dp-tags">${LINES(3)}</div><div class="dp-share">${LINES(6)}</div></div>
    <div class="dp-rel"><span>ذات صلة</span>${_times(ROW, 4)}</div></div>`);
}
function renderPages() {
  const now = pageDesign(_host.read());
  _designPart('pages', PAGE_PARTS, now, 'savePageDesign');
  $('pages-preview').innerHTML = _pagesDrawing(now, false) + _pagesDrawing(now, true);
}

/** Only what was chosen is kept, so a height saved before stays until another is chosen here. */
const _saveDesign = (change, said) => _save({ design: { ..._host.read().design, ...change } }, said);
window.saveDesign = async (key, value) => {
  const now = designSettings({ design: { ..._host.read().design, [key]: value } })[key], asked = Number(value);
  await _saveDesign({ [key]: now }, typeof now === 'number' && asked !== now ? `تم حفظ ${now}. المسموح من ${DESIGN[key][1]} إلى ${DESIGN[key][2]}` : undefined);
  _again(renderDesign, 'saveDesign', key);
};
window.savePageDesign = async (key, value) => {
  await _saveDesign({ pages: { ..._host.read().design?.pages, [key]: value } });
  _again(renderPages, 'savePageDesign', key);
};
window.restoreDesign = async () => {
  if (!confirm('هل تريد إعادة تصميم الصفحة الرئيسية على الحاسوب والهاتف إلى القيم الافتراضية؟')) return;
  const { height: [height], mHeight: [mHeight] } = DESIGN, { pages } = _host.read().design || {};
  await _save({ design: { height, mHeight, ...(pages && { pages }) } }, 'عاد التصميم إلى القيم الافتراضية');
  renderDesign();
};
window.restorePageDesign = async () => {
  const [, name, rows] = PAGE_PARTS.find(p => p[0] === _part.pages);
  if (!confirm(`هل تريد إعادة تصميم «${name}» إلى القيم الافتراضية؟`)) return;
  const mine = rows.flatMap(([, list]) => list.map(([key]) => key));
  await _saveDesign({ pages: Object.fromEntries(Object.entries(_host.read().design?.pages || {}).filter(([key]) => key in PAGE_DESIGN && !mine.includes(key))) }, 'عاد التصميم إلى القيم الافتراضية');
  renderPages();
};

// ── THE PAGE ──────────────────────────────────────────────────────
const DRAW = { cats() {}, nav() { renderNavMenu(); renderHeaderButtons(); }, design: renderDesign, pages: renderPages, story: renderStoryPage, footer: renderFooter, general: renderGeneral };
/** Open a tab, or without a name the one that was open. */
export const showStructurePart = partTabs('structure', Object.keys(DRAW), part => DRAW[part]());
/** The settings changed in another place. Whoever is typing here is left alone. */
export function structureChanged() {
  const page = $('page-site-structure');
  if (page.classList.contains('active') && !page.contains(document.activeElement)) showStructurePart();
}
window.showStructurePart = showStructurePart;
