// ================================================================
// modules/rev.js — Tells the site that something was published.
// The panel calls siteChanged() after every write visitors can see.
// It notes the moment in settings/rev, which open pages watch, and
// api/data.js then prepares a fresh answer (see README.md).
// ================================================================

import { db } from '/modules/firebase.js';
import { doc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

let _timer = null;
/** Several writes in a row are one change. */
export function siteChanged() {
  clearTimeout(_timer);
  _timer = setTimeout(() => setDoc(doc(db, 'settings', 'rev'), { at: serverTimestamp() })
    .catch(e => console.warn('[Rev]', e)), 300);
}
