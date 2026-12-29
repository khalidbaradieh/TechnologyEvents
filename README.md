# العلوم والتقنية

Arabic science and technology news site: https://scitech-news.vercel.app
الشرح بالعربية: [docs/دليل-الصيانة.md](docs/دليل-الصيانة.md)

Plain HTML, CSS and JavaScript. Nothing to install or build. Vercel publishes the
`main` branch by itself; the content is in Firebase (project `techevents-9c954`).

## Where things are

| Path | What it is |
|---|---|
| `site.html` | The public page: home, stories and sections |
| `admin.html` | The panel, لوحة التحكم |
| `login.html`, `password.html` | Signing in, changing the password. Apart from the panel, so it has no password field |
| `rbac.html` | Members, roles and permissions |
| `404.html` | Address not found |
| `config.js` | Names of the site, database and stored keys |
| `assets/css/` | `tokens.css` colours and fonts, `main.css` site, `admin.css` panel, `rbac.css` members page |
| `assets/js/site-*.js` | The public site; `main.js` starts it |
| `assets/js/admin*.js` | The panel; `admin.js` starts it |
| `assets/js/rbac*.js` | Members page; `rbac-engine.js` lists every permission and the pages it opens |
| `assets/data/pages.json` | Text of من نحن, سياسة الخصوصية and the other fixed pages |
| `modules/` | Shared by all pages: sign-in, database, photos, text cleaning |
| `api/` | Small server functions: page titles for Google and WhatsApp, content, feeds, sitemap, AI search |
| `firestore.rules` | Who may read and write what. **The real lock; the pages only hide buttons** |
| `vercel.json` | Addresses, security headers, photo sizes |
| `tools/` | Checks and the practice copy; not published |

## How content reaches readers

1. The panel saves to Firebase, then notes the moment in `settings/rev` (`modules/rev.js`).
2. `api/_snapshot.js` reads the stories once after a change; Vercel keeps the copy, and every
   page, feed and sitemap uses it. If the database stops answering, the last good copy is shown.
3. Open pages watch `settings/rev` and ask for the new answer (`site-data.js`).

So a visit costs very few database reads, and a change appears within seconds. The free
database plan allows 50,000 reads a day (one a story each time the stories are read). The
panel keeps its own copy too and reads the stories again only after a change (`admin-copy.js`).

## Before publishing

```bash
node tools/check.mjs
```

It checks that the files, buttons, permissions, pages and photo sites agree.
To try changes without touching the live site, see `tools/practice/README.md`.

`firestore.rules` is **not** published by Vercel. When it changes, paste it in
Firebase → Firestore → Rules → Publish, together with the site.

## Common changes

- **A new permission:** add it to `PERMISSIONS`, `PERM_PAGE_MAP` and the roles in
  `rbac-engine.js`, raise `CATALOG_VERSION`, list it in `ADDED`, and use it in
  `firestore.rules`. Then open the members page once as manager.
- **A new site for photos:** add its host in `vercel.json`, `modules/photos.js` and
  `api/_news.js`. Photos from other sites still work, at their original size.
- **Stored data changed shape:** raise `VERSION` in `config.js` so browsers forget old copies.
- **Colours:** `tokens.css`, or the theme colour in the panel.

## Keep

`googlecff2f2eeb0e5dc12.html` proves ownership to Google Search Console.
`.well-known/security.txt` has a date that must be renewed before December 2027.
