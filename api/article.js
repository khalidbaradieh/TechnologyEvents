// api/article.js — /article/<id>: the site with this article's title, summary
// and photo in the page head, so shared links and search engines show them.

const fs   = require('fs');
const path = require('path');
const { getArticle, esc, text, siteUrl, photoUrl, addedAt } = require('./_news.js');

const page = name => fs.readFileSync(path.join(process.cwd(), name), 'utf8');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  let n;
  try {
    n = await getArticle(req.query.id);
  } catch (err) {
    // The page itself still loads the article in the browser.
    console.error('[article]', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(page('index.html'));
  }
  if (!n) {
    res.setHeader('Cache-Control', 'public, s-maxage=30');
    return res.status(404).send(page('404.html'));
  }

  const site    = siteUrl(req);
  const url     = `${site}/article/${n.id}`;
  const title   = text(n.title);
  const summary = text(n.excerpt).slice(0, 200) || title;
  const photo   = photoUrl(n, site) || `${site}/assets/img/share.png`;
  const added   = addedAt(n);
  const byline  = n.showAuthor !== false && n.author ? text(n.author) : '';

  const data = {
    '@context': 'https://schema.org', '@type': 'NewsArticle',
    headline: title, description: summary, image: [photo], mainEntityOfPage: url, inLanguage: 'ar',
    ...(added && { datePublished: added.toISOString() }),
    ...(byline && { author: { '@type': 'Person', name: byline } }),
    publisher: { '@type': 'Organization', name: 'الأحداث التقنية', logo: { '@type': 'ImageObject', url: `${site}/assets/img/icon-512.png` } },
  };

  const values = {
    'meta-description': summary, 'og-type': 'article', 'og-title': title, 'og-description': summary,
    'og-image': photo, 'og-url': url, 'tw-title': title, 'tw-description': summary, 'tw-image': photo,
  };
  let html = page('index.html')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)} — الأحداث التقنية</title>`)
    .replace(/(<link rel="canonical" id="canonical" href=")[^"]*/, (_, a) => a + esc(url));
  for (const [id, value] of Object.entries(values)) {
    html = html.replace(new RegExp(`(<meta [^>]*id="${id}"\\s+content=")[^"]*`), (_, a) => a + esc(value));
  }
  html = html
    .replace('</head>', () => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n</head>`)
    .replace(/<body[^>]*>/, b => `${b}\n<noscript><h1>${esc(title)}</h1><p>${esc(text(n.excerpt))}</p><p>${esc(text(n.content))}</p></noscript>`);

  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=600');
  return res.status(200).send(html);
};
