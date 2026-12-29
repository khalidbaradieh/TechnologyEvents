// api/push.js — POST /api/push { story } from the panel: sends a published story
// as a notification to every reader who turned on «تنبيهات الأخبار العاجلة».
//
// The panel sends the member's Firebase sign-in token. Every database call here is
// made with that token, so the database rules decide: only members who manage the
// breaking news may read the subscriptions or send (push_subs, push_log in
// firestore.rules). A story is sent once; push_log/<story> records it.
// VAPID_PRIVATE_KEY (Vercel setting) signs the messages; its public half is below
// and in modules/push-key.js.

const { send } = require('./_webpush.js');
const { DOCS, getArticle, getSettings, text } = require('./_news.js');

const PUBLIC_KEY = 'BOa8gdv5HLoI__Zeo5w8Bh7Qczwlx-mX3LjCWCPAb-JBd9qDiOSpyPEhyJYlty3GzbC2fWv7E6-2Rh-8mI59Cag';

const db = (token, path, init = {}) => fetch(`${DOCS}/${path}`, {
  ...init, signal: AbortSignal.timeout(10000),
  headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
});
const str = f => f?.stringValue || '';

/** All subscriptions, a page at a time. */
async function subscriptions(token) {
  const all = [];
  let page = '';
  for (let i = 0; i < 40; i++) {
    const res = await db(token, `push_subs?pageSize=300${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    if (!res.ok) throw Object.assign(new Error(`subscriptions ${res.status}`), { status: res.status });
    const json = await res.json();
    for (const d of json.documents || []) {
      const f = d.fields || {};
      const sub = { id: d.name.split('/').pop(), endpoint: str(f.endpoint), keys: { p256dh: str(f.p256dh), auth: str(f.auth) } };
      if (/^https:\/\//.test(sub.endpoint) && sub.keys.p256dh && sub.keys.auth) all.push(sub);
    }
    if (!(page = json.nextPageToken)) break;
  }
  return all;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const id = String(req.body?.story || '');
  if (!token || !/^\d{1,16}$/.test(id)) return res.status(400).json({ error: 'bad request' });
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!privateKey) return res.status(503).json({ error: 'VAPID_PRIVATE_KEY is not set' });

  try {
    // «تنبيهات الأخبار العاجلة» off in «تحكم في الصفحة»: nothing is sent
    const settings = await getSettings('site');
    if (settings.site_buttons?.['push-btn'] === false) return res.status(423).json({ error: 'notifications are off' });
    const story = await getArticle(id); // only a story visitors can already read
    if (!story) return res.status(404).json({ error: 'not published' });

    const subs = await subscriptions(token); // refused unless the member may send
    // Once a story: creating push_log/<id> fails if it was sent before
    const log = await db(token, `push_log?documentId=${id}`, { method: 'POST',
      body: JSON.stringify({ fields: { at: { timestampValue: new Date().toISOString() }, count: { integerValue: String(subs.length) } } }) });
    if (log.status === 409) return res.status(409).json({ error: 'already sent' });
    if (!log.ok) return res.status(log.status === 403 ? 403 : 502).json({ error: `log ${log.status}` });

    const site = `https://${String(req.headers['x-forwarded-host'] || req.headers.host || '').replace(/[^\w.:-]/g, '')}`;
    const data = {
      title: text(story.title).slice(0, 120),
      body: text(story.excerpt).slice(0, 180),
      url: `${site}/article/${id}`,
      tag: `story-${id}`,
    };
    const keys = { publicKey: PUBLIC_KEY, privateKey, subject: site };
    let sent = 0, gone = 0, failed = 0;
    for (let i = 0; i < subs.length; i += 50) {
      await Promise.all(subs.slice(i, i + 50).map(async sub => {
        let status = 0;
        try { status = await send(sub, data, keys); } catch (_) { /* counted as failed */ }
        if (status >= 200 && status < 300) sent++;
        else if (status === 404 || status === 410) { gone++; await db(token, `push_subs/${sub.id}`, { method: 'DELETE' }).catch(() => {}); }
        else failed++;
      }));
    }
    return res.status(200).json({ sent, gone, failed, total: subs.length });
  } catch (err) {
    console.error('[push]', err.message);
    return res.status(err.status === 403 || err.status === 401 ? 403 : 502).json({ error: err.message });
  }
};
