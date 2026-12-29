// api/_webpush.js — Sends one Web Push message, with no outside package.
// The message is encrypted for the reader's browser (RFC 8291, aes128gcm)
// and signed with the site's VAPID key (RFC 8292), so the browser's push
// service (Google, Mozilla, Apple) accepts it and only that browser can read it.
// Files that start with "_" are not reachable from outside.

const crypto = require('crypto');

const b64u   = buf => Buffer.from(buf).toString('base64url');
const fromB64u = s => Buffer.from(String(s), 'base64url');
const hkdf   = (salt, ikm, info, length) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));

/** Authorization header for one push service: a signed token that says the message comes from this site. */
function vapid(endpoint, { publicKey, privateKey, subject }) {
  const pub = fromB64u(publicKey);
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } });
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const sig  = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}

/** The message, encrypted for one subscription: { endpoint, keys: { p256dh, auth } }. */
function encrypt(keys, text) {
  const reader = fromB64u(keys.p256dh), secret = fromB64u(keys.auth);
  const ecdh = crypto.createECDH('prime256v1');
  const ours = ecdh.generateKeys();               // a new key for every message
  const shared = ecdh.computeSecret(reader);
  const salt = crypto.randomBytes(16);
  const ikm   = hkdf(secret, shared, Buffer.concat([Buffer.from('WebPush: info\0'), reader, ours]), 32);
  const cek   = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([ours.length]), ours, sealed]);
}

/**
 * Send `data` (an object, sent as JSON) to one subscription.
 * Returns the push service's status: 201 sent; 404 or 410 the reader unsubscribed.
 */
async function send(sub, data, vapidKeys, { ttl = 24 * 3600 } = {}) {
  const res = await fetch(sub.endpoint, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high',
      Authorization: vapid(sub.endpoint, vapidKeys) },
    body: encrypt(sub.keys, JSON.stringify(data)),
  });
  return res.status;
}

module.exports = { send, encrypt, vapid };
