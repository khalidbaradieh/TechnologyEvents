// node tools/check.mjs — Quick checks before publishing; needs nothing installed.
//   every script parses, every imported file exists, permissions, pages and
//   database rules match, photo sites are the same in the three places
//   that list them, and no buttons call a function that does not exist.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
const list = (dir, ext) => fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(ext)).map(f => path.join(dir, f));
let bad = 0;
const check = (name, problems) => { if (problems.length) bad++; console.log(problems.length ? 'FAIL' : 'ok  ', name, problems.length ? '\n     ' + problems.join('\n     ') : ''); };
const all = (text, re) => [...text.matchAll(re)].map(m => m[1]);

const scripts = ['config.js', ...list('assets/js', '.js'), ...list('modules', '.js'), ...list('api', '.js')];
check('scripts parse', scripts.filter(f => { try { execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'pipe' }); } catch { return true; } }));
check('imported files exist', scripts.flatMap(f => all(read(f), /from '(\/[^']+)'|import\('(\/[^']+)'\)/g).filter(x => x && !fs.existsSync(path.join(root, x))).map(x => `${f}: ${x}`)));

const pages = ['site.html', 'admin.html', 'login.html', 'password.html', 'rbac.html', '404.html'];
check('files named in the pages exist', pages.flatMap(f => all(read(f), /(?:src|href)="(\/(?:assets|modules)\/[^"]+)"/g).filter(x => !fs.existsSync(path.join(root, x))).map(x => `${f}: ${x}`)));
check('no id is used twice', pages.flatMap(f => { const ids = all(read(f), /\sid="([^"$]+)"/g); return [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))].map(x => `${f}: ${x}`); }));

// Photos
const vercel = JSON.parse(read('vercel.json')), hosts = f => all(read(f).match(/PHOTO_HOSTS = \[([^\]]+)/)[1], /'([^']+)'/g).sort().join();
const widths = f => read(f).match(/WIDTHS = \[([^\]]+)/)[1].replace(/\s/g, '');
check('photo sites and widths match', ['modules/photos.js', 'api/_news.js'].filter(f => hosts(f) !== [...vercel.images.domains].sort().join() || widths(f) !== vercel.images.sizes.join()));

// Permissions
const engine = await import(path.join(root, 'assets/js/rbac-engine.js')), known = new Set(engine.PERMISSIONS.map(p => p.id));
const admin = read('admin.html'), panel = list('assets/js', '.js').filter(f => /admin/.test(f)).map(read).join('\n'), rules = read('firestore.rules');
const unknown = (from, ids) => [...new Set(ids)].filter(x => !known.has(x)).map(x => `${from}: ${x}`);
check('every permission used exists', [
  ...unknown('admin.html', all(admin, /data-perm="([^"]+)"/g).flatMap(x => x.split('|'))), ...unknown('panel scripts', all(panel, /_hasPerm\('([^']+)'\)/g)),
  ...unknown('firestore.rules', all(rules, /has\('([^']+)'\)/g).filter(x => x !== 'view_reports')), // kept for roles saved long ago
  ...unknown('roles', engine.DEFAULT_ROLES.flatMap(r => r.perms).filter(x => x !== '*')), ...unknown('pages', Object.keys(engine.PERM_PAGE_MAP)),
]);
check('every permission opens a page', [...known].filter(p => !engine.PERM_PAGE_MAP[p]));
const menu = new Set(all(admin, /class="nav-item[^>]*data-page="([^"]+)"/g)), mapped = new Set(Object.values(engine.PERM_PAGE_MAP).flat());
check('menu and permissions name the same pages', [...[...menu].filter(p => !mapped.has(p)).map(p => `only in the menu: ${p}`), ...[...mapped].filter(p => !menu.has(p)).map(p => `only in the permissions: ${p}`)]);
check('every page of the menu exists', [...menu].filter(p => p !== 'editors' && !admin.includes(`id="page-${p}"`)));

const tabs = [...admin.matchAll(/role="tab"[^>]*data-perm="([^"]+)"[^>]*>([^<]+)</g)], alone = tabs.filter(t => !t[1].includes('|') && tabs.filter(x => x[1] === t[1]).length === 1);
check('tabs and permissions have the same names', alone.filter(([, p, name]) => engine.PERMISSIONS.find(x => x.id === p)?.label !== name.trim()).map(([, p, name]) => `${p}: ${name}`));

// Buttons
const missing = (html, code) => [...new Set(all(html, /\son[a-z]+="(?:if\([^)]*\))?(\w+)\(/g))].filter(f => !/^(if|document|event|history|confirm)$/.test(f) && !new RegExp(`window\\.${f}\\s*=|window\\['${f}'\\]|\\b${f},`).test(code));
check('panel buttons work', missing(admin + panel, panel));
check('members page buttons work', missing(read('rbac.html') + read('assets/js/rbac.js'), read('assets/js/rbac.js')));
check('site buttons work', all(read('site.html') + read('assets/js/site-ads.js'), /data-do="([^"]+)"/g).filter(f => !new RegExp(`\\b${f}\\b`).test(read('assets/js/main.js').split('const ACTIONS')[1].split('};')[0])));
check('no inline scripts on the site', ['site.html', 'login.html', 'password.html'].flatMap(f => all(read(f), /(\son[a-z]+=)"/g)));
check('no password field in the panel', all(admin + panel, /(type=["']?password|(?:current|new)-password)/g));

console.log(bad ? `\n${bad} checks failed` : '\nAll checks passed');
process.exit(bad ? 1 : 0);
