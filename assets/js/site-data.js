// ================================================================
// assets/js/site-data.js — Where the pages get their content.
//   loadAll()      stories (without their text) and settings
//   loadStory(id)  the text and the approved comments of one story
//   watchChanges() tells an open page when something was published
// api/data.js prepares and caches the answers. If it cannot be reached,
// the same content is read from the database directly.
// ================================================================

import { fire } from '/assets/js/site-db.js';
import { DB }   from '/config.js';

const _get = async url => {
  const res = await fetch(url);
  if (!res.ok) throw Object.assign(new Error(`${url} ${res.status}`), { status: res.status });
  return res.json();
};

async function _fromDatabase() {
  const { db, collection, doc, getDoc, getDocs, query, where } = await fire();
  const setting = async id => (await getDoc(doc(db, DB.SETTINGS, id))).data() || {};
  const [news, site, cats, latest, breaking, sections] = await Promise.all([
    getDocs(query(collection(db, DB.NEWS), where('status', 'in', ['منشور', 'مجدول - تم النشر', 'مجدول']))),
    ...['site', 'cats', 'latest', 'breaking', 'custom_sections'].map(setting),
  ]);
  return {
    rev: 0, views: {}, site,
    news: news.docs.map(d => ({ id: d.id, ...d.data() })).filter(n => n.title).sort((a, b) => Number(b.id) - Number(a.id)),
    cats: cats.items || [], latest: latest.items || [], breaking: breaking.items || [], sections: sections.items || [], home: sections.home || {},
  };
}

/** @param {number} rev — ask for the content as it was changed at this moment */
export const loadAll = rev => _get('/api/data' + (rev ? `?v=${rev}` : '')).catch(e => {
  console.warn('[Data]', e.message);
  return _fromDatabase();
});

const _stories = new Map();
let _rev = 0;
export const forgetStories = rev => { _stories.clear(); _rev = rev || 0; };
export function loadStory(id) {
  const key = String(id);
  if (!_stories.has(key)) {
    _stories.set(key, _get(`/api/data?id=${encodeURIComponent(key)}${_rev ? `&v=${_rev}` : ''}`)
      .catch(e => { _stories.delete(key); throw e; }));
  }
  return _stories.get(key);
}

/** Get a story ready when the reader is about to open it. */
const _soon = e => {
  const id = e.target.closest?.('[data-open]')?.dataset.open;
  if (id && !navigator.connection?.saveData) loadStory(id).catch(() => { /* asked again on opening */ });
};
document.addEventListener('pointerover', _soon, { passive: true });
document.addEventListener('touchstart', _soon, { passive: true });

/** Calls back with the moment of the last change, now and after every change. */
export async function watchChanges(onChange) {
  try {
    const { db, doc, onSnapshot } = await fire();
    onSnapshot(doc(db, DB.SETTINGS, 'rev'), snap => onChange(snap.data()?.at?.toMillis?.() || 0), () => { /* the page works without it */ });
  } catch (_) { /* same */ }
}
