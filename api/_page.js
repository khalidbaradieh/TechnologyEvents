// api/_page.js — site.html with the right title, description, picture and
// text already in it, for search engines and shared links.

const fs   = require('fs');
const path = require('path');
const { esc } = require('./_news.js');

const file = name => fs.readFileSync(path.join(process.cwd(), name), 'utf8');
const BRAND = 'العلوم والتقنية';

exports.pages = () => JSON.parse(file('assets/data/pages.json'));
exports.notFound = res => { res.setHeader('Cache-Control', 'public, s-maxage=30'); return res.status(404).send(file('404.html')); };
/** The page still loads its content in the browser when the database cannot be reached here. */
exports.plain = res => { res.setHeader('Cache-Control', 'no-store'); return res.status(200).send(file('site.html')); };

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
    .replace(/<body[^>]*>/, b => `${b}\n<noscript>${p.body}</noscript>`);
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=600');
  return res.status(200).send(html);
};

/** "Home > section > story", which Google shows above the title. */
exports.crumbs = list => ({ '@type': 'BreadcrumbList',
  itemListElement: list.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });
