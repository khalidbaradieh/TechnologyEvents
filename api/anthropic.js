// api/anthropic.js
// Vercel Serverless Function: passes the control panel's Anthropic API calls
// through, using the key the panel sends. Only pages of this site may call it.

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let sameSite = false;
  try { sameSite = new URL(req.headers.origin).host === req.headers.host; } catch (_) { /* no Origin */ }
  if (!sameSite) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const apiKey = req.headers['x-api-key'] || '';
  if (!apiKey) {
    return res.status(401).json({ error: 'Missing x-api-key header' });
  }

  const headers = {
    'Content-Type':      'application/json',
    'x-api-key':         apiKey,
    'anthropic-version': req.headers['anthropic-version'] || '2023-06-01',
  };
  if (req.headers['anthropic-beta']) headers['anthropic-beta'] = req.headers['anthropic-beta'];

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify(req.body),
    });
    return res.status(response.status).json(await response.json());
  } catch (err) {
    console.error('[Anthropic Proxy Error]', err.message);
    return res.status(502).json({ error: 'Upstream request failed' });
  }
};
