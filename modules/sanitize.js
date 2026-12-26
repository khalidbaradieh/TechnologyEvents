// ================================================================
// modules/sanitize.js — Make untrusted values safe to put in HTML
// Everything read from Firestore is untrusted: visitors write contact
// messages and subscriptions, and staff with few permissions write
// articles that the manager later opens.
// ================================================================

import DOMPurify from '/modules/vendor/purify.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

/** Plain text for use inside HTML text or a quoted attribute. */
export function escHtml(v) {
  return String(v ?? '').replace(/[&<>"'`]/g, c => ENTITIES[c]);
}

/** Text for use inside a quoted JS string in an inline handler: onclick="fn('${escJs(x)}')" */
export function escJs(v) {
  return escHtml(JSON.stringify(String(v ?? '')).slice(1, -1)
    .replace(/'/g, "\\'").replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'));
}

/** Number for use unquoted in an inline handler: onclick="fn(${toNum(id)})" */
export function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Link target, or '' when it is not an ordinary web, mail or phone link. */
export function safeUrl(v) {
  const s = String(v ?? '').trim();
  try {
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(new URL(s, location.origin).protocol) ? s : '';
  } catch (_) { return ''; }
}

const purifier = DOMPurify(window);
purifier.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'IFRAME') {
    // Embedded players only: https, and never allowed to move the page itself.
    if (!/^https:\/\//i.test(node.getAttribute('src') || '')) { node.remove(); return; }
    node.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-presentation');
  }
  if (node.tagName === 'A' && node.getAttribute('target')) node.setAttribute('rel', 'noopener noreferrer');
});

/** Rich text (articles, footer pages, ad HTML) with scripts, handlers and forms removed. */
export function cleanHtml(html) {
  return purifier.sanitize(String(html ?? ''), {
    ADD_TAGS: ['iframe'],
    ADD_ATTR: ['target', 'allow', 'allowfullscreen', 'frameborder'],
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option'],
  });
}
