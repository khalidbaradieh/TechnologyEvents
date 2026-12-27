// api/anthropic.js — Passes the panel's web search for news on to Claude,
// using the key the panel sends. Only a signed-in, active panel member can use
// it: the database checks the sign-in and the membership.

const { DOCS } = require('./_news.js');

/** The member's own document can only be read with their own valid sign-in. */
async function isMember(token) {
  let uid;
  try { uid = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).user_id; } catch (_) { return false; }
  if (!/^[\w-]{6,128}$/.test(uid || '')) return false;
  const res = await fetch(`${DOCS}/members/${uid}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  return res.ok && (await res.json()).fields?.active?.booleanValue === true;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let sameSite = false;
  try { sameSite = new URL(req.headers.origin).host === req.headers.host; } catch (_) { /* no Origin */ }
  if (!sameSite) return res.status(403).json({ error: 'Forbidden' });

  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1] || '';
  try {
    if (!await isMember(token)) return res.status(401).json({ error: 'سجّل الدخول إلى لوحة التحكم أولاً' });
    if (!req.headers['x-api-key']) return res.status(401).json({ error: 'Missing API key' });
    if (!/^claude-/.test(req.body?.model || '')) return res.status(400).json({ error: 'Unknown model' });
    const answer = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-api-key': req.headers['x-api-key'], 'anthropic-version': '2023-06-01',
        ...(req.body?.fallbacks && { 'anthropic-beta': 'server-side-fallback-2026-07-01' }),
      },
      body: JSON.stringify(req.body),
    });
    return res.status(answer.status).json(await answer.json());
  } catch (err) {
    console.error('[anthropic]', err.message);
    return res.status(502).json({ error: 'تعذّر الاتصال بالخدمة' });
  }
};
