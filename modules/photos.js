// ================================================================
// modules/photos.js — The picture of a story that has no photo.
// A section's own picture comes from the panel's sections page; until one
// is chosen, the site uses its drawings in /assets/img/sections.
// api/_news.js has the same list for shared links.
// ================================================================

const DRAWN = {
  ai: 'الذكاء الاصطناعي', devices: 'الهواتف والأجهزة', space: 'الفضاء',
  science: 'العلوم', health: 'الصحة والطب', climate: 'البيئة والمناخ', security: 'الأمن الرقمي',
  business: 'الشركات والأعمال', gaming: 'ألعاب الفيديو', ev: 'السيارات الكهربائية', robots: 'الروبوتات', biotech: 'التقنية الحيوية',
};

/**
 * @param {Object[]} cats — the panel's sections
 * @param {string} name — section name
 * @param {number|string} id — story id; picks one of three colours, so lists do not repeat one picture
 */
export function defaultPhoto(cats, name, id = 0) {
  const cat = (cats || []).find(c => c?.name === name);
  if (cat?.photo) return cat.photo;
  const key = DRAWN[cat?.slug] ? cat.slug : Object.keys(DRAWN).find(k => DRAWN[k] === name) || 'general';
  return `/assets/img/sections/${key}-${((Number(id) || 0) % 3) + 1}.jpg`;
}
