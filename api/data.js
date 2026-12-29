// api/data.js — Everything the pages of the site show, in one cached answer.
//   /api/data         the stories (without their text) and the settings
//   /api/data?id=…    one story with its text and its approved comments
//   /api/data?all=…   the copy the servers share (_snapshot.js)
// The panel notes the moment of every change in settings/rev. Open pages see
// it at once and ask again with ?v=<that moment>, which no cache has yet.
// A scheduled story appears at its time without any change in the panel (next).

const { getArticle, getComments } = require('./_news.js');
const { snapshot, copyOf, seconds, light, KEEP } = require('./_snapshot.js');

const EVERY = 900;  // seconds the answer may be reused when nothing changes

module.exports = async function handler(req, res) {
  // If the database stops answering, Vercel goes on sending the last good answer for a day.
  const cache = s => res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${s}, stale-while-revalidate=60, stale-if-error=86400`);
  try {
    if (req.query.id) {
      const [n, comments] = await Promise.all([getArticle(req.query.id), getComments(req.query.id)]);
      cache(n ? EVERY : 30);
      return n ? res.status(200).json({ ...light(n), content: n.content || '', comments }) : res.status(404).json({ error: 'not found' });
    }
    if (req.query.all !== undefined) {
      const body = await copyOf(Number(req.query.all) || 0);
      if (!body) { res.setHeader('Cache-Control', 'no-store'); return res.status(409).json({ error: 'changed' }); }
      cache(seconds(body, KEEP));
      return res.status(200).json(body);
    }
    const body = await snapshot(req, Number(req.query.v) || 0);
    cache(seconds(body, EVERY));
    return res.status(200).json(body);
  } catch (err) {
    console.error('[data]', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).json({ error: 'unavailable' });
  }
};
