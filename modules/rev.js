// ================================================================
// modules/rev.js — Tells the site that something was published.
// The panel calls siteChanged() after every write visitors can see.
// It notes the moment in settings/rev, which open pages watch, and
// api/data.js then prepares a fresh answer (see README.md).
// The panel's own copy of the stories follows it too (admin-copy.js).
// ================================================================

import { db } from '/modules/firebase.js';
import { doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const REF = () => doc(db, 'settings', 'rev');
// Remembered until it is sent, for a page closed right after saving
const OWED = 'atq_rev_owed';
const _owe = yes => { try { yes ? localStorage.setItem(OWED, '1') : localStorage.removeItem(OWED); } catch (_) { /* private mode */ } };
const _write = () => setDoc(REF(), { at: serverTimestamp() });

/** Call before a write, so the note is sent even if the page closes before the answer. */
export const changeComing = () => _owe(true);

/** Sends the note of an earlier visit that left too soon. The panel calls it when it opens. */
export async function sendOwedNote() {
  try { if (localStorage.getItem(OWED)) { await _write(); _owe(false); } } catch (e) { console.warn('[Rev]', e); }
}

/** The moment of the last change, 0 when unknown. */
export const lastChange = async () => (await getDoc(REF())).data()?.at?.toMillis?.() || 0;

let _timer = null, _known = [];
/**
 * Several writes in a row are one change. `follow(before, now)` is given only by a
 * caller whose write is already in the panel's copy; one without it leaves the copy behind.
 */
export function siteChanged(follow = null) {
  _known.push(follow);
  _owe(true);
  clearTimeout(_timer);
  _timer = setTimeout(async () => {
    const all = _known;
    _timer = null; _known = [];
    try {
      const before = all.every(Boolean) ? await lastChange().catch(() => 0) : 0;
      await _write();
      if (!_timer) _owe(false);
      if (before) all[0](before, await lastChange());
    } catch (e) { console.warn('[Rev]', e); }
  }, 300);
}
