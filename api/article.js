// api/article.js — /article/<id>: the site with this article's title, summary
// and photo in the page head, so shared links and search engines show them.

const { getArticle, getSettings, esc, text, siteUrl, photoUrl, addedAt, sectionPath, preloadPhoto } = require('./_news.js');
const { render, notFound, plain, crumbs } = require('./_page.js');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  let n, cats;
  try {
    [n, { items: cats = [] }] = await Promise.all([getArticle(req.query.id), getSettings('cats')]);
  } catch (err) {
    console.error('[article]', err.message);
    return plain(res);
  }
  if (!n) return notFound(res);

  const site    = siteUrl(req);
  const url     = `${site}/article/${n.id}`;
  const title   = text(n.title);
  const summary = text(n.excerpt).slice(0, 200) || title;
  const image   = photoUrl(n, site, cats);
  const added   = addedAt(n);
  const updated = Date.parse(n.updatedAt || '') ? new Date(n.updatedAt) : added;
  const byline  = n.showAuthor !== false && n.author ? text(n.author) : '';
  const section = n.cat ? site + sectionPath(cats, n.cat) : '';
  const org     = { '@type': 'NewsMediaOrganization', name: 'العلوم والتقنية', url: `${site}/`, logo: { '@type': 'ImageObject', url: `${site}/assets/img/icon-512.png` } };

  return render(res, {
    title, summary, url, image, type: 'article',
    head: preloadPhoto(image.replace(site, ''), '(max-width: 900px) 100vw, 824px'),
    data: [{
      '@type': 'NewsArticle', headline: title, description: summary, image: [image], mainEntityOfPage: url, inLanguage: 'ar', isAccessibleForFree: true,
      ...(added && { datePublished: added.toISOString(), dateModified: updated.toISOString() }),
      ...(n.cat && { articleSection: n.cat }),
      ...(Array.isArray(n.tags) && n.tags.length && { keywords: n.tags.map(text) }),
      author: byline ? { '@type': /^(فريق|هيئة|قسم) /.test(byline) ? 'Organization' : 'Person', name: byline, url: `${site}/author/${encodeURIComponent(n.author)}` } : org,
      publisher: org,
    }, crumbs([['الرئيسية', `${site}/`], ...(section ? [[n.cat, section]] : []), [title, url]])],
    body: `<h1>${esc(title)}</h1><p>${esc(text(n.excerpt))}</p><p>${esc(text(n.content))}</p>`,
  });
};
