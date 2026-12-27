// api/image.js — /article-image/<id>: a photo uploaded in the control panel is
// kept inside the article; WhatsApp and others need it at an address.

const { getArticle } = require('./_news.js');

module.exports = async function handler(req, res) {
  let n = null;
  try { n = await getArticle(req.query.id); } catch (err) { console.error('[image]', err.message); }
  const m = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/.exec(n?.thumbnail || '');
  if (!m) return res.status(404).send('Not found');
  res.setHeader('Content-Type', m[1].replace('jpg', 'jpeg'));
  res.setHeader('Cache-Control', 'public, s-maxage=3600');
  return res.status(200).send(Buffer.from(m[2], 'base64'));
};
