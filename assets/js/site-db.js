// ================================================================
// assets/js/site-db.js — The database, loaded only when it is needed.
// Pages show their content from /api/data (site-data.js); the database
// itself is for likes, read counts, forms, visits and live changes.
// ================================================================

let _ready = null;

/** { db, doc, getDoc, setDoc, … } */
export const fire = () => (_ready ??= Promise.all([
  import('/modules/firebase.js'),
  import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js'),
]).then(([own, sdk]) => ({ ...sdk, db: own.db })).catch(e => { _ready = null; throw e; }));
