// api/_news.js — Reads published articles for the pages made on the server.
// Files that start with "_" are not reachable from outside.

const REST = process.env.FIRESTORE_REST || 'https://firestore.googleapis.com';
const DOCS = `${REST}/v1/projects/${process.env.FIRESTORE_PROJECT || 'techevents-9c954'}/databases/(default)/documents`;
// The statuses the database rules let visitors read.
const STATUSES = ['منشور', 'مجدول - تم النشر', 'مجدول'];
const FIELDS   = ['id', 'title', 'excerpt', 'cat', 'author', 'showAuthor', 'status', 'scheduledAt', 'thumbnail', 'updatedAt', 'tags'];

function decode(v) {
  if ('integerValue' in v) return Number(v.integerValue);
  if ('mapValue' in v)     return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
  if ('arrayValue' in v)   return (v.arrayValue.values || []).map(decode);
  return Object.values(v)[0];
}

const isPublic = n => n.title && (n.status !== 'مجدول' || new Date(n.scheduledAt || NaN).getTime() <= Date.now());

async function query(extra, fields) {
  const statusFilter = { fieldFilter: { field: { fieldPath: 'status' }, op: 'IN',
    value: { arrayValue: { values: STATUSES.map(s => ({ stringValue: s })) } } } };
  const res = await fetch(`${DOCS}:runQuery`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'news' }],
      where: extra ? { compositeFilter: { op: 'AND', filters: [extra, statusFilter] } } : statusFilter,
      ...(fields && { select: { fields: fields.map(fieldPath => ({ fieldPath })) } }),
    } }),
  });
  if (!res.ok) throw new Error(`Firestore ${res.status}`);
  return (await res.json()).filter(r => r.document).map(({ document: d }) => {
    const n = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, decode(v)]));
    n.id = n.id || d.name.split('/').pop();
    return n;
  }).filter(isPublic);
}

/** Every public article, newest first, without the full text. */
exports.listNews = async () => (await query(null, FIELDS)).sort((a, b) => Number(b.id) - Number(a.id));

/** One public article, or null. */
exports.getArticle = async id => {
  if (!/^\d{1,16}$/.test(String(id))) return null;
  return (await query({ fieldFilter: { field: { fieldPath: 'id' }, op: 'EQUAL', value: { integerValue: String(id) } } }))[0] || null;
};

/** A settings document the site itself reads: 'cats' or 'site'. */
exports.getSettings = async key => {
  const res = await fetch(`${DOCS}/settings/${key}`, { signal: AbortSignal.timeout(8000) });
  if (res.status === 404) return {};
  if (!res.ok) throw new Error(`Firestore ${res.status}`);
  return Object.fromEntries(Object.entries((await res.json()).fields || {}).map(([k, v]) => [k, decode(v)]));
};

// Same rules as sectionUrl (assets/js/site-cards.js) and modules/photos.js.
exports.sectionPath = (cats, name) => {
  const slug = cats.find(c => c.name === name)?.slug;
  return `/section/${encodeURIComponent(slug && !/[\s/?#]/.test(slug) && cats.filter(c => c.slug === slug).length === 1 ? slug : name)}`;
};
const DRAWN = {
  ai: 'الذكاء الاصطناعي', devices: 'الهواتف والأجهزة', space: 'الفضاء',
  science: 'العلوم', health: 'الصحة والطب', climate: 'البيئة والمناخ', security: 'الأمن الرقمي',
  business: 'الشركات والأعمال', gaming: 'ألعاب الفيديو', ev: 'السيارات الكهربائية', robots: 'الروبوتات', biotech: 'التقنية الحيوية',
};

exports.esc = v => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** Plain text of an article field. Always pass the result through esc(). */
exports.text = html => String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
  .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]).replace(/\s+/g, ' ').trim();

exports.siteUrl = req => `https://${String(req.headers['x-forwarded-host'] || req.headers.host || '').replace(/[^\w.:-]/g, '')}`;

/** A web address for the photo; uploaded photos are stored inside the article or the section. */
exports.photoUrl = (n, site, cats) => {
  if (/^https?:\/\//.test(n.thumbnail || '')) return n.thumbnail;
  if (/^data:image\//.test(n.thumbnail || '')) return `${site}/article-image/${n.id}`;
  const cat = cats.find(c => c.name === n.cat);
  if (/^https?:\/\//.test(cat?.photo || '')) return cat.photo;
  if (/^data:image\//.test(cat?.photo || '')) return `${site}/section-image/${encodeURIComponent(cat.id)}`;
  const key = DRAWN[cat?.slug] ? cat.slug : Object.keys(DRAWN).find(k => DRAWN[k] === n.cat) || 'general';
  return `${site}/assets/img/sections/${key}-${((Number(n.id) || 0) % 3) + 1}.jpg`;
};

/** When the article was added: its id is that moment. */
exports.addedAt = n => { const t = Number(n.id); return t > 1e12 && t < 4e12 ? new Date(t) : null; };
