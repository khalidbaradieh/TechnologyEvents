// node tools/practice/server.mjs — The whole site at http://127.0.0.1:5177,
// connected to the Firebase emulators instead of the live database.
// Follows vercel.json, so addresses and security headers are the real ones.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '../..'), DB = 'http://127.0.0.1:8080', AUTH = 'http://127.0.0.1:9099';
process.env.FIRESTORE_REST = DB; process.env.FIRESTORE_PROJECT = 'demo-te';
process.env.SELF_URL = 'http://127.0.0.1:' + (process.env.PORT || 5177); // api/_snapshot.js asks this server
process.chdir(ROOT);
const require = createRequire(path.join(ROOT, 'x.js')), vercel = JSON.parse(fs.readFileSync('vercel.json'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/json', '.txt': 'text/plain; charset=utf-8' };
const rule = source => new RegExp('^' + source.replace(/\./g, '\\.').replace(/\(\\\.\*\)/g, '(.*)').replace(/\)\\\.\*\)/g, ').*)').replace(/:id/g, '([^/]+)') + '$');

/** The same files, talking to the emulators. */
const swap = (p, b) => {
  if (p === '/config.js') return b.toString().replaceAll('techevents-9c954', 'demo-te');
  if (p === '/modules/firebase.js') return b.toString().replace('import { getFirestore }', 'import { getFirestore, connectFirestoreEmulator }') + "\nconnectFirestoreEmulator(db,'127.0.0.1',8080);";
  if (p === '/modules/auth.js') return b.toString().replace('  getAuth, initializeAuth,', '  getAuth, initializeAuth, connectAuthEmulator,').replace('export const auth = getAuth(app);', `export const auth = getAuth(app);connectAuthEmulator(auth,'${AUTH}',{disableWarnings:true});`);
  return b;
};

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), query = Object.fromEntries(u.searchParams);
    let p = decodeURIComponent(u.pathname);
    for (const h of vercel.headers) if (rule(h.source).test(p)) h.headers.forEach(({ key, value }) => key !== 'Strict-Transport-Security' && res.setHeader(key, value.replace("connect-src 'self'", `connect-src 'self' ${DB} ${AUTH}`)));
    res.setHeader('cache-control', 'no-store');
    const go = vercel.redirects.find(r => r.source === p);
    if (go) { res.writeHead(307, { location: go.destination }); return res.end(); }
    if (p === '/_vercel/image') { // Vercel makes these; here the original is sent
      if (process.env.NO_SMALL_PHOTOS) { res.statusCode = 402; return res.end(); }
      res.writeHead(307, { location: query.url }); return res.end();
    }
    for (const r of vercel.rewrites) {
      const m = p.match(rule(r.source));
      if (!m) continue;
      const d = new URL(r.destination.replace(':id', encodeURIComponent(m[1] || '')), 'http://x');
      p = d.pathname;
      for (const [k, v] of d.searchParams) query[k] = v;
      break;
    }
    if (p.startsWith('/api/')) {
      if (process.env.NO_API && p === '/api/data') { res.statusCode = 503; return res.end('{}'); }
      const parts = []; for await (const c of req) parts.push(c);
      try { req.body = JSON.parse(Buffer.concat(parts)); } catch { req.body = undefined; }
      req.query = query;
      res.status = c => (res.statusCode = c, res); res.send = b => res.end(b);
      res.json = b => { res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(b)); };
      return await require(ROOT + p + '.js')(req, res);
    }
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404; res.setHeader('content-type', TYPES['.html']); return res.end(fs.readFileSync('404.html'));
    }
    res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(swap(p, fs.readFileSync(file)));
  } catch (e) { console.log(req.url, e); res.statusCode = 500; res.end(String(e)); }
}).listen(Number(process.env.PORT) || 5177, '127.0.0.1', () => console.log('Practice site: http://127.0.0.1:' + (process.env.PORT || 5177)));
