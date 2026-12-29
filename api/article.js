// api/article.js — /article/<id>: the site with this article's title, summary
// and photo in the page head, so shared links and search engines show them.

const { getArticle, getSettings, esc, text, siteUrl, photoUrl, addedAt, sectionPath, preloadPhoto, blocks, photoTag } = require('./_news.js');
const { render, notFound, plain, crumbs } = require('./_page.js');

const PHOTO_SIZES = '(max-width: 900px) 100vw, 824px'; // SIZES.article in site-cards.js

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
    head: preloadPhoto(image.replace(site, ''), PHOTO_SIZES),
    data: [{
      '@type': 'NewsArticle', headline: title, description: summary, image: [image], mainEntityOfPage: url, inLanguage: 'ar', isAccessibleForFree: true,
      ...(added && { datePublished: added.toISOString(), dateModified: updated.toISOString() }),
      ...(n.cat && { articleSection: n.cat }),
      ...(Array.isArray(n.tags) && n.tags.length && { keywords: n.tags.map(text) }),
      author: byline ? { '@type': /^(فريق|هيئة|قسم) /.test(byline) ? 'Organization' : 'Person', name: byline, url: `${site}/author/${encodeURIComponent(n.author)}` } : org,
      publisher: org,
    }, crumbs([['الرئيسية', `${site}/`], ...(section ? [[n.cat, section]] : []), [title, url]])],
    article: {
      id: esc(n.id), title: esc(title),
      cat: n.cat ? `<a href="${esc(sectionPath(cats, n.cat))}" data-cat="${esc(n.cat)}">${esc(n.cat)}</a>` : '',
      meta: byline ? `<a class="by" href="/author/${esc(encodeURIComponent(n.author))}" data-author="${esc(n.author)}">${esc(n.author)}</a>` : '',
      photo: photoTag(image.replace(site, ''), PHOTO_SIZES, n.thumbnail && n.photoCaption ? text(n.photoCaption) : title),
      // As in site-article.js: a reader's article has its first lines as a summary, which would only repeat.
      summary: text(n.excerpt) && !(n.fromReader && text(n.excerpt).endsWith('…')) ? `<p>${esc(text(n.excerpt))}</p>` : '',
      body: blocks(n.content),
    },
  });
};
