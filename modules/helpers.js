// ================================================================
// modules/helpers.js — Pure utility functions (no DOM, no Firebase)
// Shared across all page-level JS modules.
// ================================================================

/**
 * Strip HTML tags from a string, returning plain text.
 * Used on card excerpts so rich formatting doesn't leak as literal tags.
 * @param {string} html
 * @returns {string}
 */
export function stripTags(html) {
  if (!html) return '';
  // DOMParser documents are inert: nothing in the markup loads or runs.
  return (new DOMParser().parseFromString(String(html), 'text/html').body.textContent || '').trim();
}

/**
 * Convert Western (ASCII) digits 0-9 to Arabic-Indic ٠-٩.
 * @param {string|number} n
 * @returns {string}
 */
export function toArabicDigits(n) {
  return String(n).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

/**
 * Convert Arabic-Indic digits ٠-٩ to Western (ASCII) digits 0-9.
 * @param {string|number} s
 * @returns {string}
 */
export function toWesternDigits(s) {
  return String(s || '0').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

/**
 * Format a number using Arabic compact notation (k → ألف, M → م).
 * Returns Arabic-Indic digits.
 * @param {number} n
 * @returns {string}
 */
export function formatCount(n) {
  if (n >= 1_000_000) return toArabicDigits((n / 1_000_000).toFixed(1).replace('.0', '')) + 'م';
  if (n >= 1_000)     return toArabicDigits((n / 1_000).toFixed(1).replace('.0', '')) + 'ألف';
  return toArabicDigits(n);
}

/**
 * Parse an Arabic-Indic or Western digit string to an integer.
 * @param {string|number} s
 * @returns {number}
 */
export function parseCount(s) {
  return parseInt(toWesternDigits(s).replace(/[^\d]/g, '')) || 0;
}

/** @param {number} mins — e.g. ٤ → "٤ دقائق قراءة" */
export function readTime(mins) {
  if (mins <= 1) return 'دقيقة قراءة';
  if (mins === 2) return 'دقيقتا قراءة';
  return toArabicDigits(mins) + (mins <= 10 ? ' دقائق قراءة' : ' دقيقة قراءة');
}

/**
 * Text as the search compares it: without vowel marks, and with the letters
 * people type in different ways (أ/ا، ة/ه، ى/ي) made equal.
 */
export const searchKey = text => toWesternDigits(text || ' ').toLowerCase()
  .replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى|ئ/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه').trim();

/**
 * Debounce: returns a function that delays execution until after `delay` ms
 * have elapsed since the last call.
 * @param {Function} fn
 * @param {number} delay  ms
 * @returns {Function}
 */
export function debounce(fn, delay) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), delay); };
}

/**
 * Show a brief toast notification.
 * Safe to call from any module — creates/removes its own DOM node.
 * @param {string} msg
 * @param {number} [duration=2500]
 */
export function showToast(msg, duration = 2500) {
  // Delegate to window._showToast if overridden (admin uses its own toast)
  if (typeof window._showToast === 'function') { window._showToast(msg); return; }
  const t = document.createElement('div');
  t.style.cssText = [
    'position:fixed', 'bottom:28px', 'right:28px',
    'background:var(--dark-3,#1C1C22)', 'border:1px solid var(--border,rgba(201,168,76,.15))',
    'color:var(--text,#F0EDE6)', 'padding:10px 20px', 'border-radius:10px',
    'font-size:13px', 'z-index:9999', 'direction:rtl', 'font-family:inherit',
    'box-shadow:0 4px 20px rgba(0,0,0,.4)',
  ].join(';');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), duration);
}

/**
 * Safely read a value from localStorage (returns null on error / not set).
 * @param {string} key
 * @returns {string|null}
 */
export function lsGet(key) {
  try { return localStorage.getItem(key); } catch (_) { return null; }
}

/**
 * Safely write a value to localStorage (silent on quota / private-mode errors).
 * @param {string} key
 * @param {string} value
 */
export function lsSet(key, value) {
  try { localStorage.setItem(key, value); } catch (_) { /* silent */ }
}

/**
 * Safely remove a key from localStorage.
 * @param {string} key
 */
export function lsRemove(key) {
  try { localStorage.removeItem(key); } catch (_) { /* silent */ }
}

/**
 * Safely JSON.parse; returns fallback on error.
 * @param {string|null} str
 * @param {*} fallback
 * @returns {*}
 */
export function jsonParse(str, fallback = null) {
  try { return str ? JSON.parse(str) : fallback; } catch (_) { return fallback; }
}

/**
 * The day of a story as [year, month, day]: its written date (day first, or year
 * first), else the moment in its id. Null if neither can be read.
 */
export function storyDate(n) {
  const p = toWesternDigits(n.date || '').split(/[^0-9]+/).filter(Boolean).map(Number);
  const [y, m, d] = p[0] > 999 ? p : [p[2], p[1], p[0]];
  if (p.length >= 3 && y > 999 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return [y, m, d];
  const t = Number(n.id) > 1e12 ? new Date(Number(n.id)) : null;
  return t && [t.getFullYear(), t.getMonth() + 1, t.getDate()];
}
