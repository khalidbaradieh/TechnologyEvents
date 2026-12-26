// ================================================================
// assets/js/site-kashida.js — The site's signature: the name of the site,
// stretched with a kashida until the line fills the space available.
// ================================================================

import { escHtml } from '/modules/sanitize.js';

// Letters that connect to the letter after them, and letters that connect to the one before.
const JOINS_NEXT = 'بتثجحخسشصضطظعغفقكلمنهيئ';
const JOINS_PREV = JOINS_NEXT + 'اأإآدذرزوؤةى';
const ALEFS      = 'اأإآ';

/** Index after which a kashida can go in this word, or -1. The last joint wins. */
function _joint(word) {
  for (let i = word.length - 2; i >= 0; i--) {
    const a = word[i], b = word[i + 1];
    if (a === 'ل' && ALEFS.includes(b)) continue; // lam-alef is one shape
    if (JOINS_NEXT.includes(a) && JOINS_PREV.includes(b)) return i;
  }
  return -1;
}

/**
 * HTML for a stretched line. Screen readers get the plain text from the caller's aria-label.
 * @param {string} text
 */
export function kashidaHtml(text) {
  const words = String(text || '').trim().split(/\s+/);
  const wi = words.findIndex(w => _joint(w) !== -1);
  if (wi === -1) return `<span>${escHtml(words.join(' '))}</span>`;
  const w = words[wi], j = _joint(w);
  const before = [...words.slice(0, wi), w.slice(0, j + 1) + 'ـ'].join(' ');
  const after  = 'ـ' + w.slice(j + 1);
  const rest   = words.slice(wi + 1).join(' ');
  return `<span>${escHtml(before)}</span><i>${'ـ'.repeat(200)}</i><span>${escHtml(after)}</span>` +
         (rest ? `<span class="k-rest">${escHtml(rest)}</span>` : '');
}

/** Write the brand name everywhere it appears. */
export function setBrand(name) {
  if (!name) return;
  document.querySelectorAll('.nav-logo-text').forEach(el => {
    if (el.dataset.brand === name) return;
    el.dataset.brand = name;
    if (el.classList.contains('k')) {
      el.style.setProperty('--n', Math.max(12, name.length));
      el.setAttribute('aria-label', name);
      el.innerHTML = kashidaHtml(name);
    } else {
      el.textContent = name;
    }
  });
}
