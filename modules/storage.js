// ================================================================
// modules/storage.js — Typed localStorage wrappers
// ================================================================

import { jsonParse, lsGet, lsSet } from '/modules/helpers.js';

// ── Bookmarks ────────────────────────────────────────────────────
/** @returns {{ id:number|string, title:string, cat:string, date:string, thumbnail:string }[]} */
export function getBookmarks()          { return jsonParse(lsGet('atq_bookmarks'), []); }
export function saveBookmarks(list)     { lsSet('atq_bookmarks', JSON.stringify(list)); }

// ── Likes given from this browser ─────────────────────────────
/** @returns {Record<string, true>} */
export function getLikedByMe()          { return jsonParse(lsGet('atq_liked_by_me'), {}); }
export function saveLikedByMe(m)        { lsSet('atq_liked_by_me', JSON.stringify(m)); }

// ── Content caches (filled by main.js, cleared when VERSION in config.js changes) ──
export function getCachedNews()         { return jsonParse(lsGet('atq_cache_news'), null); }
export function getCachedLatest()       { return jsonParse(lsGet('atq_cache_latest'), null); }
export function getCachedSite()         { return jsonParse(lsGet('atq_cache_site'), null); }
export function getCachedBreaking()     { return jsonParse(lsGet('atq_cache_breaking'), null); }
export function getCachedCats()         { return jsonParse(lsGet('atq_cache_cats'), null); }
