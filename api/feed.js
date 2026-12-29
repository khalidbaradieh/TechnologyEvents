// api/feed.js — /rss.xml, /sitemap.xml and /news-sitemap.xml (Google News),
// always up to date.

const { esc, text, siteUrl, photoUrl, addedAt, sectionPath } = require('./_news.js');
const { snapshot } = require('./_snapshot.js');
const { pages } = require('./_page.js');

const NAME = 'العلوم والتقنية';

module.exports = async function handler(req, res) {
  let news, cats;
  try {
    ({ news, cats } = await snapshot(req));
  } catch (err) {
    console.error('[feed]', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).send('Temporarily unavailable');
  }
  const site  = siteUrl(req);
  const own   = news.filter(n => /^\d+$/.test(String(n.id)));
  const link  = n => esc(`${site}/article/${n.id}`);
  const image = n => esc(photoUrl(n, site, cats));
  const url   = (loc, more = '') => `<url><loc>${loc}</loc>${more}</url>`;
  let xml;
  if (req.query.type === 'sitemap') {
    const changed = n => Date.parse(n.updatedAt || '') ? new Date(n.updatedAt) : addedAt(n);
    xml = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + [
      url(`${esc(site)}/`), url(`${esc(site)}/latest`),
      ...cats.filter(c => c?.name).map(c => url(esc(site + sectionPath(cats, c.name)))),
      ...Object.keys(pages()).map(p => url(`${esc(site)}/${p}`)),
      ...own.map(n => url(link(n), `${changed(n) ? `<lastmod>${changed(n).toISOString()}</lastmod>` : ''}<image:image><image:loc>${image(n)}</image:loc></image:image>`)),
    ].join('\n') + '\n</urlset>';
  } else if (req.query.type === 'news') {
    // Google News only wants the last two days.
    xml = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n' +
      own.filter(n => addedAt(n) > Date.now() - 2 * 864e5).map(n => url(link(n), `<news:news><news:publication><news:name>${NAME}</news:name><news:language>ar</news:language></news:publication>` +
        `<news:publication_date>${addedAt(n).toISOString()}</news:publication_date><news:title>${esc(text(n.title))}</news:title></news:news>`)).join('\n') + '\n</urlset>';
  } else {
    xml = `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><channel>
<title>${NAME}</title><link>${esc(site)}/</link><description>أحدث أخبار العلوم والتقنية، من الفضاء والطب إلى الذكاء الاصطناعي والأجهزة</description><language>ar</language>
<atom:link href="${esc(site)}/rss.xml" rel="self" type="application/rss+xml"/>
${own.slice(0, 30).map(n => `<item><title>${esc(text(n.title))}</title><link>${link(n)}</link><guid>${link(n)}</guid>` +
      `${n.cat ? `<category>${esc(n.cat)}</category>` : ''}${addedAt(n) ? `<pubDate>${addedAt(n).toUTCString()}</pubDate>` : ''}` +
      `<description>${esc(text(n.excerpt))}</description><media:content url="${image(n)}" medium="image"/></item>`).join('\n')}
</channel></rss>`;
  }
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400');
  return res.status(200).send('<?xml version="1.0" encoding="UTF-8"?>\n' + xml);
};
