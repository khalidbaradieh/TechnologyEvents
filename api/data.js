// api/data.js — Everything the pages of the site show, in one cached answer.
//   /api/data         the stories (without their text) and the settings
//   /api/data?id=…    one story with its text and its approved comments
// The panel notes the moment of every change in settings/rev. Open pages see
// it at once and ask again with ?v=<that moment>, which no cache has yet.
// A scheduled story appears at its time without any change in the panel (next).

const { listAll, getArticle, getSettings, getComments, topViews, text } = require('./_news.js');

const HIDDEN = ['content', 'audit', 'reviewNote', 'createdBy', 'publishedBy', 'approvedBy', 'editedBy', 'rejectedBy', 'submittedBy', 'submittedAt', 'imported'];
const EVERY  = 900;  // seconds the answer may be reused when nothing changes
let last = null;     // the last answer, shared by the requests this server gets

/** Uploaded pictures are stored inside the story; send their address instead. */
const light = n => {
  const out = { ...n, status: 'منشور', minutes: Math.max(1, Math.ceil(text(`${n.content || ''} ${n.excerpt || ''}`).split(/\s+/).length / 200)) };
  HIDDEN.forEach(k => delete out[k]);
  if (/^data:image\//.test(out.thumbnail || '')) out.thumbnail = `/article-image/${n.id}`;
  return out;
};
const cat = c => /^data:image\//.test(c?.photo || '') ? { ...c, photo: `/section-image/${encodeURIComponent(c.id)}` } : c;

async function everything() {
  const [{ shown, next }, views, rev, site, cats, latest, breaking, sections] = await Promise.all([
    listAll(), topViews(40), ...['rev', 'site', 'cats', 'latest', 'breaking', 'custom_sections'].map(getSettings),
  ]);
  return {
    next, body: {
      rev: Date.parse(rev.at) || 0, next, news: shown.map(light), views, site,
      cats: (cats.items || []).map(cat), latest: latest.items || [], breaking: breaking.items || [], sections: sections.items || [],
    },
  };
}

module.exports = async function handler(req, res) {
  const cache = seconds => res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=60`);
  try {
    if (req.query.id) {
      const [n, comments] = await Promise.all([getArticle(req.query.id), getComments(req.query.id)]);
      cache(n ? EVERY : 30);
      return n ? res.status(200).json({ ...light(n), content: n.content || '', comments }) : res.status(404).json({ error: 'not found' });
    }
    // Read everything again only when it is old, a scheduled story is due, or the
    // panel really noted a change. Anything else costs at most one small read.
    const now = Date.now(), asked = Number(req.query.v) || 0;
    let stale = !last || now - last.at > EVERY * 1000 || (last.next && last.next <= now);
    if (!stale && (asked > last.body.rev || now - last.checked > 20000)) {
      stale = (Date.parse((await getSettings('rev')).at) || 0) > last.body.rev;
      last.checked = now;
    }
    if (stale) last = { at: now, checked: now, ...await everything() };
    // A scheduled story must not wait for the answer to grow old.
    cache(Math.max(5, Math.min(EVERY, last.next ? Math.ceil((last.next - Date.now()) / 1000) : EVERY)));
    return res.status(200).json(last.body);
  } catch (err) {
    console.error('[data]', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'unavailable' });
  }
};
