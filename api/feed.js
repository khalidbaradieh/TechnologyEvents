// api/feed.js — /rss.xml and /sitemap.xml, always up to date.

const { listNews, esc, text, siteUrl, addedAt } = require('./_news.js');

module.exports = async function handler(req, res) {
  let news;
  try {
    news = await listNews();
  } catch (err) {
    console.error('[feed]', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).send('Temporarily unavailable');
  }
  const site = siteUrl(req);
  const link = n => esc(`${site}/article/${n.id}`);
  let xml;
  if (req.query.type === 'sitemap') {
    xml = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${esc(site)}/</loc></url>\n` +
      news.filter(n => /^\d+$/.test(String(n.id))).map(n => `<url><loc>${link(n)}</loc>${addedAt(n) ? `<lastmod>${addedAt(n).toISOString()}</lastmod>` : ''}</url>`).join('\n') +
      '\n</urlset>';
  } else {
    xml = `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>الأحداث التقنية</title><link>${esc(site)}/</link><description>أحدث أخبار التكنولوجيا والذكاء الاصطناعي والابتكار الرقمي</description><language>ar</language>
<atom:link href="${esc(site)}/rss.xml" rel="self" type="application/rss+xml"/>
${news.slice(0, 30).map(n => `<item><title>${esc(text(n.title))}</title><link>${link(n)}</link><guid>${link(n)}</guid>` +
      `${n.cat ? `<category>${esc(n.cat)}</category>` : ''}${addedAt(n) ? `<pubDate>${addedAt(n).toUTCString()}</pubDate>` : ''}` +
      `<description>${esc(text(n.excerpt))}</description></item>`).join('\n')}
</channel></rss>`;
  }
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  return res.status(200).send('<?xml version="1.0" encoding="UTF-8"?>\n' + xml);
};
