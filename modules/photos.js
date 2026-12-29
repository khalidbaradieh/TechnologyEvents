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

// ── Photos in the size they are shown ─────────────────────────────
// Vercel makes small copies of photos from these sites. The hosts and widths
// must also be in vercel.json and api/_news.js (tools/check.mjs compares them).
const PHOTO_HOSTS = ['images-assets.nasa.gov', 'www.nasa.gov', 'assets.science.nasa.gov', 'upload.wikimedia.org', 'thumb.wikimedia.org', 'pd.w.org', 'live.staticflickr.com', 'images.rawpixel.com', 'images.unsplash.com', 'images.pexels.com', 'mmx.prnewswire.com', 'www.tuwien.at', 'lh3.googleusercontent.com', 'wimg.heraldcorp.com'];
const WIDTHS = [256, 480, 828, 1280];

/** { src, srcset, original } — original is used if a small copy cannot be made. */
export function photoSizes(url) {
  let host = '';
  try { host = new URL(url).host; } catch (_) { /* our own picture */ }
  if (!PHOTO_HOSTS.includes(host)) return { src: url };
  const at = w => `/_vercel/image?url=${encodeURIComponent(url)}&w=${w}&q=70`;
  return { src: at(828), srcset: WIDTHS.map(w => `${at(w)} ${w}w`).join(', '), original: url };
}
