// api/_page.js — site.html with the right title, description, picture and
// text already in it, for search engines and shared links.

const fs   = require('fs');
const path = require('path');
const { esc } = require('./_news.js');

const file = name => fs.readFileSync(path.join(process.cwd(), name), 'utf8');
const BRAND = 'العلوم والتقنية';

exports.pages = () => JSON.parse(file('assets/data/pages.json'));
exports.notFound = res => { res.setHeader('Cache-Control', 'public, s-maxage=30'); return res.status(404).send(file('404.html')); };
/**
 * The database cannot be reached here. Sent as an error, so Vercel shows the last good page
 * instead if it has one, and Google asks again later. Without one, this page still opens and
 * loads its content in the browser.
 */
exports.plain = res => { res.setHeader('Cache-Control', 'no-store'); return res.status(500).send(file('site.html')); };

/** @param {{title,summary,url,image,type,data:Object[],body:string,head:string,fullTitle:boolean}} p — body and head are HTML and must already be escaped */
exports.render = (res, p) => {
  const title  = p.fullTitle ? p.title : `${p.title} — ${BRAND}`;
  const values = {
    'meta-description': p.summary, 'og-type': p.type || 'website', 'og-title': p.type === 'article' ? p.title : title, 'og-description': p.summary,
    'og-image': p.image, 'og-url': p.url, 'tw-title': p.title, 'tw-description': p.summary, 'tw-image': p.image,
  };
  let html = file('site.html')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace(/(<link rel="canonical" id="canonical" href=")[^"]*/, (_, a) => a + esc(p.url));
  for (const [id, value] of Object.entries(values)) {
    if (value) html = html.replace(new RegExp(`(<meta [^>]*id="${id}"\\s+content=")[^"]*`), (_, a) => a + esc(value));
  }
  html = html
    .replace('</head>', () => p.data.map(d =>
      `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...d }).replace(/</g, '\\u003c')}</script>\n`).join('') + (p.head || '') + '</head>')
    .replace(/<body[^>]*>/, b => p.article ? b : `${b}\n<noscript>${p.body}</noscript>`);
  if (p.article) html = fillArticle(html, p.article);
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400');
  return res.status(200).send(html);
};

/**
 * The story already open in the page, so it shows before the scripts run;
 * site-article.js then puts in the full text. Every value must already be escaped HTML.
 * @param {{id,cat,title,meta,photo,summary,body}} a
 */
function fillArticle(html, a) {
  const fill = (re, value) => { html = html.replace(re, (_, open, close) => open + value + close); };
  html = html.replace('<div id="article-page" tabindex="-1">', () => `<div id="article-page" tabindex="-1" style="display:block" data-ssr="${a.id}">`);
  fill(/(<p class="article-cat" id="article-cat">)(<\/p>)/, a.cat);
  fill(/(<div class="article-topbar-title" id="article-topbar-title">)(<\/div>)/, a.title);
  fill(/(<h1 class="article-title" id="article-title">)(<\/h1>)/, a.title);
  fill(/(<div class="article-meta" id="article-meta">)(<\/div>)/, a.meta);
  fill(/(<div class="article-hero-img" id="article-hero-img">)(<\/div>)/, a.photo);
  if (a.summary) html = html.replace('<div class="article-summary" id="article-summary" style="display:none"></div>',
    () => `<div class="article-summary" id="article-summary">${a.summary}</div>`);
  fill(/(<div class="article-body" id="article-body">)(<\/div>)/, a.body);
  return html;
}

/** "Home > section > story", which Google shows above the title. */
exports.crumbs = list => ({ '@type': 'BreadcrumbList',
  itemListElement: list.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });
