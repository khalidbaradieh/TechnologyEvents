// ================================================================
// modules/stats.js — What the visit counter stores, shared by the site
// (writes) and the panel (reads). firestore.rules checks the same names.
//
//   stats/{day}               totals of one day
//   stats_reads/{day}_{story} reads of one story on one day
//   online/{visit}            when a visit was last active, and the story open
//
// A day is a number of days since 1970, in Riyadh time (UTC+3).
// Nothing here says who the visitor is: no name, address or IP.
// ================================================================

const DAY_MS = 864e5, ZONE_MS = 3 * 36e5;
export const statsDay  = (time = Date.now()) => Math.floor((time + ZONE_MS) / DAY_MS);
export const dayToDate = day => new Date(day * DAY_MS); // midnight UTC of that date

export const DEVICES = [['phone', 'هاتف'], ['desktop', 'كمبيوتر'], ['tablet', 'جهاز لوحي']];
export const SOURCES = [['direct', 'مباشر أو غير معروف'], ['search', 'محركات البحث'], ['social', 'وسائل التواصل'], ['other', 'مواقع أخرى']];

export const PING_MS   = 2 * 60e3;  // how often an open page says it is still open
export const ONLINE_MS = 5 * 60e3;  // counted as online for this long after the last sign
