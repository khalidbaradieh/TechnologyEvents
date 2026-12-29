// api/_news.js — Reads published articles for the pages made on the server.
// Files that start with "_" are not reachable from outside.

const REST = process.env.FIRESTORE_REST || 'https://firestore.googleapis.com';
const DOCS = `${REST}/v1/projects/${process.env.FIRESTORE_PROJECT || 'techevents-9c954'}/databases/(default)/documents`;
// The statuses the database rules let visitors read.
const STATUSES = ['منشور', 'مجدول - تم النشر', 'مجدول'];
const FIELDS   = ['id', 'title', 'excerpt', 'cat', 'author', 'showAuthor', 'status', 'scheduledAt', 'thumbnail', 'updatedAt', 'tags', 'pin', 'fromReader'];

function decode(v) {
  if ('integerValue' in v) return Number(v.integerValue);
  if ('mapValue' in v)     return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
  if ('arrayValue' in v)   return (v.arrayValue.values || []).map(decode);
  return Object.values(v)[0];
}

exports.DOCS = DOCS;
const due      = n => new Date(n.scheduledAt || NaN).getTime();
const isPublic = n => n.title && (n.status !== 'مجدول' || due(n) <= Date.now());

const equal = (fieldPath, value) => ({ fieldFilter: { field: { fieldPath }, op: 'EQUAL', value } });

async function run(structuredQuery) {
  const res = await fetch(`${DOCS}:runQuery`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) throw new Error(`Firestore ${res.status}`);
  return (await res.json()).filter(r => r.document).map(({ document: d }) => {
    const n = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, decode(v)]));
    n.id = n.id || d.name.split('/').pop();
    return n;
  });
}

/** Stories visitors may read, scheduled ones included. */
function query(extra, fields) {
  const statusFilter = { fieldFilter: { field: { fieldPath: 'status' }, op: 'IN',
    value: { arrayValue: { values: STATUSES.map(s => ({ stringValue: s })) } } } };
  return run({
    from: [{ collectionId: 'news' }],
    where: extra ? { compositeFilter: { op: 'AND', filters: [extra, statusFilter] } } : statusFilter,
    ...(fields && { select: { fields: fields.map(fieldPath => ({ fieldPath })) } }),
  });
}
const byNewest = (a, b) => Number(b.id) - Number(a.id);

/** Every public article, newest first, without the full text. */
exports.listNews = async () => (await query(null, FIELDS)).filter(isPublic).sort(byNewest);

/** The same with every field, and when the next scheduled story is due. */
exports.listAll = async () => {
  const all = await query(null), times = all.filter(n => !isPublic(n)).map(due).filter(t => t > Date.now());
  return { shown: all.filter(isPublic).sort(byNewest), next: times.length ? Math.min(...times) : 0 };
};

/** One public article, or null. */
exports.getArticle = async id => {
  if (!/^\d{1,16}$/.test(String(id))) return null;
  return (await query(equal('id', { integerValue: String(id) }))).filter(isPublic)[0] || null;
};

/** Approved comments of a story, oldest first. */
exports.getComments = async id => (await run({
  from: [{ collectionId: 'comments' }], limit: 200,
  where: { compositeFilter: { op: 'AND', filters: [equal('article', { stringValue: String(id) }), equal('status', { stringValue: 'approved' })] } },
})).map(c => ({ name: c.name, text: c.text, at: Date.parse(c.at) || 0 })).sort((a, b) => a.at - b.at);

/** Read counts of the most read stories: { story: count }. */
exports.topViews = async limit => Object.fromEntries((await run({
  from: [{ collectionId: 'views' }], limit, orderBy: [{ field: { fieldPath: 'count' }, direction: 'DESCENDING' }],
})).map(v => [v.id, v.count]));

/** A settings document the site itself reads: 'cats', 'site'… */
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

/** An article's text as escaped headings and paragraphs, shown until the browser puts in the full text. */
exports.blocks = html => String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
  .split(/(?=<h[2-4][\s>])|<\/h[2-4]>|<\/p>|<\/li>|<\/blockquote>|<br\s*\/?>/i)
  .map(part => [/^<h[2-4][\s>]/i.test(part), exports.text(part)]).filter(([, t]) => t)
  .map(([head, t]) => head ? `<h2>${exports.esc(t)}</h2>` : `<p>${exports.esc(t)}</p>`).join('');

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

// Photos are sent in the size they are shown. Same as modules/photos.js; the
// hosts and widths must also be in vercel.json (tools/check.mjs compares them).
const PHOTO_HOSTS = ['images-assets.nasa.gov', 'www.nasa.gov', 'assets.science.nasa.gov', 'upload.wikimedia.org', 'thumb.wikimedia.org', 'pd.w.org', 'live.staticflickr.com', 'images.rawpixel.com', 'images.unsplash.com', 'images.pexels.com', 'mmx.prnewswire.com', 'www.tuwien.at', 'lh3.googleusercontent.com', 'wimg.heraldcorp.com'];
const WIDTHS = [256, 480, 828, 1280];
/** <link> that starts loading the main photo before the scripts run. */
exports.preloadPhoto = (src, sizes) => {
  let host = ''; try { host = new URL(src).host; } catch (_) { /* our own picture */ }
  return PHOTO_HOSTS.includes(host)
    ? `<link rel="preload" as="image" fetchpriority="high" imagesizes="${sizes}" imagesrcset="${exports.esc(WIDTHS.map(w => `/_vercel/image?url=${encodeURIComponent(src)}&w=${w}&q=70 ${w}w`).join(', '))}">`
    : `<link rel="preload" as="image" fetchpriority="high" href="${exports.esc(src)}">`;
};

/** The photo as an <img>, in the same sizes as photoImg (assets/js/site-cards.js). */
exports.photoTag = (src, sizes, alt) => {
  let host = ''; try { host = new URL(src).host; } catch (_) { /* our own picture */ }
  const at = w => `/_vercel/image?url=${encodeURIComponent(src)}&w=${w}&q=70`;
  return PHOTO_HOSTS.includes(host)
    ? `<img sizes="${sizes}" srcset="${exports.esc(WIDTHS.map(w => `${at(w)} ${w}w`).join(', '))}" src="${exports.esc(at(828))}" alt="${exports.esc(alt)}" fetchpriority="high">`
    : `<img src="${exports.esc(src)}" alt="${exports.esc(alt)}" fetchpriority="high">`;
};

/** When the article was added: its id is that moment. */
exports.addedAt = n => { const t = Number(n.id); return t > 1e12 && t < 4e12 ? new Date(t) : null; };
