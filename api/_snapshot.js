// api/_snapshot.js — Everything the site shows, read from the database once and shared.
//
// The free database plan allows 50,000 reads a day and reading everything costs
// one read a story, so it happens only after a real change:
//   1. The panel notes the moment of each change in settings/rev (one small read).
//   2. /api/data?all=<that moment> holds everything as it was then. Vercel keeps
//      that answer, so every server and every page uses the same copy.
//   3. If the database does not answer, the last good copy is used.

const { listAll, getSettings, topViews, text, siteUrl } = require('./_news.js');

const HIDDEN = ['content', 'audit', 'reviewNote', 'createdBy', 'publishedBy', 'approvedBy', 'editedBy', 'rejectedBy', 'submittedBy', 'submittedAt', 'imported'];
const KEEP = 3600;  // seconds a copy may be reused when nothing changes (the read counts in it grow old)
const LOOK = 20e3;      // look at settings/rev again after this long
let last = null;        // the copy this server holds: { at, body }
let known = { rev: 0, at: 0 };
const reading = new Map(); // moment → the reading under way, shared by the requests waiting for it

/** Uploaded pictures are stored inside the story; send their address instead. */
const light = n => {
  const out = { ...n, status: 'منشور', minutes: Math.max(1, Math.ceil(text(`${n.content || ''} ${n.excerpt || ''}`).split(/\s+/).length / 200)) };
  HIDDEN.forEach(k => delete out[k]);
  if (/^data:image\//.test(out.thumbnail || '')) out.thumbnail = `/article-image/${n.id}`;
  return out;
};
exports.light = light;
const cat = c => /^data:image\//.test(c?.photo || '') ? { ...c, photo: `/section-image/${encodeURIComponent(c.id)}` } : c;

const due    = body => body.next > 0 && body.next <= Date.now(); // a scheduled story should be out by now
const usable = (copy, rev) => copy && copy.body.rev === rev && !due(copy.body) && Date.now() - copy.at < KEEP * 1000;

/** The moment of the last change. `asked` is a moment a page has already seen. */
async function currentRev(asked = 0) {
  const news = asked > known.rev && asked < Date.now() + 60e3;
  if (!known.at || news || Date.now() - known.at > LOOK) {
    known = { rev: Date.parse((await getSettings('rev')).at) || 0, at: Date.now() };
  }
  return known.rev;
}

/** Read everything. `rev` was read before, so a change during the reading is never missed. */
function readAll(rev) {
  if (!reading.has(rev)) reading.set(rev, (async () => {
    const [{ shown, next }, views, site, cats, latest, breaking, sections] = await Promise.all([
      listAll(), topViews(40), ...['site', 'cats', 'latest', 'breaking', 'custom_sections'].map(getSettings),
    ]);
    const body = {
      rev, next, news: shown.map(light), views, site,
      cats: (cats.items || []).map(cat), latest: latest.items || [], breaking: breaking.items || [], sections: sections.items || [], home: sections.home || {},
    };
    if (!last || last.body.rev <= rev) last = { at: Date.now(), body };
    return body;
  })().finally(() => reading.delete(rev)));
  return reading.get(rev);
}

/** Seconds an answer may be kept: a scheduled story must not wait for it to grow old. */
exports.seconds = (body, most) => Math.max(5, Math.min(most, body.next ? Math.ceil((body.next - Date.now()) / 1000) : most));
exports.KEEP = KEEP;

/** The copy of one moment, for /api/data?all=. Null when that is not the current moment. */
exports.copyOf = async asked => {
  const rev = await currentRev(asked);
  if (asked !== rev) return null;
  return usable(last, rev) ? last.body : readAll(rev);
};

/** What the site shows now. */
exports.snapshot = async (req, asked = 0) => {
  let rev;
  try {
    rev = await currentRev(asked);
    if (usable(last, rev)) return last.body;
    // The copy the other servers use, if there is one
    const res  = await fetch(`${process.env.SELF_URL || siteUrl(req)}/api/data?all=${rev}`, { signal: AbortSignal.timeout(9000) }).catch(() => null);
    const body = res?.ok ? await res.json().catch(() => null) : null;
    if (body?.rev === rev && Array.isArray(body.news) && !due(body)) {
      last = { at: Date.now(), body };
      return body;
    }
    return await readAll(rev);
  } catch (err) {
    if (!last) throw err;
    console.error('[snapshot] last good copy used:', err.message);
    return last.body;
  }
};
