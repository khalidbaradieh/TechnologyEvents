// ================================================================
// assets/js/site-pages.js — About, contact, policies and the other footer
// pages. Each has its own address. The starting texts are in
// /assets/data/pages.json (api/page.js reads them too); text written in the
// control panel (إدارة الفوتر) replaces them.
// ================================================================

import { _fb }         from '/assets/js/site-state.js';
import { sectionUrl, siteCats } from '/assets/js/site-cards.js';
import { openArticle } from '/assets/js/site-article.js';
import { escHtml }     from '/modules/sanitize.js';

const SLUGS = {
  about: 'من نحن', team: 'فريق التحرير', 'editorial-policy': 'سياسة التحرير', corrections: 'التصحيحات',
  advertise: 'أعلن معنا', contact: 'تواصل معنا', privacy: 'سياسة الخصوصية', terms: 'شروط الاستخدام',
  cookies: 'سياسة الكوكيز', accessibility: 'إمكانية الوصول', 'site-map': 'خريطة الموقع',
};
const _same = v => String(v || '').trim().replace(/[أإ]/g, 'ا');

/** Address name of a footer page, or '' for a page the panel added. */
export const pageSlug = label => Object.keys(SLUGS).find(k => _same(SLUGS[k]) === _same(label)) || '';
export const isPageSlug = slug => slug in SLUGS;

const _hasText = html => !!html.replace(/<[^>]*>|&nbsp;/g, '').trim() || /<(img|iframe|video)/i.test(html);
let _texts = null;
const _load = () => (_texts ??= fetch('/assets/data/pages.json').then(r => r.json()).catch(() => { _texts = null; return {}; }));

const _items = () => [['company', _fb.site?.footer_company], ['more', _fb.site?.footer_more]]
  .flatMap(([col, list]) => (list || []).map(item => ({ ...item, col })));

function _siteMapHtml() {
  const list = links => `<ul>${links.map(([href, text]) => `<li><a href="${escHtml(href)}">${escHtml(text)}</a></li>`).join('')}</ul>`;
  return '<h2>الأخبار</h2>' + list([['/', 'الرئيسية'], ['/latest', 'كل الأخبار'], ...siteCats().map(c => [sectionUrl(c.name), c.name])]) +
    '<h2>الموقع</h2>' + list(Object.entries(SLUGS).filter(([k]) => k !== 'site-map').map(([k, v]) => ['/' + k, v])) +
    '<h2>للمتابعة</h2>' + list([['/rss.xml', 'خلاصة RSS']]);
}

/** Open a footer page: a known name ("about") or one the panel added ("company-17"). */
export async function openInfoPage(slug, opts = {}) {
  const item = isPageSlug(slug) ? _items().find(i => pageSlug(i.label) === slug)
    : _items().find(i => `${i.col}-${i.id}` === slug);
  if (!item && !isPageSlug(slug)) return false;
  const own = String(item?.content || '');
  const text = _hasText(own) ? null : (await _load())[slug];
  openArticle({
    cat: '', title: item?.label?.trim() || SLUGS[slug], author: '', date: '', views: '٠', excerpt: '', thumbnail: '',
    description: text?.description || '', commentsEnabled: item?.commentsEnabled === true, isFooterPage: true,
    content: slug === 'site-map' ? _siteMapHtml() : text?.html || own || '<p>سيُضاف محتوى هذه الصفحة قريباً.</p>',
    path: isPageSlug(slug) ? `/${slug}` : `/page/${slug}`,
  }, opts);
  if (slug === 'contact') {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = 'اكتب رسالة';
    b.onclick = () => window.openContactModal();
    document.getElementById('article-body').append(b);
  }
  return true;
}
