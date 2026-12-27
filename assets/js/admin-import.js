// ================================================================
// assets/js/admin-import.js — «استيراد من الإنترنت»: Claude searches the
// web and writes drafts with their sources. A person checks each draft
// in the editor before it can be published.
// ================================================================

import { escHtml, safeUrl, toNum } from '/modules/sanitize.js';
import { auth }                    from '/modules/auth.js';

const MODEL  = 'claude-opus-5-6';
const KEEP   = 'atq_import_results';
const ROUNDS = 5; // a long search pauses; this many times it is continued
const $ = id => document.getElementById(id);

let _host = { apiKey: () => '', cats: () => [], openDraft: () => {}, toast: () => {} };
let _found = [];

export function initImport(host) {
  _host = host;
  try { _found = JSON.parse(localStorage.getItem(KEEP)) || []; } catch (_) { _found = []; }
  localStorage.removeItem('atq_ai_news'); localStorage.removeItem('atq_fetched_news'); // lists of older versions
}
const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify(_found.slice(0, 30))); } catch (_) { /* full */ } };

/** One request through /api/anthropic, which only signed-in members can use. */
export async function askClaude(body) {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/anthropic', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': _host.apiKey(), authorization: `Bearer ${token || ''}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || (typeof data.error === 'string' ? data.error : '') || `HTTP ${res.status}`);
  return data;
}

const schema = cats => {
  const obj = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const str = { type: 'string' };
  return obj({ news: { type: 'array', items: obj({
    title: str, cat: { type: 'string', enum: cats }, excerpt: str,
    paragraphs: { type: 'array', items: str },
    sources: { type: 'array', items: obj({ name: str, url: str }) },
  }) } });
};

async function search(topic) {
  const messages = [{ role: 'user', content: `ابحث في الإنترنت عن أحدث الأخبار عن: ${topic}\n\nاختر حتى 3 أخبار مختلفة نُشرت مؤخراً. لكل خبر: عنوان واضح غير مبالغ فيه، وملخص من جملتين، و4 إلى 6 فقرات، والمصادر التي قرأتها فعلاً مع روابطها المباشرة. تاريخ اليوم ${new Date().toISOString().slice(0, 10)}.` }];
  const body = {
    model: MODEL, max_tokens: 16000, messages,
    system: 'أنت محرر أخبار علوم وتقنية في موقع عربي. اكتب بالعربية الفصحى المبسطة وبصياغتك أنت. اذكر فقط ما ورد في المصادر التي وجدتها، ولا تخترع أرقاماً أو أسماء أو اقتباسات. إن اختلفت المصادر أو كانت المعلومة غير مؤكدة فقل ذلك. إن لم تجد خبراً موثوقاً فأعد قائمة فارغة.',
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: schema(_host.cats()) } },
    fallbacks: 'default',
  };
  let reply;
  for (let i = 0; i < ROUNDS; i++) {
    reply = await askClaude(body);
    if (reply.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: reply.content });
    if (reply.container?.id) body.container = reply.container.id;
  }
  if (reply.stop_reason === 'refusal') throw new Error('اعتذر Claude عن هذا الطلب. جرّب موضوعاً آخر');
  if (reply.stop_reason !== 'end_turn') throw new Error('لم يكتمل البحث. أعد المحاولة');
  const answer = (reply.content || []).filter(b => b.type === 'text').pop()?.text;
  return JSON.parse(answer || '{}').news || [];
}

const contentHtml = n => n.paragraphs.map(p => `<p>${escHtml(p)}</p>`).join('') + (n.sources.length
  ? `<h2>المصادر</h2><ul>${n.sources.map(s => `<li><a href="${escHtml(s.url)}" target="_blank" rel="noopener">${escHtml(s.name)}</a></li>`).join('')}</ul>` : '');

export function renderImport() {
  const list = $('fetch-news-list'), stats = $('fetch-news-stats'); if (!list) return;
  $('fetch-news-empty').style.display = _found.length ? 'none' : 'block';
  if (stats) stats.textContent = _found.length ? `${_found.length} نتائج لم تُراجع بعد` : 'لا توجد نتائج بعد';
  list.innerHTML = _found.map(n => `<article class="import-card">
      <h3>${escHtml(n.title)}</h3><p class="import-cat">${escHtml(n.cat)}</p><p>${escHtml(n.excerpt)}</p>
      <details><summary>النص الكامل</summary>${n.paragraphs.map(p => `<p>${escHtml(p)}</p>`).join('')}</details>
      <p class="import-sources">${n.sources.length ? 'المصادر: ' + n.sources.map(s => `<a href="${escHtml(s.url)}" target="_blank" rel="noopener">${escHtml(s.name)}</a>`).join('، ') : 'بلا مصدر. لا تنشره قبل أن تجد مصدراً.'}</p>
      <footer><button class="btn-primary" onclick="openImported(${toNum(n.id)})">حفظ كمسودة وفتحها</button>
        <button class="btn-secondary" onclick="dropImported(${toNum(n.id)})">تجاهل</button></footer>
    </article>`).join('');
}

window.searchInternetNews = async () => {
  const topic = $('fetch-query').value.trim(), btn = $('fetch-search-btn');
  if (!topic) return _host.toast('أدخل موضوع البحث');
  if (!_host.apiKey()) return _host.toast('أضف مفتاح Anthropic أولاً من «إدارة المفاتيح»');
  btn.disabled = true; btn.textContent = 'جاري البحث...';
  $('fetch-news-stats').textContent = 'يقرأ Claude المصادر الآن. قد يستغرق البحث دقيقة أو أكثر.';
  try {
    const news = (await search(topic)).map((n, i) => ({ ...n, id: Date.now() + i, sources: n.sources.filter(s => safeUrl(s.url) && /^https?:/.test(s.url)) }));
    _found = [...news, ..._found]; keep();
    _host.toast(news.length ? `وُجدت ${news.length} أخبار. راجعها قبل النشر` : 'لا توجد أخبار موثوقة عن هذا الموضوع');
  } catch (e) { console.warn('[Import]', e); _host.toast('تعذّر البحث: ' + e.message); }
  btn.disabled = false; btn.textContent = 'بحث';
  renderImport();
};
window.dropImported = id => { _found = _found.filter(n => n.id !== id); keep(); renderImport(); };
window.openImported = id => {
  const n = _found.find(x => x.id === id); if (!n) return;
  if (_host.openDraft({ title: n.title, cat: n.cat, excerpt: escHtml(n.excerpt), content: contentHtml(n) })) window.dropImported(id);
};
window.testApiKey = async () => {
  if (!_host.apiKey()) return _host.toast('أضف مفتاحاً أولاً');
  _host.toast('جاري اختبار الاتصال...');
  try { await askClaude({ model: MODEL, max_tokens: 1024, messages: [{ role: 'user', content: 'قل: تم' }] }); _host.toast('المفتاح يعمل'); }
  catch (e) { _host.toast('المفتاح لا يعمل: ' + e.message); }
};
