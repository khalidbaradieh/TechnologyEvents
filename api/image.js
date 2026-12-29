// api/image.js — /article-image/<id> and /section-image/<id>: photos uploaded
// in the control panel are kept in the database; WhatsApp, Google and others
// need them at an address.

const { getArticle, getSettings } = require('./_news.js');

module.exports = async function handler(req, res) {
  let photo = '';
  try {
    photo = req.query.section
      ? ((await getSettings('cats')).items || []).find(c => String(c.id) === String(req.query.section))?.photo
      : (await getArticle(req.query.id))?.thumbnail;
  } catch (err) {
    console.error('[image]', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).send('Temporarily unavailable');
  }
  const m = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/.exec(photo || '');
  if (!m) return res.status(404).send('Not found');
  res.setHeader('Content-Type', m[1].replace('jpg', 'jpeg'));
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-if-error=86400');
  return res.status(200).send(Buffer.from(m[2], 'base64'));
};
