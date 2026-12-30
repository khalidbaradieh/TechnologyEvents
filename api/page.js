// api/page.js — The home page, sections, authors, the all-news page and the footer pages,
// each at its own address with its own title and description.

const { getSettings, esc, text, siteUrl, sectionPath, photoUrl, preloadPhoto } = require('./_news.js');
const { snapshot } = require('./_snapshot.js');
const { render, notFound, plain, crumbs, pages } = require('./_page.js');

const same = v => String(v || '').trim().replace(/[أإ]/g, 'ا');

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const { kind } = req.query, id = String(req.query.id || ''), site = siteUrl(req);
  const image = `${site}/assets/img/share.png`, home = ['الرئيسية', `${site}/`];
  const links = list => `<ul>${list.map(n => `<li><a href="${site}/article/${encodeURIComponent(n.id)}">${esc(text(n.title))}</a></li>`).join('')}</ul>`;
  const list  = (title, summary, path, news) => render(res, {
    title, summary, url: site + path, image,
    data: [{ '@type': 'CollectionPage', name: title, description: summary, url: site + path, inLanguage: 'ar' }, crumbs([home, [title, site + path]])],
    body: `<h1>${esc(title)}</h1>${links(news.slice(0, 50))}`,
  });

  try {
    if (kind === 'home') {
      const { cats: items, news, home: blocks, site: settings } = await snapshot(req);
      const banner = (blocks?.hero?.active ?? settings?.site_buttons?.['site-hero']) !== false;
      const front = news.filter(n => !n.fromReader || n.pin);
      const lead = front.find(n => n.pin === 'hero') || front.find(n => n.pin !== 'latest') || front[0]; // as in site-news-render.js
      return render(res, {
        title: text(settings?.seo?.title) || 'العلوم والتقنية', fullTitle: true, url: `${site}/`, image, summary: text(settings?.seo?.desc), data: [],
        head: lead && banner ? preloadPhoto(photoUrl(lead, site, items).replace(site, ''), '(max-width: 900px) 100vw, 1176px') : '',
        body: `<h1>العلوم والتقنية</h1>${links(news.slice(0, 50))}`,
      });
    }
    if (kind === 'section') {
      const { cats: items, news } = await snapshot(req);
      const cat = items.find(c => c.slug === id) || items.find(c => c.name === id);
      if (!cat) return notFound(res);
      return list(cat.name, `آخر أخبار ${cat.name}${cat.desc && !cat.desc.includes(cat.name) ? `: ${cat.desc}` : ''} من العلوم والتقنية.`, sectionPath(items, cat.name), news.filter(n => n.cat === cat.name));
    }
    if (kind === 'author') {
      const news = (await snapshot(req)).news.filter(n => n.author === id && n.showAuthor !== false);
      return news.length ? list(`أخبار ${id}`, `كل ما كتبه ${id} في العلوم والتقنية.`, `/author/${encodeURIComponent(id)}`, news) : notFound(res);
    }
    if (kind === 'latest') return list('كل الأخبار', 'كل أخبار العلوم والتقنية، الأحدث أولاً.', '/latest', (await snapshot(req)).news);

    // Footer pages. Text written in the panel comes before the starting text.
    const known = pages()[id], s = await getSettings('site');
    const item  = [['company', s.footer_company], ['more', s.footer_more]]
      .flatMap(([col, l]) => (Array.isArray(l) ? l : []).map(i => ({ ...i, key: `${col}-${i.id}` })))
      .find(i => known ? same(i.label) === same(known.title) : i.key === id && i.active !== false);
    if (!known && !item) return notFound(res);
    const title = text(item?.label) || known.title, own = text(item?.content), path = known ? `/${id}` : `/page/${encodeURIComponent(id)}`;
    return render(res, {
      title, summary: own ? own.slice(0, 180) : known?.description || title, url: site + path, image,
      data: [{ '@type': { about: 'AboutPage', contact: 'ContactPage' }[id] || 'WebPage', name: title, url: site + path, inLanguage: 'ar' }, crumbs([home, [title, site + path]])],
      body: `<h1>${esc(title)}</h1><p>${esc(own || text(known?.html))}</p>`,
    });
  } catch (err) {
    console.error('[page]', err.message);
    return plain(res);
  }
};
