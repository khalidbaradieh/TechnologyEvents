// ================================================================
// assets/js/admin.js — Admin dashboard script
// Extracted from admin.html. Import paths updated for /assets/js/ location.
// TDZ fix: _siteSettingsCache declaration moved before referencing IIFE.
// ================================================================

import { DB, VERSION, STORE } from '/config.js';
import {
  DEFAULT_ROLES   as _ENGINE_DEFAULT_ROLES,
  PERM_PAGE_MAP   as _ENGINE_PERM_PAGE_MAP,
  NEWS_SUBTAB_PERMS as _ENGINE_NEWS_SUBTAB_PERMS,
  getEffectivePerms as _engineGetEffectivePerms,
} from '/assets/js/rbac-engine.js';
import {
  initSections, initAdminSections, checkedSections, setStorySections,
} from '/assets/js/admin-sections.js';
import { initSideLists, renderSideLists, setStoryLists, storyLists, markedListNames } from '/assets/js/admin-side-lists.js';
import { initVisitStats, loadVisitStats, stopVisitStats, loadReadCounts, readCount, readCounts } from '/assets/js/admin-stats.js';
import { initSubmissions, watchSubmissions, waitingSubmissions, submissionsHtml } from '/assets/js/admin-submissions.js';
import { initComments, watchComments, renderComments } from '/assets/js/admin-comments.js';
import { initImport, renderImport } from '/assets/js/admin-import.js';
import { db as _db } from '/modules/firebase.js';
import { escHtml, escJs, toNum, cleanHtml } from '/modules/sanitize.js';
import { defaultPhoto } from '/modules/photos.js';
import {
  signInMember, currentMember, listMembers, buildSession, watchMembership, watchSignOut,
  signOutMember, changeOwnPassword, requestReset, authMessage, isBadCredentials, MIN_PASSWORD,
} from '/modules/auth.js';
import { siteChanged } from '/modules/rev.js';
import { storyDate } from '/modules/helpers.js';
import { collection, doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, onSnapshot, query, orderBy, getCountFromServer, writeBatch, where }
         from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';


// ── Cache Busting ─────────────────────────────────────────────
// If VERSION changed since last visit, wipe stale localStorage caches
// (keeps auth/passwords/RBAC intact, only clears content caches)
(function _bustCacheIfNeeded() {
  try {
    const prev = localStorage.getItem(STORE.VERSION);
    if (prev !== VERSION) {
      [STORE.NEWS, STORE.LATEST, STORE.BREAKING, STORE.CATS,
       STORE.SITE_BTN, STORE.TICKER_SPD, STORE.TICKER_VIS,
       STORE.SITE_TITLE, STORE.SUB_TEXT, STORE.WIDE_PIN].forEach(k => {
        try { localStorage.removeItem(k); } catch(_) {}
      });
      localStorage.setItem(STORE.VERSION, VERSION);
      console.info('[Admin] Cache busted → v' + VERSION);
    }
  } catch(_) {}
})();

// ── Low-level Firebase helpers ────────────────────────────────

// Tell the user when the server refuses a write, instead of failing silently.
function _fbWriteFailed(label, e) {
  console.warn('[FB]', label, e);
  if (e?.code === 'permission-denied') showToast('لم يُحفظ التغيير: ليس لديك صلاحية');
}

// Stories are saved as news/{id}. A few old ones have another record name; it is
// kept here, so that editing or deleting them reaches the right record.
const _newsDocs = new Map();
const _newsDoc  = id => doc(_db, DB.NEWS, _newsDocs.get(Number(id)) || String(id));

/** A story as the panel needs it: always with a number and the basic fields. */
function _readStory(d) {
  const n = { cat: '', author: '', date: '', status: 'مسودة', ...d.data() };
  if (!Number(n.id)) n.id = Number(d.id) || Date.parse(n.date) || Date.now();
  while (_newsDocs.has(Number(n.id)) && _newsDocs.get(Number(n.id)) !== d.id) n.id = Number(n.id) + 1;
  n.id = Number(n.id);
  _newsDocs.set(n.id, d.id);
  return n;
}

// Save one news article doc: news/{id}
async function _fbSetNews(item) {
  try {
    const d = JSON.parse(JSON.stringify(item)); // strip undefined values
    if (!d.id) return;
    await setDoc(_newsDoc(d.id), d);
    siteChanged();
  } catch(e) { _fbWriteFailed('setNews', e); }
}

// Delete one news article doc: news/{id}
async function _fbDelNews(id) {
  try { await deleteDoc(_newsDoc(id)); siteChanged(); }
  catch(e) { _fbWriteFailed('delNews', e); }
}

// Save a settings document: settings/{key}
async function _fbSetSetting(key, data) {
  try { await setDoc(doc(_db, DB.SETTINGS, key), data); siteChanged(); }
  catch(e) { _fbWriteFailed('setSetting ' + key, e); }
}

// Read a settings document
async function _fbGetSetting(key) {
  try {
    const snap = await getDoc(doc(_db, DB.SETTINGS, key));
    return snap.exists() ? snap.data() : null;
  } catch(e) { console.warn('[FB] getSetting', key, e); return null; }
}

// Early load of the login-screen customization (so placeholder text on the
// login screen reflects the admin's saved content even before they log in).
let _siteSettingsCache = {};
(async () => {
  try {
    const site = await _fbGetSetting(DB.S.SITE);
    if (site && site.login_screen) {
      _siteSettingsCache = _siteSettingsCache || {};
      _siteSettingsCache.login_screen = site.login_screen;
      // Apply after DOM is ready
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => applyLoginScreenFromCache());
      } else {
        applyLoginScreenFromCache();
      }
    }
  } catch(_) { /* silent — login screen just uses defaults */ }
})();

// Save the site settings doc (site_buttons, ticker, etc.)
// Writes only the changed settings, so a second open panel cannot undo them
async function _fbUpdateSite(updates) {
  Object.assign(_siteSettingsCache, updates);
  try { await setDoc(doc(_db, DB.SETTINGS, DB.S.SITE), updates, { mergeFields: Object.keys(updates) }); siteChanged(); }
  catch(e) { _fbWriteFailed('setSetting site', e); }
}


// ═══════════════════════════════════════════════════════════════
// DATA & LOCALSTORAGE
// ═══════════════════════════════════════════════════════════════
const DEF_NEWS = []; // nothing is shown until the real stories load
const DEF_LATEST = [];
const DEF_BREAKING = [];

let newsData     = [];
let latestData   = [];
let breakingData = [];
let catsData = [
  {id:1,name:'الذكاء الاصطناعي', slug:'ai',       icon:'🤖',color:'#4A9EFF',desc:'أخبار الذكاء الاصطناعي',articles:82},
  {id:2,name:'الهواتف والأجهزة', slug:'devices',  icon:'📱',color:'#3DDC84',desc:'أحدث الهواتف والأجهزة',articles:54},
  {id:3,name:'الفضاء',           slug:'space',    icon:'🚀',color:'#A078FF',desc:'اكتشافات الفضاء',articles:38},
  {id:10,name:'العلوم',          slug:'science',  icon:'🔬',color:'#4A9EFF',desc:'الاكتشافات والأبحاث العلمية',articles:0},
  {id:11,name:'الصحة والطب',     slug:'health',   icon:'🩺',color:'#FF5252',desc:'أخبار الصحة والأبحاث الطبية',articles:0},
  {id:12,name:'البيئة والمناخ',  slug:'climate',  icon:'🌿',color:'#3DDC84',desc:'أخبار البيئة والمناخ والطاقة النظيفة',articles:0},
  {id:4,name:'الأمن الرقمي',     slug:'security', icon:'🛡️',color:'#FF5252',desc:'الأمن السيبراني',articles:31},
  {id:5,name:'الشركات والأعمال', slug:'business', icon:'💼',color:'#C9A84C',desc:'أخبار الشركات',articles:47},
  {id:6,name:'ألعاب الفيديو',    slug:'gaming',   icon:'🎮',color:'#FF9A3C',desc:'صناعة الألعاب',articles:29},
  {id:7,name:'السيارات الكهربائية',slug:'ev',     icon:'🔋',color:'#40C8F0',desc:'السيارات الكهربائية',articles:22},
  {id:8,name:'الروبوتات',        slug:'robots',   icon:'🦾',color:'#3DDC84',desc:'الروبوتات والأتمتة',articles:17},
  {id:9,name:'التقنية الحيوية',  slug:'biotech',  icon:'🧬',color:'#A078FF',desc:'التقنية الحيوية',articles:14},
];
let editorsData = []; // panel members, loaded from Firestore

let _delTarget = null;
let _delType   = null;
let _selColor  = '#4A9EFF';
let _curUser   = null;

// Full access comes from the role, never from the username.
function _isFullAccess() { return _curUser?.roleId === 'manager'; }

function saveAll() {
  // 1. localStorage (instant, keeps admin UI fast)
  try { localStorage.setItem(STORE.NEWS,     JSON.stringify(newsData)); }     catch(_) {}
  try { localStorage.setItem(STORE.LATEST,   JSON.stringify(latestData)); }   catch(_) {}
  try { localStorage.setItem(STORE.BREAKING, JSON.stringify(breakingData)); } catch(_) {}
  try { localStorage.setItem(STORE.CATS,     JSON.stringify(catsData)); }     catch(_) {}
  // 2. Firestore (async background — index.html reads from here)
  // Only the parts this member may change; the rules refuse the rest.
  if (_hasPerm('manage_ticker'))   _fbSetSetting(DB.S.LATEST,   { items: latestData });
  if (_hasPerm('manage_breaking')) _fbSetSetting(DB.S.BREAKING, { items: breakingData });
  // Categories are saved by their own page (_saveCats), so another open panel cannot undo them.
  // Note: individual news docs saved via _fbSetNews() in saveNews() etc.
}

function loadAll() {
  // Load from localStorage immediately (fast, for UI)
  try { newsData     = JSON.parse(localStorage.getItem(STORE.NEWS))     || DEF_NEWS;    } catch(e) { newsData     = DEF_NEWS;    }
  try { latestData   = JSON.parse(localStorage.getItem(STORE.LATEST))   || DEF_LATEST;  } catch(e) { latestData   = DEF_LATEST;  }
  try { breakingData = JSON.parse(localStorage.getItem(STORE.BREAKING)) || DEF_BREAKING;} catch(e) { breakingData = DEF_BREAKING;}
  try { const sc = JSON.parse(localStorage.getItem(STORE.CATS)); if(sc&&sc.length) catsData = sc; } catch(e) {}
  // Members cached from the last visit; refreshed from Firestore below
  try { _mergeMembers(JSON.parse(localStorage.getItem(STORE.EDITORS) || '[]')); } catch(_) {}
  // Then refresh from Firestore (authoritative source)
  _loadAllFromFirestore();
}

function _mergeMembers(list) {
  if (!Array.isArray(list)) return;
  list.forEach(m => {
    const idx = editorsData.findIndex(e => (m.uid && e.uid === m.uid) || e.user === m.user);
    if (idx !== -1) editorsData[idx] = { ...editorsData[idx], ...m };
    else editorsData.push(m);
  });
}

async function _refreshMembers() {
  try {
    const members = await listMembers();
    editorsData = [];  // drop members deleted since last load
    _mergeMembers(members);
    localStorage.setItem(STORE.EDITORS, JSON.stringify(members));
  } catch(e) { console.warn('[FB] members:', e); }
}

// Roles are needed to work out what this member can do.
async function _refreshRoles() {
  const rbac = await _fbGetSetting('rbac');
  if (rbac?.roles?.length) localStorage.setItem(STORE.RBAC_ROLES, JSON.stringify(rbac.roles));
}

async function _loadAllFromFirestore() {
  try {
    await Promise.all([_refreshMembers(), loadReadCounts()]);
    // Load news collection
    const newsSnap = await getDocs(collection(_db, DB.NEWS));
    const fbNews = [];
    _newsDocs.clear();
    newsSnap.forEach(d => { if (d.data()?.title) fbNews.push(_readStory(d)); });
    fbNews.sort((a,b) => Number(b.id||0) - Number(a.id||0));
    if (fbNews.length) {
      newsData = fbNews;
      localStorage.setItem('atq_news', JSON.stringify(newsData));
    } else if (newsData.length && newsData !== DEF_NEWS && _isFullAccess()) {
      // Firestore empty but localStorage has real data → push it up
      newsData.forEach(item => _fbSetNews(item));
    }

    // Load settings
    const [fbLatest, fbBreaking, fbCats, fbSite] = await Promise.all([
      _fbGetSetting(DB.S.LATEST),
      _fbGetSetting(DB.S.BREAKING),
      _fbGetSetting(DB.S.CATS),
      _fbGetSetting(DB.S.SITE),
    ]);

    if (fbLatest?.items)   { latestData   = fbLatest.items;   localStorage.setItem('atq_latest',   JSON.stringify(latestData)); }
    else if (latestData.length && _hasPerm('manage_ticker'))  _fbSetSetting(DB.S.LATEST,   { items: latestData });

    if (fbBreaking?.items) { breakingData = fbBreaking.items; localStorage.setItem('atq_breaking', JSON.stringify(breakingData)); }
    else if (breakingData.length && _hasPerm('manage_breaking')) _fbSetSetting(DB.S.BREAKING, { items: breakingData });

    if (fbCats?.items)     { catsData     = fbCats.items;     localStorage.setItem('atq_cats',     JSON.stringify(catsData)); }
    else if (catsData.length && _hasPerm('manage_cats'))    _fbSetSetting(DB.S.CATS,     { items: catsData });

    // Restore site settings cache
    if (fbSite) {
      _siteSettingsCache = fbSite;
      window.siteTheme.apply(fbSite.theme_color);
      renderThemeColors();
      renderSideLists();
      // Re-apply site settings to admin UI
      if (fbSite.site_buttons) localStorage.setItem('atq_site_buttons', JSON.stringify(fbSite.site_buttons));
      if (fbSite.ticker_speed) localStorage.setItem('atq_ticker_speed', String(fbSite.ticker_speed));
      if (fbSite.ticker_visible !== undefined) localStorage.setItem('atq_ticker_visible', fbSite.ticker_visible ? '1' : '0');
      if (fbSite.site_title)    localStorage.setItem('atq_site_title', fbSite.site_title);
      if (fbSite.subscribe_text) localStorage.setItem('atq_subscribe_text', fbSite.subscribe_text);
    } else if (_isFullAccess()) {
      // Push current localStorage site settings to Firestore
      _syncSiteSettingsToFirestore();
    }

    // Refresh admin UI with latest data
    renderNewsTable(newsData);
    renderCats(); renderLatest(); renderBreaking();
    refreshAuthorSelect(); loadAnalytics(); loadPageControls();
    // Update approval queue badge with fresh data
    _updateApprovalBadge();
    // Re-apply sidebar user display now that editorsData is authoritative
    if (_curUser && _curUser.username && !_isFullAccess()) {
      const _fbEd = editorsData.find(e => e.user === _curUser.username);
      if (_fbEd) {
        _curUser.name = _fbEd.name || _curUser.name;
        _curUser.role = _fbEd.role || _curUser.role;
        document.getElementById('sidebar-name').textContent = _curUser.name;
        // Update sidebar role badge with RBAC role name
        const _rbSess = _loadRbacSession();
        const _rbRoles = _loadRoles();
        const _rbRole = _rbRoles.find(r => r.id === (_fbEd.roleId || _rbSess?.roleId));
        const _rb = document.getElementById('sidebar-role');
        if (_rb) _rb.textContent = (_rbRole && _rbRole.name) || _curUser.role;
        // Update RBAC session with fresh data from Firestore
        try {
          const _ss = _loadRbacSession();
          if (_ss && _ss.username === _curUser.username) {
            _ss.name        = _curUser.name;
            _ss.roleId      = _fbEd.roleId || _ss.roleId;
            _ss.customPerms = _fbEd.customPerms || null;
            localStorage.setItem('atq_rbac_user', JSON.stringify(_ss));
          }
        } catch(_) {}
        applyRolePermissions();
      }
    }
  } catch(e) { console.warn('[FB] loadAll error:', e); }
}

function _syncSiteSettingsToFirestore() {
  const s = {};
  const sb = localStorage.getItem('atq_site_buttons'); if (sb) try { s.site_buttons = JSON.parse(sb); } catch(_) {}
  const ts = localStorage.getItem('atq_ticker_speed'); if (ts) s.ticker_speed = Number(ts);
  const tv = localStorage.getItem('atq_ticker_visible'); s.ticker_visible = tv !== '0';
  const st = localStorage.getItem('atq_site_title');    if (st) s.site_title = st;
  const su = localStorage.getItem('atq_subscribe_text'); if (su) s.subscribe_text = su;
  if (Object.keys(s).length) { _siteSettingsCache = {..._siteSettingsCache, ...s}; _fbSetSetting(DB.S.SITE, _siteSettingsCache); }
}

// ─── LOGIN ────────────────────────────────────────────────────
const _LEGACY_ROLE = { manager:'مدير', admin:'مسؤول', supervisor:'مشرف', editor:'محرر', writer:'كاتب', viewer:'مراقب' };

function _showLoginError(msg) {
  const el = document.getElementById('login-error');
  if (msg) el.textContent = msg;
  el.style.display = msg ? 'block' : 'none';
  el.classList.remove('ok');
}

async function forgotPassword() {
  const btn = document.getElementById('login-forgot');
  btn.disabled = true;
  const { ok, message } = await requestReset(document.getElementById('login-user').value.trim());
  _showLoginError(message);
  document.getElementById('login-error').classList.toggle('ok', ok);
  btn.disabled = false;
}
window.forgotPassword = forgotPassword;

let _loginBusy = false;
async function doLogin() {
  if (_loginBusy) return;
  const email = document.getElementById('login-user').value.trim();
  const pass  = document.getElementById('login-pass').value;
  if (!email || !pass) { _showLoginError('⚠️ أدخل البريد الإلكتروني وكلمة المرور'); return; }
  const btn = document.getElementById('login-button-text');
  _loginBusy = true; btn.disabled = true; _showLoginError('');
  try {
    const member = await signInMember(email, pass);
    await _enterDashboard(member);
  } catch(e) {
    // Bad credentials use the wording set in the login-screen editor.
    const custom = _siteSettingsCache?.login_screen?.error;
    _showLoginError(isBadCredentials(e) && custom && custom !== _OLD_LOGIN_TEXT.error ? custom : authMessage(e));
  } finally {
    document.getElementById('login-pass').value = '';
    _loginBusy = false; btn.disabled = false;
  }
}

// Open the dashboard for a member Firebase has already signed in.
async function _enterDashboard(member, previousSession) {
  const session = buildSession(member, previousSession);
  localStorage.setItem('atq_rbac_user', JSON.stringify(session));
  localStorage.setItem('atq_staff', '1'); // visits from this browser are not counted (site-stats.js)
  await _refreshRoles();

  const roleObj    = _loadRoles().find(r => r.id === member.roleId);
  const legacyRole = _LEGACY_ROLE[member.roleId] || 'محرر';
  _curUser = {
    name: session.name, avatar: session.name[0].toUpperCase(),
    role: legacyRole, roleId: member.roleId, username: session.username,
  };
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('dashboard').style.display    = 'block';
  document.getElementById('sidebar-name').textContent   = _curUser.name;
  document.getElementById('sidebar-avatar').textContent = _curUser.avatar;
  const roleBadge = document.getElementById('sidebar-role');
  if (roleBadge) roleBadge.textContent = roleObj?.name || legacyRole;

  initDashboard();
  applyRolePermissions();
  _startActivityTracker();
  _watchAccess(member);
  watchSignOut(() => location.reload());
  // Re-apply after async Firestore data loads
  const _refreshScope = () => {
    applyRolePermissions();
    if (typeof refreshNewsCatDropdown === 'function') refreshNewsCatDropdown();
    renderNewsTable(newsData);
  };
  _refreshScope();
  setTimeout(_refreshScope, 600);
  setTimeout(_refreshScope, 1900);
}
document.getElementById('login-pass').addEventListener('keydown', e => { if(e.key==='Enter') doLogin(); });
document.getElementById('login-user').addEventListener('keydown', e => { if(e.key==='Enter') doLogin(); });

/** Changes made in the members page apply here at once, on any device. */
function _watchAccess(member) {
  let shown = JSON.stringify([_loadRoles(), member]);
  const refresh = () => {
    const role = _loadRoles().find(r => r.id === _curUser.roleId), badge = document.getElementById('sidebar-role');
    if (badge && role) badge.textContent = role.name;
    applyRolePermissions();
    refreshNewsCatDropdown();
    renderNewsTable(newsData);
    watchComments(); watchSubmissions();
    if (document.getElementById('page-account').classList.contains('active')) showAccount();
  };
  const changed = () => {
    const now = JSON.stringify([_loadRoles(), member]);
    if (now === shown) return;
    shown = now;
    refresh();
  };
  watchMembership(() => {
    showToast('تم إيقاف وصولك إلى لوحة التحكم');
    setTimeout(doLogout, 1500);
  }, now => {
    member = now;
    const session = buildSession(now, _loadRbacSession());
    localStorage.setItem('atq_rbac_user', JSON.stringify(session));
    Object.assign(_curUser, { name: session.name, avatar: session.name[0].toUpperCase(), role: _LEGACY_ROLE[now.roleId] || 'محرر', roleId: now.roleId });
    document.getElementById('sidebar-name').textContent   = _curUser.name;
    document.getElementById('sidebar-avatar').textContent = _curUser.avatar;
    changed();
  });
  onSnapshot(doc(_db, DB.SETTINGS, 'rbac'), snap => {
    const roles = snap.data()?.roles;
    if (!roles?.length) return;
    localStorage.setItem('atq_rbac_roles', JSON.stringify(roles));
    changed();
  }, e => console.warn('[Roles]', e));
}

async function doLogout() {
  try { localStorage.removeItem('atq_rbac_user'); } catch(_) {}
  try { await signOutMember(); } catch(_) {}
  // Reload so no data or listeners from this session stay on the page
  location.reload();
}

// ─── ROLE-BASED PERMISSIONS ───────────────────────────────────────
// Single source of truth: RBAC session from atq_rbac_user (set by rbac.html + doLogin).
// Legacy Arabic roles are mapped to RBAC roleIds on login for backward compat.

// Built-in role defaults — imported from rbac-engine.js (single source of truth)
const _RBAC_FALLBACK_ROLES = _ENGINE_DEFAULT_ROLES;

// RBAC permission → admin page IDs — imported from rbac-engine.js
const RBAC_PAGE_MAP = _ENGINE_PERM_PAGE_MAP;

// News sub-tab permissions — imported from rbac-engine.js
const NEWS_SUBTAB_PERMS = _ENGINE_NEWS_SUBTAB_PERMS;

// ── Workflow status definitions ─────────────────────────────────
// Each status maps to: who can set it, badge color, and display label
const NEWS_WORKFLOW = {
  'مسودة':         { label:'مسودة',          color:'var(--text-dim)',  bg:'rgba(255,255,255,0.06)', icon:'📝', setBy:['*'] },
  'مقدم':          { label:'مقدم للمراجعة',   color:'var(--orange)',         bg:'color-mix(in srgb,var(--orange) 12%,transparent)',  icon:'📨', setBy:['writer','supervisor','editor','admin','manager'] },
  'قيد المراجعة':  { label:'قيد المراجعة',   color:'var(--accent)',   bg:'color-mix(in srgb,var(--accent) 12%,transparent)', icon:'🔍', setBy:['supervisor','editor','admin','manager'] },
  'يحتاج تعديل':  { label:'يحتاج تعديل',    color:'var(--red)',      bg:'color-mix(in srgb,var(--red) 12%,transparent)',  icon:'↩️', setBy:['supervisor','editor','admin','manager'] },
  'معتمد':         { label:'معتمد',          color:'var(--purple)',   bg:'color-mix(in srgb,var(--purple) 12%,transparent)',icon:'✅', setBy:['editor','admin','manager'] },
  'مجدول':         { label:'مجدول',          color:'var(--accent)',        bg:'color-mix(in srgb,var(--accent) 12%,transparent)', icon:'🗓', setBy:['editor','admin','manager'] },
  'منشور':         { label:'منشور',          color:'var(--green)',    bg:'color-mix(in srgb,var(--green) 12%,transparent)', icon:'🌐', setBy:['editor','admin','manager'] },
  'مرفوض':         { label:'مرفوض',          color:'var(--red)',      bg:'color-mix(in srgb,var(--red) 12%,transparent)',  icon:'❌', setBy:['supervisor','editor','admin','manager'] },
  'مؤرشف':         { label:'مؤرشف',          color:'var(--text-dim)', bg:'rgba(255,255,255,0.06)',icon:'🗃', setBy:['admin','manager'] },
};

// Statuses that constitute "pending review" — shown in approval queue
const PENDING_STATUSES = ['مقدم','قيد المراجعة'];

// Get allowed workflow statuses for current user
function _getAllowedStatuses() {
  const session = _loadRbacSession();
  if (!session) return [];
  const roles = _loadRoles();
  const perms = _getEffectivePerms(session, roles);
  if (perms.includes('*')) return Object.keys(NEWS_WORKFLOW);
  const roleId = session.roleId;
  return Object.entries(NEWS_WORKFLOW)
    .filter(([, def]) => def.setBy.includes('*') || def.setBy.includes(roleId))
    .map(([status]) => status);
}

// Statuses that lock an article from writer edits entirely
const WRITER_LOCKED_STATUSES = ['قيد المراجعة', 'معتمد', 'مجدول', 'منشور'];

// Check if current user can edit a specific article (ownership + permission + status lock)
function _canEditArticle(article) {
  if (!article) return false;
  if (!_hasPerm('edit_articles')) return false;
  // Roles with edit_any_article (editor, admin, manager) bypass all locks
  if (_hasPerm('edit_any_article')) return true;
  // Writers and supervisors without edit_any_article:
  // 1. Must own the article
  const session = _loadRbacSession();
  if (!session) return true;
  const myName = _curUser ? _curUser.name : session.name;
  const isOwn = article.author === myName || article.createdBy === session.username;
  if (!isOwn) return false;
  // 2. Article must not be in a locked status
  if (WRITER_LOCKED_STATUSES.includes(article.status)) return false;
  return true;
}

// Check if current user can change the status of an article
function _canSetStatus(article, targetStatus) {
  if (!article) return false;
  const allowed = _getAllowedStatuses();
  if (!allowed.includes(targetStatus)) return false;
  // Writers cannot approve/publish their own articles
  if (['معتمد','منشور'].includes(targetStatus)) {
    const session = _loadRbacSession();
    if (session) {
      const myName = _curUser ? _curUser.name : session.name;
      const isOwn = article.author === myName || article.createdBy === session.username;
      if (isOwn && !_hasPerm('approve_articles')) return false;
    }
  }
  return true;
}

// Record an audit event on an article
function _auditStamp(article, action, extra) {
  const session = _loadRbacSession();
  const who     = _curUser ? _curUser.name : (session ? session.name : 'النظام');
  const role    = (() => {
    const roles = _loadRoles();
    const sess  = _loadRbacSession();
    const rId   = sess ? sess.roleId : 'manager';
    const r     = roles.find(x => x.id === rId);
    return r ? r.name : (rId || '—');
  })();
  const ts  = new Date().toISOString();
  if (!article.audit) article.audit = [];

  // Fix 3: richer audit event with role + optional extra detail
  const event = { action, who, role, ts };
  if (extra) event.detail = String(extra).substring(0, 200);

  article.audit.unshift(event);

  // Fix 4: prune events older than 90 days + hard cap at 50
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  article.audit = article.audit
    .filter(ev => !ev.ts || new Date(ev.ts).getTime() > cutoff)
    .slice(0, 50);

  // Per-action shorthand fields (keep for backward compat)
  if (action === 'create')    { article.createdBy  = who; article.createdAt  = ts; }
  if (action === 'edit')      { article.editedBy   = who; article.editedAt   = ts; }
  if (action === 'approve')   { article.approvedBy = who; article.approvedAt = ts; }
  if (action === 'publish')   { article.publishedBy= who; article.publishedAt= ts; }
  if (action === 'reject')    { article.rejectedBy = who; article.rejectedAt = ts; }
  if (action === 'submit')    { article.submittedBy= who; article.submittedAt= ts; }
}

// Load roles from localStorage cache (synced by rbac.html)
function _loadRoles() {
  try {
    const c = JSON.parse(localStorage.getItem('atq_rbac_roles') || '[]');
    if (Array.isArray(c) && c.length) return c;
  } catch(_) {}
  return _RBAC_FALLBACK_ROLES;
}

// Load current RBAC session
function _loadRbacSession() {
  try {
    const s = localStorage.getItem('atq_rbac_user');
    return s ? JSON.parse(s) : null;
  } catch(_) { return null; }
}

// Get effective permissions for a session
// Delegates to rbac-engine.js for consistent addPerms/denyPerms/customPerms logic.
function _getEffectivePerms(session, roles) {
  return _engineGetEffectivePerms(session, roles);
}

// Check if current session has a given permission
function _hasPerm(perm) {
  const session = _loadRbacSession();
  if (!session) return false; // signed out = no access
  const roles = _loadRoles();
  const perms = _getEffectivePerms(session, roles);
  return perms.includes('*') || perms.includes(perm);
}

// Compute allowed page IDs (null = all access)
function _getRbacAllowedPages() {
  const session = _loadRbacSession();
  if (!session || !session.roleId) return [];
  if (session.roleId === 'manager') return null;
  const roles = _loadRoles();
  const perms = _getEffectivePerms(session, roles);
  if (!perms || !perms.length) return [];
  if (perms.includes('*')) return null;
  const pages = new Set();
  perms.forEach(p => { (RBAC_PAGE_MAP[p] || []).forEach(pg => pages.add(pg)); });
  return [...pages];
}

// Check if a news sub-tab is accessible
function _canAccessNewsSubTab(tabId) {
  const required = NEWS_SUBTAB_PERMS[tabId];
  if (!required) return true;
  return required.some(p => _hasPerm(p));
}

// ─── MASTER PERMISSION APPLY ──────────────────────────────────────
// Called on login, after Firestore loads, and after RBAC role changes.
function applyRolePermissions() {
  // Determine allowed page list
  const session  = _loadRbacSession();
  const isAdmin  = _isFullAccess();
  const allowed  = isAdmin ? null : _getRbacAllowedPages();

  // ── 1. Sidebar nav items ───────────────────────────────────
  // Reset all first
  document.querySelectorAll('.sidebar-nav .nav-item, .sidebar-nav .nav-section-title, .sidebar-nav .divider')
    .forEach(el => el.classList.remove('rbac-hidden'));

  if (allowed !== null) {
    document.querySelectorAll('.sidebar-nav .nav-item[data-page]').forEach(a => {
      const pageId = a.getAttribute('data-page');
      if (pageId && !allowed.includes(pageId)) a.classList.add('rbac-hidden');
    });
    // Hide section titles whose children are all hidden
    document.querySelectorAll('.sidebar-nav .nav-section-title').forEach(title => {
      let next = title.nextElementSibling;
      let anyVisible = false;
      while (next && !next.classList.contains('nav-section-title') && !next.classList.contains('divider')) {
        if (next.classList.contains('nav-item') && !next.classList.contains('rbac-hidden')) {
          anyVisible = true; break;
        }
        next = next.nextElementSibling;
      }
      if (!anyVisible) title.classList.add('rbac-hidden');
    });
  }

  // «نظرة عامة» repeats the statistics page, so it is only for members who cannot open that
  document.querySelector('.nav-item[data-page="overview"]').classList.toggle('rbac-hidden', !allowed || allowed.includes('analytics'));

  // ── 2. data-perm buttons/elements ─────────────────────────
  document.querySelectorAll('[data-perm]').forEach(el => {
    const perm = el.getAttribute('data-perm');
    if (!perm) return;
    if (!_hasPerm(perm)) {
      el.classList.add('rbac-hidden');
    } else {
      el.classList.remove('rbac-hidden');
    }
  });

  // Shortcuts to pages the member cannot open
  document.querySelectorAll('[data-goto]').forEach(el => el.classList.toggle('rbac-hidden', allowed !== null && !allowed.includes(el.dataset.goto)));

  // ── 3. News sub-tabs ───────────────────────────────────────
  ['fetch-news'].forEach(tab => {
    const btn = document.getElementById('ntab-' + tab);
    if (!btn) return;
    if (!_canAccessNewsSubTab(tab)) btn.classList.add('rbac-hidden');
    else btn.classList.remove('rbac-hidden');
  });

  // ── 4. Redirect if on forbidden page ──────────────────────
  if (allowed !== null && _curUser) {
    const activePage = document.querySelector('.page.active');
    if (activePage) {
      const activeId = activePage.id.replace(/^page-/, '');
      if (!allowed.includes(activeId)) {
        const overviewItem = document.querySelector('.sidebar-nav .nav-item[data-page="overview"], .sidebar-nav .nav-item[onclick*="overview"]');
        if (typeof showPage === 'function') showPage('overview', overviewItem);
      }
    }
  }

  // ── 5. Writers: if no publish permission, hide status options ─
  if (!_hasPerm('publish_articles')) {
    const statusSel = document.getElementById('n-status');
    if (statusSel) {
      Array.from(statusSel.options).forEach(opt => {
        const restricted = ['منشور','معتمد','مجدول','مؤرشف'];
        opt.disabled = restricted.includes(opt.value);
      });
    }
    // Show writer note in modal
    const writerNote = document.getElementById('n-status-writer-note');
    if (writerNote) writerNote.style.display = 'block';
    // Show writer banner in news list
    const writerInfo = document.getElementById('news-writer-info');
    if (writerInfo) writerInfo.style.display = 'block';
  } else {
    const statusSel = document.getElementById('n-status');
    if (statusSel) {
      Array.from(statusSel.options).forEach(opt => { opt.disabled = false; });
    }
    const writerNote = document.getElementById('n-status-writer-note');
    if (writerNote) writerNote.style.display = 'none';
    const writerInfo = document.getElementById('news-writer-info');
    if (writerInfo) writerInfo.style.display = 'none';
  }

  // ── 6. News filter status dropdown — show all workflow statuses ─
  const filterStatSel = document.getElementById('news-filter-status');
  if (filterStatSel && filterStatSel.options.length <= 4) {
    // Rebuild with full workflow statuses
    filterStatSel.innerHTML = '<option value="كل الحالات">كل الحالات</option>' +
      Object.entries(NEWS_WORKFLOW).map(([s, def]) =>
        `<option value="${escHtml(s)}">${escHtml(def.icon)} ${escHtml(def.label)}</option>`
      ).join('');
  }

  // ── 7. News role banner ────────────────────────────────────
  _updateNewsRoleBanner();

  // ── 8. Update approval queue badge ─────────────────────────
  _updateApprovalBadge();
}

// ── News Role Banner — shows current user's news permissions ──
function _updateNewsRoleBanner() {
  const banner  = document.getElementById('news-role-banner');
  if (!banner) return;
  // Only show for non-admin RBAC users (admin sees everything, no need for banner)
  const isAdmin = _isFullAccess();
  if (isAdmin) { banner.style.display = 'none'; return; }

  const session = _loadRbacSession();
  if (!session || !session.roleId) { banner.style.display = 'none'; return; }

  const roles   = _loadRoles();
  const role    = roles.find(r => r.id === session.roleId);
  if (!role) { banner.style.display = 'none'; return; }

  // Build permission summary
  const canAdd     = _hasPerm('add_articles');
  const canEdit    = _hasPerm('edit_articles');
  const canEditAny = _hasPerm('edit_any_article');
  const canDel     = _hasPerm('delete_articles');
  const canPublish = _hasPerm('publish_articles');
  const canApprove = _hasPerm('approve_articles');
  const canReview  = _hasPerm('review_articles');
  const canImport  = _hasPerm('import_articles');

  const caps = [];
  if (canAdd)     caps.push('إضافة');
  if (canEdit)    caps.push(canEditAny ? 'تعديل (الكل)' : 'تعديل (مقالاتي)');
  if (canDel)     caps.push('حذف');
  if (canReview)  caps.push('مراجعة');
  if (canApprove) caps.push('اعتماد');
  if (canPublish) caps.push('نشر');
  if (canImport)  caps.push('استيراد');

  const iconEl  = document.getElementById('news-role-icon');
  const labelEl = document.getElementById('news-role-label');
  const descEl  = document.getElementById('news-role-desc');
  const badgeEl = document.getElementById('news-role-badge-el');

  if (iconEl)  iconEl.textContent  = role.icon || '👤';
  if (labelEl) labelEl.textContent = (role.name || session.roleId) + ' — صلاحيات قسم الأخبار';
  if (descEl)  descEl.textContent  = caps.length
    ? 'صلاحياتك: ' + caps.join(' · ')
    : 'وصول للعرض فقط — لا توجد صلاحيات تعديل';
  if (badgeEl) {
    badgeEl.textContent = role.name || session.roleId;
    badgeEl.style.color       = 'var(--text)';
    badgeEl.style.borderColor = role.color || 'var(--brand)';
    badgeEl.style.background  = `color-mix(in srgb,${role.color || '#0E5B60'} 10%,transparent)`;
  }

  banner.style.display = 'flex';
}

// Returns the array of category names the current user is allowed to access,
// or null if the user has unrestricted access (مدير, or no allowedCats set, or no logged-in user).
function _currentAllowedCats() {
  if (!_curUser || !_curUser.username) return null;
  if (_isFullAccess()) return null;
  const session = _loadRbacSession();
  if (!session) return null;
  const roles = _loadRoles();
  const perms = _getEffectivePerms(session, roles);
  if (perms.includes('*')) return null; // full access
  if (typeof editorsData === 'undefined' || !editorsData) return null;
  const ed = editorsData.find(e => e.user === _curUser.username);
  if (!ed) return null;
  if (!Array.isArray(ed.allowedCats) || !ed.allowedCats.length) return null;
  return ed.allowedCats;
}

// ─── INIT ─────────────────────────────────────────────────────
function initDashboard() {
  loadAll();
  refreshNewsCatDropdown();
  renderCats();
  renderLatest();
  renderBreaking();
  renderNewsTable(newsData);
  buildChart();
  refreshAuthorSelect();
  loadPageControls();
  loadAdBanners();
  renderNavMenuEditor();
  _startInboxListener();
  watchComments(); watchSubmissions();
  // Update approval queue badge on load
  setTimeout(_updateApprovalBadge, 500);
  // Fix 5: populate overview with real data after Firebase loads
  setTimeout(loadAnalytics, 800);
  setTimeout(buildChart, 850);
  // Fix 2: init custom sections so Add News form checkboxes are always ready
  setTimeout(initAdminSections, 500);
  // Show analytics as first page after login
  const pages = _isFullAccess() ? null : _getRbacAllowedPages();
  window.openPage(!pages || pages.includes('analytics') ? 'analytics' : 'overview');
  // Change 7: default to light theme unless user has explicitly chosen dark
  if (localStorage.getItem('atq_admin_theme') !== 'dark') {
    document.body.classList.add('light');
    const btn = document.getElementById('admin-theme-btn');
    if (btn) btn.textContent = 'داكن';
    // Write default so explicit toggle works correctly from this point
    if (!localStorage.getItem('atq_admin_theme')) localStorage.setItem('atq_admin_theme', 'light');
  }
}

// ─── NAV ──────────────────────────────────────────────────────
const PAGE_TITLES = {
  overview:            ['نظرة عامة',              'مرحباً بك في لوحة تحكم العلوم والتقنية'],
  news:                ['إدارة الأخبار',           'إضافة وتعديل وحذف الأخبار'],
  'approval-queue':    ['قائمة الاعتماد',         'المقالات المقدمة للمراجعة والنشر'],
  categories:          ['الأقسام والتصنيفات',      'أسماء الأقسام وترتيبها وظهورها في الموقع'],
  latest:              ['شريط أبرز العناوين',        'النصوص التي تظهر في الشريط المتحرك'],
  breaking:            ['شريط الأخبار العاجلة',    'الشريط الأحمر — تفعيل وإيقاف'],
  pagecontrols:        ['تحكم في الصفحة',          'تفعيل وإيقاف عناصر الصفحة الرئيسية'],
  'general-settings':  ['التفاعل مع الأخبار',      'أزرار صفحة الخبر والأخبار ذات الصلة'],
  identity:            ['الهوية والتخطيط',         'الشعار، اسم الموقع، الألوان، وأبعاد الخبر الرئيسي'],
  settings:            ['إعدادات النظام',           'وضع الصيانة وشاشة تسجيل الدخول'],
  account:             ['حسابي',                    'بياناتك وكلمة المرور'],
  comments:            ['التعليقات',                'مراجعة تعليقات القراء قبل نشرها'],
  'footer-control':    ['إدارة الفوتر',            'تحكم كامل في عناصر الفوتر'],
  'ads-manager':       ['إدارة الإعلانات',         'تفعيل وتخصيص جميع البانرات الإعلانية'],
  'nav-links-manager': ['روابط القائمة الرئيسية',  'إدارة روابط شريط التنقل العلوي'],
  analytics:           ['إحصائيات المحتوى',        'تحليل أداء الأخبار والمحررين والمشتركين'],
  'custom-sections':   ['أقسام وقوائم الأخبار',      'القوائم الجانبية والأقسام المخصصة وطريقة عرضها على الموقع'],
  subscribers:         ['المشتركون',               'قائمة بريد المشتركين في النشرة الإخبارية'],
  inbox:               ['صندوق الرسائل',           'رسائل الزوار من نموذج تواصل معنا'],
};

function showPage(id, el) {
  // RBAC access check — block navigation to forbidden pages
  const isAdmin = _isFullAccess();
  if (!isAdmin) {
    const allowed = _getRbacAllowedPages();
    // Every member has these two: the general view and their own account
    if (allowed !== null && !allowed.includes(id) && !['overview', 'account'].includes(id)) {
      if (typeof showToast === 'function') showToast('ليس لديك صلاحية الوصول إلى هذه الصفحة');
      return;
    }
  }
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  const pg = document.getElementById('page-' + id);
  if (pg) pg.classList.add('active');
  if (el) el.classList.add('active');
  const t = PAGE_TITLES[id] || [id, ''];
  document.getElementById('topbar-title').textContent = t[0];
  document.getElementById('topbar-sub').textContent   = t[1];
  // If navigating to news page, show the main sub-tab by default
  if (id === 'news') showNewsSubTab('main');
  if (id === 'approval-queue') renderApprovalQueue();
  if (id === 'subscribers') loadSubscribers();
  if (id === 'analytics' || id === 'overview') { loadAnalytics(); buildChart(); } // Fix 5: both trigger analytics
  if (id === 'footer-control') { renderFooterColEditor('company'); renderFooterColEditor('more'); renderSocialMedia(); loadPageControls(); }
  if (id === 'ads-manager') { renderAdsManager(); renderCustomBanners(); }
  if (id === 'nav-links-manager') renderNavMenuEditor();
  if (id === 'custom-sections') { renderSideLists(); initAdminSections(); }
  if (id === 'general-settings') loadInteractionToggles();
  if (id === 'comments') { loadCommentsControl(); renderComments(); }
  if (id === 'settings') { loadMaintenance(); loadLoginScreenControls(); }
  if (id === 'account') showAccount()
  if (id === 'identity') { renderThemeColors(); loadIdentitySettings(); loadLayoutSettings(); }
  if (id !== 'analytics') stopVisitStats();
  if (id === 'inbox') { loadInboxMessages(); loadInboxForwarding(); }
}

/** Open a page from a button inside another page. */
window.openPage = id => showPage(id, document.querySelector(`.nav-item[data-page="${id}"]`));

function showAccount() {
  const me = _loadRbacSession() || {}, email = editorsData.find(e => e.uid === me.uid)?.email || '';
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${escHtml(v)}</dd>` : '';
  document.getElementById('account-facts').innerHTML = row('الاسم', me.name) + row('البريد', email) + row('الدور', _loadRoles().find(r => r.id === me.roleId)?.name);
}

function showNewsSubTab(tab) {
  // RBAC check for restricted sub-tabs
  if (tab === 'fetch-news' && !_hasPerm('import_articles')) {
    showToast('ليس لديك صلاحية الوصول إلى هذه الأداة');
    return;
  }

  // Ensure page-news is active
  const newsPage = document.getElementById('page-news');
  if (newsPage && !newsPage.classList.contains('active')) {
    showPage('news', document.querySelector('.nav-item[data-page="news"]'));
  }
  // Hide all sub-sections
  ['main','fetch-news'].forEach(t => {
    const el = document.getElementById('news-sub-' + t);
    if (el) el.style.display = 'none';
    const btn = document.getElementById('ntab-' + t);
    if (btn) { btn.className = 'btn-secondary'; btn.style.fontSize='13px'; btn.style.padding='7px 16px'; }
  });
  // Show requested
  const sub = document.getElementById('news-sub-' + tab);
  if (sub) sub.style.display = 'block';
  const btn = document.getElementById('ntab-' + tab);
  if (btn) { btn.className = 'btn-primary'; btn.style.fontSize='13px'; btn.style.padding='7px 16px'; }
  // Load content if needed
  if (tab === 'fetch-news') { _updateApiStatus(); renderImport(); }
}

// ─── NEWS TABLE ───────────────────────────────────────────────
function renderNewsTable(data) {
  const tbody = document.getElementById('news-tbody');
  const emptyState = document.getElementById('news-empty-state');

  // ── Fix 4: مسودة only visible to its own author ─────────────
  // ── Fix 1: queue statuses (مقدم / قيد المراجعة / يحتاج تعديل)
  //           only visible in إدارة الأخبار if published, scheduled, or draft-own
  const session      = _loadRbacSession();
  const canSeeAll    = !session || _hasPerm('edit_any_article') || _hasPerm('view_analytics');
  // Statuses that belong ONLY in قائمة الاعتماد, not إدارة الأخبار
  const QUEUE_ONLY   = new Set(['مقدم','قيد المراجعة','يحتاج تعديل','مرفوض','مؤرشف']);

  const myName = _curUser ? _curUser.name : (session ? session.name : '');
  const myUser = _curUser ? _curUser.username : (session ? session.username : '');

  // Statuses the writer ALWAYS sees for their OWN articles (for feedback awareness)
  const WRITER_FEEDBACK_VISIBLE = new Set(['مرفوض','يحتاج تعديل']);

  data = data.filter(n => {
    if (n.fromReader && canSeeAll && n.status !== 'مؤرشف') return true; // a reviewed reader's article is always found here
    const isOwn = (n.author === myName || n.createdBy === myUser);
    // Fix 1: مرفوض / يحتاج تعديل → writer sees ONLY their own (for feedback)
    if (WRITER_FEEDBACK_VISIBLE.has(n.status)) {
      if (canSeeAll) return true;   // managers see all
      return isOwn;                  // writers only see their own rejected/revision
    }
    // All other queue statuses → never in إدارة الأخبار
    if (QUEUE_ONLY.has(n.status)) return false;
    // Fix 2: مسودة → only own author (canSeeAll bypasses for managers)
    if (n.status === 'مسودة') {
      return canSeeAll || isOwn;
    }
    // منشور / مجدول / مجدول - تم النشر → all with access
    return true;
  });

  // Additional ownership filter for non-managers (keeps only own articles)
  if (!canSeeAll && _curUser) {
    data = data.filter(n =>
      n.author === myName ||
      n.createdBy === myUser
    );
  }

  // ── Category restriction ────────────────────────────────────
  const allowedCats = _currentAllowedCats();
  if (allowedCats) {
    data = data.filter(n => allowedCats.indexOf(n.cat) !== -1);
  }

  const countEl = document.getElementById('news-count');
  if (countEl) countEl.textContent = `(${data.length} أخبار)`;
  if (!data.length) {
    if (tbody) tbody.innerHTML = '';
    updateNewsSelection();
    if (emptyState) {
      emptyState.style.display = 'block';
      const hint = document.getElementById('news-empty-hint');
      if (hint) hint.textContent = _hasPerm('add_articles')
        ? 'ابدأ بإضافة أول خبر'
        : 'لا توجد أخبار في الوقت الحالي';
    }
    return;
  }
  if (emptyState) emptyState.style.display = 'none';
  const latestTitles   = new Set(latestData.map(l=>l.text));
  const breakingTitles = new Set(breakingData.map(b=>b.text));

  // Group news by week
  function getWeekLabel(n) {
    const day = storyDate(n);
    if (!day) return 'بدون تاريخ';
    const d = new Date(day[0], day[1] - 1, day[2]);
    const now = new Date();
    const diffDays = Math.floor((now - d) / 86400000);
    if (diffDays < 7)  return 'هذا الأسبوع';
    if (diffDays < 14) return 'الأسبوع الماضي';
    if (diffDays < 21) return 'منذ أسبوعين';
    if (diffDays < 30) return 'منذ 3 أسابيع';
    const mo = d.toLocaleDateString('ar-EG', {month:'long', year:'numeric'});
    return mo + '';
  }
  const grouped = {};
  data.forEach(n => {
    const wk = getWeekLabel(n);
    if (!grouped[wk]) grouped[wk] = [];
    grouped[wk].push(n);
  });

  const _canEdit     = _hasPerm('edit_articles');
  const _canDel      = _hasPerm('delete_articles');
  const _canTicker   = _hasPerm('manage_ticker');
  const _canBreak    = _hasPerm('manage_breaking');
  // Writers (add/edit only) cannot toggle comments — requires publish or approve permission
  const _canComments = _hasPerm('publish_articles') || _hasPerm('approve_articles');

  let html = '';
  Object.entries(grouped).forEach(([week, items]) => {
    html += `<tr><td colspan="8" style="background:color-mix(in srgb,var(--brand) 6%,transparent);padding:8px 20px;font-size:12px;font-weight:700;color:var(--brand);border-bottom:1px solid var(--border-dim)">${escHtml(week)} — ${escHtml(items.length)} أخبار</td></tr>`;

    html += items.map(n => {
      const badge = n.priority==='عاجل'
        ? '<span style="color:var(--red);font-size:12px;margin-left:4px">● عاجل</span>'
        : '';
      const place = [n.pin === 'hero' && 'مثبّت في البانر', n.pin === 'latest' && 'مثبّت في آخر الأخبار', ...markedListNames(n)]
        .filter(Boolean).map(t => `<span style="color:var(--brand);font-size:12px;margin-left:6px">${t}</span>`).join('');

      // ── Full workflow status badge ─────────────────────────
      const wf = NEWS_WORKFLOW[n.status] || NEWS_WORKFLOW['مسودة'];
      // Fix 8: clickable badge when منشور — opens article on public site
      // Also show 'مجدول - تم النشر' badge for auto-published scheduled articles
      const isPublished = n.status === 'منشور';
      const schedLabel  = (n.scheduledPublished && n.status === 'منشور') ? 'مجدول - تم النشر' : null;
      const displayLabel = schedLabel || (wf.icon + ' ' + wf.label);
      const statusBadge = isPublished
        ? `<a href="/article/${escHtml(n.id)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:700;padding:3px 9px;border-radius:var(--radius);background:${escHtml(wf.bg)};color:${escHtml(wf.color)};white-space:nowrap;text-decoration:none" title="انقر لمعاينة الخبر على الموقع">${escHtml(displayLabel)} ↗</a>`
        : `<span style="font-size:12px;font-weight:700;padding:3px 9px;border-radius:var(--radius);background:${escHtml(wf.bg)};color:${escHtml(wf.color)};white-space:nowrap">${escHtml(wf.icon)} ${escHtml(wf.label)}</span>`;

      // ── Review note tooltip if present ─────────────────────
      const reviewTooltip = n.reviewNote
        ? `<div title="${escHtml(n.reviewNote)}" style="font-size:12px;color:var(--orange);margin-top:2px;cursor:help;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:140px">💬 ${escHtml(n.reviewNote)}</div>`
        : '';

      // ── Audit info ─────────────────────────────────────────
      const people = [n.approvedBy && `اعتمد: ${n.approvedBy}`, n.publishedBy && n.publishedBy !== n.approvedBy && `نشر: ${n.publishedBy}`].filter(Boolean);
      if (!people.length && n.createdBy) people.push(`أنشأ: ${n.createdBy}`);
      if (n.status === 'مجدول' && n.scheduledAt) people.push(`الموعد: ${whenText(n.scheduledAt)}`);
      const auditInfo = people.length ? `<div style="font-size:12px;color:var(--text-dim)">${escHtml(people.join('، '))}</div>` : '';

      const inLatest   = latestTitles.has(n.title);
      const inBreaking = breakingTitles.has(n.title);

      // Ownership-aware edit button — respects status lock
      const canEditThis = _canEdit && _canEditArticle(n);
      // For own articles that are locked: show lock icon instead of edit button
      const isOwnButLocked = !_hasPerm('edit_any_article') && !canEditThis && (() => {
        const session = _loadRbacSession();
        const myName = _curUser ? _curUser.name : session?.name;
        return (n.author === myName || n.createdBy === session?.username) && WRITER_LOCKED_STATUSES.includes(n.status);
      })();

      const breakBtn = !_canBreak ? '' : inBreaking
        ? `<button class="btn-view" onclick="removeFromBreakingByTitle(${toNum(n.id)})" style="background:color-mix(in srgb,var(--red) 15%,transparent);color:var(--red);border-color:color-mix(in srgb,var(--red) 40%,transparent);font-size:12px" title="موجود في العاجل">⚡ ✓</button>`
        : `<button class="btn-view" onclick="addNewsToBreaking(${toNum(n.id)})" style="background:color-mix(in srgb,var(--red) 7%,transparent);color:var(--red);border-color:color-mix(in srgb,var(--red) 20%,transparent);font-size:12px">⚡</button>`;

      const latestBtn = !_canTicker ? '' : inLatest
        ? `<button class="btn-view" onclick="removeFromLatestByTitle(${toNum(n.id)})" style="background:color-mix(in srgb,var(--brand) 15%,transparent);color:var(--brand);border-color:color-mix(in srgb,var(--brand) 40%,transparent);font-size:12px" title="موجود في شريط أبرز العناوين. اضغط لإزالته">📰 ✓</button>`
        : `<button class="btn-view" onclick="addNewsToLatest(${toNum(n.id)})" style="background:color-mix(in srgb,var(--brand) 7%,transparent);color:var(--brand);border-color:color-mix(in srgb,var(--brand) 20%,transparent);font-size:12px" title="إضافة إلى شريط أبرز العناوين">📰</button>`;

      // Change 1: writer role cannot toggle comments (no publish/approve permission)
      const commentBtn = !_canComments ? '' : n.commentsEnabled === false
        ? `<button class="btn-view" onclick="toggleNewsComments(${toNum(n.id)})" style="font-size:12px;background:color-mix(in srgb,var(--red) 8%,transparent);color:var(--red);border-color:color-mix(in srgb,var(--red) 20%,transparent)" title="تعليقات مغلقة">💬✗</button>`
        : `<button class="btn-view" onclick="toggleNewsComments(${toNum(n.id)})" style="font-size:12px;background:color-mix(in srgb,var(--green) 8%,transparent);color:var(--green);border-color:color-mix(in srgb,var(--green) 20%,transparent)" title="تعليقات مفعّلة">💬✓</button>`;

      const editBtn = canEditThis
        ? `<button class="btn-edit" onclick="editNews(${toNum(n.id)})" style="font-size:12px">✏️</button>`
        : isOwnButLocked
        ? `<span title="${escHtml(NEWS_WORKFLOW[n.status]?.label || n.status)} — المقال مقفل" style="font-size:13px;cursor:default;opacity:0.5;padding:5px">🔒</span>`
        : '';
      const delBtn  = _canDel    ? `<button class="btn-del"  onclick="askDelete('news',${toNum(n.id)},'الخبر')" style="font-size:12px">🗑</button>` : '';

      // Quick-approve button for reviewers (supervisor/editor+)
      const canApprove = _hasPerm('approve_articles');
      const quickApproveBtn = canApprove && ['مقدم','قيد المراجعة'].includes(n.status)
        ? `<button class="btn-approve" onclick="quickSetStatus(${toNum(n.id)},'معتمد')" style="font-size:12px;padding:5px 8px" title="اعتماد سريع">✅</button>`
        : '';
      const quickPublishBtn = _hasPerm('publish_articles') && n.status === 'معتمد'
        ? `<button class="btn-approve" onclick="quickSetStatus(${toNum(n.id)},'منشور')" style="font-size:12px;padding:5px 8px;background:color-mix(in srgb,var(--green) 15%,transparent);color:var(--green);border-color:color-mix(in srgb,var(--green) 30%,transparent)" title="نشر سريع">🌐</button>`
        : '';
      const quickRejectBtn = _hasPerm('review_articles') && PENDING_STATUSES.includes(n.status)
        ? `<button class="btn-del" onclick="quickSetStatus(${toNum(n.id)},'يحتاج تعديل')" style="font-size:12px;padding:5px 8px" title="إرجاع للتعديل">↩️</button>`
        : '';

      return `<tr>
        <td class="tick-cell"><input type="checkbox" value="${toNum(n.id)}" aria-label="تحديد: ${escHtml(n.title)}" ${_picked.has(toNum(n.id)) ? 'checked' : ''} onchange="pickNews(this)"></td>
        <td>
          <div class="td-title">${badge}${place}${escHtml(n.title)}</div>
          ${auditInfo}
        </td>
        <td>${escHtml(n.cat)}</td>
        <td style="font-size:12px">${escHtml(n.author)}${n.fromReader ? '<div style="color:var(--text-dim)">قارئ</div>' : ''}</td>
        <td dir="ltr" style="color:var(--text-dim);font-size:12px;text-align:right;white-space:nowrap">${listDate(n)}</td>
        <td style="font-size:12px">${toNum(readCount(n.id)).toLocaleString('en')}</td>
        <td>
          ${statusBadge}
          ${reviewTooltip}
        </td>
        <td>
          <div class="actions" style="flex-wrap:wrap;gap:3px">
            ${editBtn}${quickApproveBtn}${quickPublishBtn}${quickRejectBtn}${latestBtn}${breakBtn}${commentBtn}${delBtn}
          </div>
        </td>
      </tr>`;
    }).join('');
  });
  tbody.innerHTML = html;
  updateNewsSelection();
  // Update approval queue badge after rendering
  _updateApprovalBadge();
}

// «مجدول»: kept as an exact moment, because the server's clock is in another time zone than yours.
const whenText  = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${[d.getDate(), d.getMonth() + 1, d.getFullYear()].map(x => String(x).padStart(2, '0')).join('/')} ${d.toTimeString().slice(0, 5)}`; };
const whenField = iso => { const d = new Date(iso || NaN); return isNaN(d) ? '' : new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

/** 27/12/2026, for the list of stories. */
const listDate = n => {
  const day = storyDate(n);
  return day ? [day[2], day[1], day[0]].map(x => String(x).padStart(2, '0')).join('/') : '—';
};

// ── Several stories at once ───────────────────────────────────────
const _picked = new Set();
const _shownBoxes = () => [...document.querySelectorAll('#news-tbody input[type=checkbox]')];
/** Stories no longer in the list are never acted on: only what is visible stays ticked. */
function updateNewsSelection() {
  const boxes = _shownBoxes(), shown = new Set(boxes.map(b => Number(b.value)));
  for (const id of _picked) if (!shown.has(id)) _picked.delete(id);
  document.getElementById('news-bulk-actions').hidden = !_picked.size;
  document.getElementById('news-selected-count').textContent = `المحدد: ${_picked.size}`;
  const all = document.getElementById('news-pick-all');
  all.checked = boxes.length > 0 && _picked.size === boxes.length;
  all.indeterminate = _picked.size > 0 && !all.checked;
}
window.pickNews = box => { _picked[box.checked ? 'add' : 'delete'](Number(box.value)); updateNewsSelection(); };
window.pickAllNews = on => { _shownBoxes().forEach(b => { b.checked = on; _picked[on ? 'add' : 'delete'](Number(b.value)); }); updateNewsSelection(); };
window.clearNewsSelection = () => window.pickAllNews(false);
window.bulkComments = open => {
  const list = newsData.filter(n => _picked.has(n.id) && (n.commentsEnabled !== false) !== open);
  if (!_hasPerm('publish_articles')) return;
  list.forEach(n => { n.commentsEnabled = open; _fbSetNews(n); });
  _picked.clear(); saveAll(); filterNews(); showToast(open ? 'فُتحت التعليقات على الأخبار المحددة' : 'أُغلقت التعليقات على الأخبار المحددة');
};
window.bulkArchiveNews = () => {
  const list = newsData.filter(n => _picked.has(n.id));
  if (!_hasPerm('publish_articles') || !list.length || !confirm(`نقل ${list.length} أخبار إلى الأرشيف؟ تختفي من الموقع، ويمكنك إعادتها من «قائمة الاعتماد» ← «مؤرشف».`)) return;
  list.forEach(n => { n.status = 'مؤرشف'; _auditStamp(n, 'archive'); _fbSetNews(n); });
  _picked.clear(); saveAll(); filterNews(); showToast(`نُقل إلى الأرشيف: ${list.length}`);
};
window.bulkDeleteNews = () => {
  const ids = [..._picked];
  if (!_hasPerm('delete_articles') || !ids.length || !confirm(`حذف ${ids.length} أخبار نهائياً؟ لا يمكن التراجع. إن كنت قد تحتاجها لاحقاً فاختر الأرشفة.`)) return;
  newsData.filter(n => _picked.has(n.id)).forEach(n => _auditStamp(n, 'delete'));
  newsData = newsData.filter(n => !_picked.has(n.id));
  ids.forEach(_fbDelNews);
  _picked.clear(); saveAll(); filterNews(); showToast(`حُذفت: ${ids.length}`);
};

function filterNews(q) {
  // Read search input
  const search = (typeof q === 'string' ? q : document.querySelector('#news-sub-main .search-input')?.value || '').toLowerCase().trim();
  // Read category dropdown (new named id)
  const catSel = document.getElementById('news-filter-cat') || document.querySelector('#news-sub-main .filter-select');
  const cat = catSel ? catSel.value : '';
  // Read status dropdown (new named id)
  const statSel = document.getElementById('news-filter-status') || document.querySelectorAll('#news-sub-main .filter-select')[1];
  const stat = statSel ? statSel.value : '';

  let filtered = newsData;
  if (search) filtered = filtered.filter(n => n.title.toLowerCase().includes(search)||n.cat.includes(search)||n.author.toLowerCase().includes(search));
  if (cat && cat !== '' && cat !== 'كل الأقسام') filtered = filtered.filter(n => n.cat === cat);
  if (stat && stat !== 'كل الحالات') filtered = filtered.filter(n => n.status === stat);
  renderNewsTable(filtered);
}

// ── Quick status change from table row (no modal needed) ────────
function quickSetStatus(id, targetStatus) {
  const n = newsData.find(x => x.id === id);
  if (!n) return;
  // RBAC: check ownership + permission to set this status
  if (!_canSetStatus(n, targetStatus)) {
    showToast('ليس لديك صلاحية تغيير هذه الحالة'); return;
  }
  // Writers cannot approve/publish own articles
  if (['معتمد','منشور'].includes(targetStatus) && !_hasPerm('approve_articles')) {
    showToast('لا يمكنك نشر أو اعتماد مقالك بنفسك'); return;
  }
  const prevStatus = n.status;
  const action = targetStatus === 'منشور' ? 'publish' : targetStatus === 'معتمد' ? 'approve'
    : targetStatus === 'مرفوض' ? 'reject' : targetStatus === 'مقدم' ? 'submit' : 'edit';
  n.status = targetStatus;
  // Fix 3: include review note and previous status as detail for full traceability
  const qs_detail = [
    prevStatus !== targetStatus ? `من: ${prevStatus}` : '',
    (targetStatus === 'مرفوض' || targetStatus === 'يحتاج تعديل') && n.reviewNote ? `ملاحظة: ${n.reviewNote}` : '',
  ].filter(Boolean).join(' | ') || undefined;
  _auditStamp(n, action, qs_detail);
  _fbSetNews(n);
  saveAll();
  renderNewsTable(newsData);
  renderApprovalQueue();
  _updateApprovalBadge();
  const wf = NEWS_WORKFLOW[targetStatus] || {};
  showToast(`تم تغيير الحالة إلى: ${wf.label || targetStatus}`);
}
window.quickSetStatus = quickSetStatus;

// ── Update approval queue badge count ─────────────────────────
function _updateApprovalBadge() {
  const pending = newsData.filter(n => PENDING_STATUSES.includes(n.status));
  const badge = document.getElementById('approval-queue-badge');
  const navBadge = document.getElementById('news-pending-badge');
  const totalPending = pending.length, waiting = totalPending + waitingSubmissions();
  if (badge) {
    badge.textContent = waiting;
    badge.style.display = waiting > 0 ? 'inline' : 'none';
  }
  if (navBadge) {
    navBadge.textContent = totalPending > 0 ? totalPending : '!';
    navBadge.style.display = totalPending > 0 ? 'inline' : 'none';
  }
}

// ── Render the approval queue page ────────────────────────────
// ─── APPROVAL QUEUE — current active tab ─────────────────────
let _aqActiveTab = 'pending';

function aqSetTab(tab) {
  _aqActiveTab = tab;
  // Update tab button styles
  ['pending','readers','approved','rejected','archived','log'].forEach(t => {
    const btn = document.getElementById('aq-tab-' + t);
    if (!btn) return;
    if (t === tab) {
      btn.style.borderBottomColor = 'var(--brand)';
      btn.style.color = 'var(--brand)';
    } else {
      btn.style.borderBottomColor = 'transparent';
      btn.style.color = 'var(--text-dim)';
    }
  });
  renderApprovalQueue();
}
window.aqSetTab = aqSetTab;

function renderApprovalQueue() {
  if (!['review_articles', 'approve_articles', 'publish_articles', 'view_audit_log'].some(_hasPerm)) return;

  const canApprove  = _hasPerm('approve_articles');
  const canReview   = _hasPerm('review_articles');
  const canPublish  = _hasPerm('publish_articles');
  const canViewLogs = _hasPerm('manage_users') || _hasPerm('view_analytics') || _hasPerm('view_audit_log');
  const allowedCats = _currentAllowedCats();

  // All queue articles (any status that's not مسودة/منشور/مجدول)
  const QUEUE_ALL = ['مقدم','قيد المراجعة','يحتاج تعديل','معتمد','مرفوض','مؤرشف'];
  const allQueue  = newsData.filter(n => {
    if (!QUEUE_ALL.includes(n.status)) return false;
    if (allowedCats && !allowedCats.includes(n.cat)) return false;
    return true;
  });

  // Update counters
  const counts = { pending: 0, approved: 0, rejected: 0, archived: 0, log: 0 };
  allQueue.forEach(n => {
    if (['مقدم','قيد المراجعة','يحتاج تعديل'].includes(n.status)) counts.pending++;
    else if (n.status === 'معتمد')  counts.approved++;
    else if (n.status === 'مرفوض') counts.rejected++;
    else if (n.status === 'مؤرشف') counts.archived++;
  });
  // Log count = total unique audit events across all queue articles
  counts.log = allQueue.reduce((s, n) => s + (n.audit ? n.audit.length : 0), 0);

  const setCount = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setCount('aq-count-submitted', counts.pending);
  setCount('aq-count-approved',  counts.approved);
  setCount('aq-count-rejected',  counts.rejected);
  setCount('aq-count-archived',  counts.archived);
  setCount('aq-count-log',       counts.log);

  const list  = document.getElementById('approval-queue-list');
  const empty = document.getElementById('approval-queue-empty');
  const emptyMsg = document.getElementById('aq-empty-msg');
  if (!list) return;

  // ── TAB: articles sent by readers (admin-submissions.js) ────
  setCount('aq-count-readers', waitingSubmissions());
  if (_aqActiveTab === 'readers') {
    list.innerHTML = submissionsHtml() || '<p class="stats-empty">لا توجد مقالات من القراء. تصل إلى هنا من زر «شارك مقالتك» في الصفحة الرئيسية.</p>';
    if (empty) empty.style.display = 'none';
    return;
  }

  // ── TAB: Activity Log ───────────────────────────────────────
  if (_aqActiveTab === 'log') {
    // Flatten all audit events, sort latest first
    const events = [];
    allQueue.forEach(n => {
      (n.audit || []).forEach(ev => {
        events.push({ ...ev, articleId: n.id, articleTitle: n.title, articleStatus: n.status });
      });
    });
    events.sort((a, b) => new Date(b.ts) - new Date(a.ts));

    if (!events.length) {
      list.innerHTML = '';
      if (empty) { empty.style.display = 'block'; if (emptyMsg) emptyMsg.textContent = 'لا توجد أنشطة مسجلة بعد'; }
      return;
    }
    if (empty) empty.style.display = 'none';

    const ACTION_LABELS = {
      create: 'أنشأ المقال', edit: 'عدّل المقال', submit: 'قدّم للمراجعة',
      approve: 'اعتمد المقال', reject: 'رفض المقال', publish: 'نشر المقال',
      status: 'غيّر الحالة', archive: 'أرشف المقال',
    };
    const ACTION_COLORS = {
      create:'var(--text-dim)', edit:'var(--accent)', submit:'var(--orange)',
      approve:'var(--purple)', reject:'var(--red)', publish:'var(--green)',
      status:'var(--brand)', archive:'var(--text-dim)',
    };

    list.innerHTML = events.map(ev => {
      const label  = ACTION_LABELS[ev.action] || ev.action;
      const color  = ACTION_COLORS[ev.action] || 'var(--text-dim)';
      const dt     = new Date(ev.ts);
      const dtStr  = isNaN(dt) ? ev.ts : dt.toLocaleString('ar-EG', { year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
      return `<div style="display:flex;align-items:flex-start;gap:12px;padding:12px 16px;background:var(--dark-3);border-radius:var(--radius);border:1px solid var(--border-dim)">
        <div style="width:8px;height:8px;border-radius:50%;background:${escHtml(color)};flex-shrink:0;margin-top:6px"></div>
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;color:var(--text);margin-bottom:2px">
            <strong>${escHtml(ev.who || '—')}</strong> <span style="color:${escHtml(color)}">${escHtml(label)}</span>
          </div>
          <div style="font-size:12px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(ev.articleTitle)}">${escHtml(ev.articleTitle)}</div>
        </div>
        <div style="font-size:12px;color:var(--text-dim);flex-shrink:0;text-align:left">${escHtml(dtStr)}</div>
      </div>`;
    }).join('');
    return;
  }

  // ── TABS: Pending / Approved / Rejected / Archived ──────────
  const tabFilter = {
    pending:  n => ['مقدم','قيد المراجعة','يحتاج تعديل'].includes(n.status),
    approved: n => n.status === 'معتمد',
    rejected: n => n.status === 'مرفوض',
    archived: n => n.status === 'مؤرشف',
  };
  const emptyLabels = {
    pending:  'لا توجد مقالات بانتظار المراجعة',
    approved: 'لا توجد مقالات معتمدة حالياً',
    rejected: 'لا توجد مقالات مرفوضة',
    archived: 'لا توجد مقالات مؤرشفة',
  };

  let queue = allQueue.filter(tabFilter[_aqActiveTab] || (() => true));

  // Sort: pending by priority order + newest first; others by newest first
  if (_aqActiveTab === 'pending') {
    const priorityOrder = ['مقدم','قيد المراجعة','يحتاج تعديل'];
    queue.sort((a, b) => {
      const ai = priorityOrder.indexOf(a.status);
      const bi = priorityOrder.indexOf(b.status);
      if (ai !== bi) return ai - bi;
      return (Number(b.id)||0) - (Number(a.id)||0);
    });
  } else {
    queue.sort((a, b) => (Number(b.id)||0) - (Number(a.id)||0));
  }

  if (!queue.length) {
    list.innerHTML = '';
    if (empty) { empty.style.display = 'block'; if (emptyMsg) emptyMsg.textContent = emptyLabels[_aqActiveTab] || 'لا توجد مقالات'; }
    return;
  }
  if (empty) empty.style.display = 'none';

  list.innerHTML = queue.map(n => {
    const wf = NEWS_WORKFLOW[n.status] || {};
    const canEditThis = _canEditArticle(n);

    // Time since submission
    const submittedAt = n.submittedAt || n.createdAt || '';
    let timeWaiting = '';
    if (submittedAt) {
      const mins = Math.floor((Date.now() - new Date(submittedAt).getTime()) / 60000);
      timeWaiting = mins < 60 ? `منذ ${mins} دقيقة`
        : mins < 1440 ? `منذ ${Math.floor(mins/60)} ساعة`
        : `منذ ${Math.floor(mins/1440)} يوم`;
    }

    // Action buttons by tab
    let actionBtns = '';
    if (_aqActiveTab === 'pending') {
      if (n.status === 'مقدم' && canReview) {
        actionBtns += `<button class="btn-view" onclick="quickSetStatus(${toNum(n.id)},'قيد المراجعة')" style="font-size:12px;padding:6px 12px;color:var(--accent);border-color:color-mix(in srgb,var(--accent) 30%,transparent)">بدء المراجعة</button>`;
      }
      if (canApprove) {
        actionBtns += `<button class="btn-approve" onclick="quickSetStatus(${toNum(n.id)},'معتمد')" style="font-size:12px;padding:6px 12px">اعتماد</button>`;
      }
      if (canReview) {
        actionBtns += `<button class="btn-secondary" onclick="quickSetStatus(${toNum(n.id)},'يحتاج تعديل')" style="font-size:12px;padding:6px 12px;color:var(--orange);border-color:color-mix(in srgb,var(--orange) 30%,transparent)">↩️ إرجاع</button>`;
        actionBtns += `<button class="btn-del" onclick="quickSetStatus(${toNum(n.id)},'مرفوض')" style="font-size:12px;padding:6px 12px">رفض</button>`;
      }
    }
    if (_aqActiveTab === 'approved' && canPublish) {
      actionBtns += `<button class="btn-approve" onclick="quickSetStatus(${toNum(n.id)},'منشور')" style="font-size:12px;padding:6px 12px;background:color-mix(in srgb,var(--green) 15%,transparent);color:var(--green);border-color:color-mix(in srgb,var(--green) 30%,transparent)">نشر</button>`;
    }
    if (canEditThis) {
      actionBtns += `<button class="btn-edit" onclick="editNews(${toNum(n.id)})" style="font-size:12px;padding:6px 12px">✏️</button>`;
    }

    // Fix 3: History (ⓘ) button — visible to managers/admins
    const historyBtn = canViewLogs
      ? `<button onclick="showArticleHistory(${toNum(n.id)})" title="سجل المقال" style="background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:5px 9px;cursor:pointer;font-size:14px;color:var(--text-dim)">ⓘ</button>`
      : '';

    // Review note
    const reviewNoteHtml = n.reviewNote
      ? `<div style="background:color-mix(in srgb,var(--orange) 8%,transparent);border:1px solid color-mix(in srgb,var(--orange) 20%,transparent);border-radius:var(--radius);padding:8px 12px;margin-top:8px;font-size:12px;color:var(--orange)">ملاحظة المراجع: ${escHtml(n.reviewNote)}</div>`
      : '';

    // Last audit stamp
    const lastAudit = n.audit && n.audit[0]
      ? `<span style="font-size:12px;color:var(--text-dim)">${escHtml(n.audit[0].who)} · ${escHtml(new Date(n.audit[0].ts).toLocaleString('ar-EG',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}))}</span>`
      : '';

    return `<div style="background:var(--dark-3);border:1px solid ${escHtml(wf.color ? `color-mix(in srgb,${wf.color} 40%,transparent)` : 'var(--border-dim)')};border-radius:var(--radius);padding:18px;transition:.15s">
      <div style="display:flex;align-items:flex-start;gap:14px;flex-wrap:wrap">
        <div style="flex:1;min-width:0">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
            <span style="font-size:12px;font-weight:700;padding:3px 10px;border-radius:var(--radius);background:${escHtml(wf.bg)};color:${escHtml(wf.color)};white-space:nowrap">${escHtml(wf.icon)} ${escHtml(wf.label)}</span>
            ${n.priority === 'عاجل' ? '<span style="font-size:12px;color:var(--red);font-weight:700">● عاجل</span>' : ''}
          </div>
          <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:4px;line-height:1.4">${escHtml(n.title)}</div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--text-dim)">
            <span>✍️ ${escHtml(n.author)}</span>
            <span>📂 ${escHtml(n.cat)}</span>
            ${timeWaiting ? `<span>⏱ ${escHtml(timeWaiting)}</span>` : ''}
            ${lastAudit}
          </div>
          ${reviewNoteHtml}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;flex-shrink:0;align-items:center">
          ${historyBtn}
          ${actionBtns}
        </div>
      </div>
    </div>`;
  }).join('');
}
window.renderApprovalQueue = renderApprovalQueue;

// Fix 3: Show full article history with rich detail in modal
function showArticleHistory(id) {
  const n = newsData.find(x => x.id === id);
  if (!n) return;
  const modal      = document.getElementById('aq-history-modal');
  const histContent = document.getElementById('aq-history-content');
  if (!modal || !histContent) return;

  const ACTION_LABELS = {
    create: 'إنشاء المقال',     edit: 'تعديل المحتوى',
    submit: 'تقديم للمراجعة',   approve: 'اعتماد المقال',
    reject: 'رفض المقال',        publish: 'نشر المقال',
    status: 'تغيير الحالة',     archive: 'أرشفة المقال',
    delete: 'حذف المقال',        schedule: 'جدولة النشر',
  };
  const ACTION_COLORS = {
    create: 'var(--text-dim)',  edit: 'var(--accent)',
    submit: 'var(--orange)',    approve: 'var(--purple)',
    reject: 'var(--red)',       publish: 'var(--green)',
    status: 'var(--brand)',      archive: 'var(--text-dim)',
    delete: 'var(--red)',       schedule: 'var(--accent)',
  };
  const ACTION_ICONS = {
    create: '📝', edit: '✏️', submit: '📨', approve: '✅',
    reject: '❌', publish: '🌐', status: '🔄', archive: '📦',
    delete: '🗑', schedule: '🗓',
  };

  const audit = n.audit && n.audit.length ? [...n.audit] : [];
  audit.sort((a, b) => new Date(b.ts) - new Date(a.ts));

  // Current status info
  const wfCur = NEWS_WORKFLOW[n.status] || {};
  const curStatusBadge = `<span style="font-size:12px;font-weight:700;padding:3px 10px;border-radius:var(--radius);background:${escHtml(wfCur.bg||'color-mix(in srgb,var(--brand) 10%,transparent)')};color:${escHtml(wfCur.color||'var(--brand)')};">${escHtml(wfCur.icon||'')} ${escHtml(wfCur.label||n.status)}</span>`;

  histContent.innerHTML = `
    <div style="background:var(--dark-3);border-radius:var(--radius);padding:14px;margin-bottom:16px">
      <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px;line-height:1.4">${escHtml(n.title)}</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--text-dim);margin-bottom:8px">
        <span>✍️ ${escHtml(n.author||'—')}</span>
        <span>📂 ${escHtml(n.cat||'—')}</span>
        ${n.createdAt ? `<span>أُنشئ: ${escHtml(new Date(n.createdAt).toLocaleDateString('ar-EG'))}</span>` : ''}
        ${n.publishedAt ? `<span>نُشر: ${escHtml(new Date(n.publishedAt).toLocaleDateString('ar-EG'))}</span>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <span style="font-size:12px;color:var(--text-dim)">الحالة الحالية:</span>
        ${curStatusBadge}
      </div>
    </div>

    <div style="font-size:13px;font-weight:700;color:var(--text);margin-bottom:10px">سجل الأحداث (${escHtml(audit.length)})</div>

    ${audit.length ? audit.map((ev, idx) => {
      const label  = ACTION_LABELS[ev.action] || ev.action;
      const color  = ACTION_COLORS[ev.action] || 'var(--text-dim)';
      const icon   = ACTION_ICONS[ev.action]  || '•';
      const dt     = new Date(ev.ts);
      const dtStr  = isNaN(dt) ? (ev.ts||'') : dt.toLocaleString('ar-EG', {
        year:'numeric', month:'long', day:'numeric', weekday:'short',
        hour:'2-digit', minute:'2-digit'
      });
      const isLast = idx === audit.length - 1;
      return `<div style="display:flex;gap:0;align-items:stretch">
        <div style="display:flex;flex-direction:column;align-items:center;width:28px;flex-shrink:0">
          <div style="width:28px;height:28px;border-radius:50%;background:color-mix(in srgb,${escHtml(color)} 13%,transparent);border:2px solid ${escHtml(color)};display:flex;align-items:center;justify-content:center;font-size:12px;flex-shrink:0">${escHtml(icon)}</div>
          ${!isLast ? `<div style="width:2px;flex:1;background:var(--border-dim);margin:4px 0"></div>` : ''}
        </div>
        <div style="flex:1;padding:0 0 ${escHtml(isLast?'0':'16px')} 14px">
          <div style="font-size:13px;color:var(--text);margin-bottom:2px">
            <strong style="color:${escHtml(color)}">${escHtml(label)}</strong>
            ${ev.role ? `<span style="font-size:12px;color:var(--text-dim);margin-right:6px">بواسطة ${escHtml(ev.who||'—')} (${escHtml(ev.role)})</span>` : `<span style="font-size:12px;color:var(--text-dim)"> · ${escHtml(ev.who||'—')}</span>`}
          </div>
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:${escHtml(ev.detail?'4px':'0')}">${escHtml(dtStr)}</div>
          ${ev.detail ? `<div style="font-size:12px;color:var(--text-muted);background:var(--dark-4);border-radius:var(--radius);padding:6px 10px;border-right:3px solid ${escHtml(color)}">${escHtml(ev.detail)}</div>` : ''}
        </div>
      </div>`;
    }).join('') : `<div style="color:var(--text-dim);font-size:13px;text-align:center;padding:32px">
      <div style="font-size:32px;margin-bottom:8px">📭</div>
      لا توجد سجلات بعد — ستُسجَّل الأحداث تلقائياً من الآن
    </div>`}
  `;

  modal.style.display = 'flex';
}
window.showArticleHistory = showArticleHistory;

function resetNewsForm() {
  _review = null;
  ['n-title','n-excerpt','n-content','n-thumbnail','n-photo-url'].forEach(id => {
    const el = document.getElementById(id); if(el) el.value='';
  });
  excerptSetContent('');
  const catEl = document.getElementById('n-cat'); if(catEl) catEl.value='';
  showDefaultThumb();
  const ncEl2 = document.getElementById('n-nav-cat'); if(ncEl2) ncEl2.value='';
  ['n-pin','n-tags','n-photo-caption'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  ['n-urgent','n-picked','n-in-ticker','n-in-breaking'].forEach(id => {
    const el = document.getElementById(id); if (el) el.checked = false;
  });
  setStoryLists(null);
  // Reset custom section checkboxes
  setStorySections(null);
  // Reset metadata-visibility toggles
  ['n-show-author','n-show-date','n-show-views'].forEach(id => {
    const el = document.getElementById(id); if (el) el.checked = true;
  });
  // Reset review note + schedule
  const rnEl = document.getElementById('n-review-note'); if(rnEl) rnEl.value='';
  const sdEl = document.getElementById('n-schedule-date'); if(sdEl) sdEl.value='';
  const rnGrp = document.getElementById('n-review-note-group'); if(rnGrp) rnGrp.style.display='none';
  const sdGrp = document.getElementById('n-schedule-group');   if(sdGrp) sdGrp.style.display='none';

  document.getElementById('news-edit-id').value = '';
  document.getElementById('news-modal-title').textContent = 'إضافة خبر جديد';
  rteSetContent('');

  // ── RBAC: auto-assign author for writers ──────────────────
  // Writers can only write as themselves — pre-fill and lock the author field
  refreshAuthorSelect(); // this will lock the select for writers automatically
  // If writer, force their name as author value
  if (!_hasPerm('edit_any_article') && _curUser && _curUser.name) {
    const authorSel = document.getElementById('n-author');
    if (authorSel) authorSel.value = _curUser.name;
  }

  // ── RBAC: set safe default status by role ──────────────────
  _populateStatusDropdown(null);
  const stEl = document.getElementById('n-status');
  if (stEl) {
    const defaultStatus = _hasPerm('publish_articles') ? 'منشور' : 'مسودة';
    stEl.value = defaultStatus;
  }

  // ── Setup modal buttons for new article ────────────────────
  _setupNewsModalButtons(null);
}

// ── saveNewsAs — saves with a specific target status (workflow shortcut buttons) ──
function saveNewsAs(targetStatus) {
  const statusEl = document.getElementById('n-status');
  if (statusEl) statusEl.value = targetStatus;
  saveNews();
}
window.saveNewsAs = saveNewsAs;

function saveNews() {
  const title = document.getElementById('n-title').value.trim();
  const cat   = document.getElementById('n-cat').value;
  if (!title || !cat) { showToast('الرجاء تعبئة العنوان والقسم'); return; }

  // ── RBAC check 1: must have add or edit permission ─────────
  if (!_hasPerm('add_articles') && !_hasPerm('edit_articles')) {
    showToast('ليس لديك صلاحية حفظ الأخبار'); return;
  }

  const eid = document.getElementById('news-edit-id').value;

  // ── RBAC check 2: editing requires ownership or edit_any_article ──
  if (eid) {
    const existing = newsData.find(n => n.id == eid);
    if (existing) {
      // Ownership check
      if (!_hasPerm('edit_any_article')) {
        const session = _loadRbacSession();
        const myName  = _curUser ? _curUser.name : session?.name;
        const isOwn   = existing.author === myName || existing.createdBy === session?.username;
        if (!isOwn) {
          showToast('لا يمكنك تعديل مقالات الآخرين'); return;
        }
        // Status lock check (prevents bypassing via direct JS call)
        if (WRITER_LOCKED_STATUSES.includes(existing.status)) {
          showToast('لا يمكن تعديل المقال في حالته الحالية'); return;
        }
      }
    }
  }

  const requestedStatus = document.getElementById('n-status').value;

  // ── RBAC check 3: enforce status permissions ───────────────
  const existingForStatus = _review ? _review.story : eid ? newsData.find(n => n.id == eid) : null;
  const dummyArticle = existingForStatus || { author: _curUser ? _curUser.name : '' };
  if (!_canSetStatus(dummyArticle, requestedStatus)) {
    showToast('ليس لديك صلاحية تعيين هذه الحالة');
    // Force to safe status for role
    const safeStatus = _hasPerm('publish_articles') ? requestedStatus : 'مسودة';
    document.getElementById('n-status').value = safeStatus;
    return;
  }

  // ── RBAC check 4: writers cannot self-approve ─────────────
  if (['معتمد','منشور'].includes(requestedStatus) && !_hasPerm('approve_articles')) {
    showToast('لا يمكنك نشر أو اعتماد مقالك بنفسك');
    document.getElementById('n-status').value = 'مقدم';
    return;
  }

  // A scheduled story needs a time that has not passed, or it would never appear.
  const when = document.getElementById('n-schedule-date'), time = new Date(when.value || NaN);
  if (requestedStatus === 'مجدول' && (isNaN(time) || (time <= Date.now() && when.value !== whenField(existingForStatus?.scheduledAt)))) {
    showToast(isNaN(time) ? 'اختر تاريخ النشر ووقته' : 'اختر موعداً لم يمضِ بعد'); when.focus(); return;
  }

  const chk = id => { const el = document.getElementById(id); return !!(el && el.checked); };
  const obj = {
    title, cat,
    author:     document.getElementById('n-author').value,
    date:       new Date().toLocaleDateString('ar-EG',{year:'numeric',month:'2-digit',day:'2-digit'}),
    views:      '٠',
    status:     requestedStatus,
    priority:   chk('n-urgent') ? 'عاجل' : 'عادي',
    // Place on the home page: '' by time, 'hero' the banner, 'latest' first in the latest news
    pin:        document.getElementById('n-pin').value,
    picked:     chk('n-picked'),
    lists:      storyLists(newsData.find(n => n.id == eid)),
    tags:       [...new Set(document.getElementById('n-tags').value.split(/[,،]/).map(t => t.trim()).filter(Boolean))].slice(0, 10),
    photoCaption: document.getElementById('n-photo-caption').value.trim(),
    excerpt:    excerptGetContent(),
    content:    rteGetContent(),
    thumbnail:  document.getElementById('n-thumbnail').value,
    navCat:     document.getElementById('n-nav-cat')?.value || '',
    // Review note (supervisor feedback to writer)
    reviewNote: document.getElementById('n-review-note')?.value || '',
    // Scheduled date
    scheduledAt: isNaN(time) ? '' : time.toISOString(),
    // Custom sections: spread in the per-section flags (section_<id>: true/false)
    ...checkedSections(),
    showAuthor:   chk('n-show-author'),
    showDate:     chk('n-show-date'),
    showViews:    chk('n-show-views'),
  };

  if (_review) { _saveReview(obj); return; }

  if (eid) {
    const idx = newsData.findIndex(n => n.id == eid);
    if (idx !== -1) {
      obj.date   = newsData[idx].date || obj.date;
      obj.views  = newsData[idx].views || obj.views;
      obj.audit  = newsData[idx].audit || [];
      obj.createdBy  = newsData[idx].createdBy;
      obj.createdAt  = newsData[idx].createdAt;
      // Determine audit action by status change
      const prevStatus = newsData[idx].status;
      const action = requestedStatus === 'منشور' ? 'publish'
        : requestedStatus === 'معتمد' ? 'approve'
        : requestedStatus === 'مرفوض' ? 'reject'
        : requestedStatus === 'مقدم'  ? 'submit'
        : 'edit';
      _auditStamp(obj, action);
      if (prevStatus === 'منشور' && requestedStatus === 'منشور') obj.updatedAt = new Date().toISOString(); // shown to readers
      _syncStrips(newsData[idx].title, obj);
      newsData[idx] = {...newsData[idx], ...obj};
      obj.id = newsData[idx].id;
      // If status changed to pending, show in approval queue
      if (PENDING_STATUSES.includes(requestedStatus) && !PENDING_STATUSES.includes(prevStatus)) {
        _updateApprovalBadge();
        showToast('تم تقديم المقال للمراجعة');
      } else {
        showToast('تم تحديث الخبر');
      }
    }
    _fbSetNews(newsData[newsData.findIndex(n => n.id == obj.id || n.id == eid)]);
  } else {
    obj.id = Date.now();
    _auditStamp(obj, requestedStatus === 'مقدم' ? 'submit' : 'create');
    _syncStrips(title, obj);
    newsData.unshift(obj);
    _fbSetNews(obj);
    if (requestedStatus === 'مقدم') {
      _updateApprovalBadge();
      showToast('تم تقديم المقال للمراجعة');
    } else {
      showToast('تم إضافة الخبر');
    }
  }
  renderNewsTable(newsData);
  saveAll();
  closeModal('news-modal');
  // Refresh approval queue if visible
  const aqPage = document.getElementById('page-approval-queue');
  if (aqPage && aqPage.classList.contains('active')) renderApprovalQueue();
}

/** The decision about a reader's article: it becomes a story in the news list, with this status. */
async function _saveReview(obj) {
  const { story, save } = _review, btn = document.getElementById('n-save-btn');
  if (btn.disabled) return; // already being saved
  const n = { ...story, ...obj, id: Date.now(), author: obj.author || story.author, date: story.date, audit: [...story.audit] };
  const yes = ['منشور', 'مجدول', 'معتمد'].includes(n.status);
  _auditStamp(n, yes ? 'approve' : n.status === 'مرفوض' ? 'reject' : 'edit');
  if (n.status === 'منشور') _auditStamp(n, 'publish');
  btn.disabled = true;
  const saved = await save(n);
  btn.disabled = false;
  if (!saved) return;
  _review = null;
  _syncStrips(n.title, n);
  if (!newsData.some(x => x.id === n.id)) newsData.unshift(n);
  saveAll();
  closeModal('news-modal');
  if (_hasPerm('edit_any_article') || _hasPerm('view_analytics')) window.openPage('news');
  renderNewsTable(newsData); renderApprovalQueue();
  showToast({ 'منشور': 'اعتُمدت المقالة ونُشرت', 'مجدول': `اعتُمدت المقالة، وتُنشر في ${whenText(n.scheduledAt)}`, 'معتمد': 'اعتُمدت المقالة. انشرها من قائمة الأخبار متى شئت', 'مرفوض': 'رُفضت المقالة' }[n.status] || 'حُفظت المقالة في قائمة الأخبار');
}

/** Put a story's title in the two moving strips, or take it out, as ticked in the form. */
function _syncStrips(oldTitle, n) {
  const on = id => n.status === 'منشور' && document.getElementById(id).checked;
  const sync = (list, want, extra) => {
    const at = list.findIndex(x => x.text === oldTitle);
    if (at !== -1 && want) list[at].text = n.title;
    else if (at !== -1) list.splice(at, 1);
    else if (want) list.unshift({ id: Date.now(), text: n.title, ...extra });
  };
  if (_hasPerm('manage_ticker'))   { sync(latestData, on('n-in-ticker'), { status: 'نشط' }); renderLatest(); }
  if (_hasPerm('manage_breaking')) { sync(breakingData, on('n-in-breaking'), { active: true }); renderBreaking(); }
}

function toggleNewsComments(id) {
  if (!_hasPerm('publish_articles') && !_hasPerm('approve_articles')) {
    showToast('ليس لديك صلاحية التحكم في التعليقات');
    return;
  }
  const n = newsData.find(x => x.id === id);
  if (!n) return;
  n.commentsEnabled = n.commentsEnabled === false ? true : false;
  _fbSetNews(n);
  saveAll();
  renderNewsTable(newsData);
  showToast(n.commentsEnabled !== false ? 'تعليقات مفعّلة' : 'تعليقات مغلقة');
}

function editNews(id) {
  const n = newsData.find(x => x.id === id);
  if (!n) return;

  // ── RBAC: ownership check ──────────────────────────────────
  if (!_hasPerm('edit_any_article')) {
    // Writer/supervisor: check ownership first
    const session = _loadRbacSession();
    const myName  = _curUser ? _curUser.name : session?.name;
    const isOwn   = n.author === myName || n.createdBy === session?.username;

    if (!isOwn) {
      showToast('لا يمكنك تعديل مقالات الآخرين');
      return;
    }

    // ── Status lock: writer cannot edit once locked ──────────
    if (WRITER_LOCKED_STATUSES.includes(n.status)) {
      const wf = NEWS_WORKFLOW[n.status] || {};
      const lockMessages = {
        'قيد المراجعة': 'المقال قيد المراجعة حالياً — لا يمكن تعديله حتى يُرجعه المراجع',
        'معتمد':        'المقال معتمد — لا يمكن تعديله بعد الاعتماد',
        'مجدول':        '🗓 المقال مجدول للنشر — لا يمكن تعديله',
        'منشور':        '🌐 المقال منشور — لا يمكن تعديله بعد النشر',
      };
      showToast(lockMessages[n.status] || `🔒 لا يمكن تعديل المقال في حالة: ${wf.label || n.status}`);
      return;
    }
  }

  _openEditor(n);
}

// A reader's article that is open for review: { story, save }. It becomes a story only when it is saved.
let _review = null;

function _openEditor(n, review = null) {
  _review = review;
  document.getElementById('news-edit-id').value  = n.id;
  document.getElementById('n-title').value       = n.title;
  const catEl = document.getElementById('n-cat'); if(catEl) catEl.value = n.cat;
  document.getElementById('n-author').value      = n.author;

  // ── RBAC: lock author field for writers ───────────────────
  // Writers can only write under their own name — refresh then re-set
  refreshAuthorSelect();
  document.getElementById('n-author').value = n.author; // re-assert after refresh
  document.getElementById('n-pin').value           = ['hero', 'latest'].includes(n.pin) ? n.pin : '';
  document.getElementById('n-tags').value          = Array.isArray(n.tags) ? n.tags.join('، ') : '';
  document.getElementById('n-photo-caption').value = n.photoCaption || '';
  document.getElementById('n-excerpt').value     = n.excerpt || '';
  excerptSetContent(n.excerpt || '');
  rteSetContent(n.content || '');
  document.getElementById('n-thumbnail').value   = n.thumbnail || '';
  const ncEl = document.getElementById('n-nav-cat'); if(ncEl) ncEl.value = n.navCat || '';
  document.getElementById('n-photo-url').value   = n.thumbnail || '';
  const prev = document.getElementById('n-thumb-preview');
  if (n.thumbnail) prev.innerHTML = `<img src="${escHtml(n.thumbnail)}" style="width:100%;height:100%;object-fit:cover;border-radius:var(--radius)">`;
  else showDefaultThumb();

  // ── Populate status dropdown filtered to allowed statuses ──
  _populateStatusDropdown(n);

  // ── Load review note ───────────────────────────────────────
  const reviewNoteEl = document.getElementById('n-review-note');
  if (reviewNoteEl) reviewNoteEl.value = n.reviewNote || '';
  _toggleReviewNoteField(n.status);

  // ── Load scheduled date ────────────────────────────────────
  const schedEl = document.getElementById('n-schedule-date');
  if (schedEl) schedEl.value = whenField(n.scheduledAt);

  // Load "also in" flags
  const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = !!val; };
  setChk('n-urgent', n.priority === 'عاجل');
  setChk('n-picked', n.picked);
  setStoryLists(n);
  setChk('n-in-ticker', latestData.some(l => l.text === n.title));
  setChk('n-in-breaking', breakingData.some(b => b.text === n.title));
  // Load custom section state for this article
  setStorySections(n);
  // Load metadata-visibility flags (undefined defaults to true = shown)
  setChk('n-show-author', n.showAuthor !== false);
  setChk('n-show-date',   n.showDate   !== false);
  setChk('n-show-views',  n.showViews  !== false);

  // ── Show audit trail in modal title tooltip ────────────────
  const auditInfo = n.audit && n.audit.length
    ? ` — آخر تعديل: ${n.audit[0].who}`
    : '';
  document.getElementById('news-modal-title').textContent = review ? `مراجعة مقالة من القارئ ${n.author}` : 'تعديل الخبر' + auditInfo;

  // ── Configure modal action buttons per role ─────────────────
  _setupNewsModalButtons(n);

  openModal('news-modal');
}

// ── Populate status dropdown filtered by what this user can set ──
function _populateStatusDropdown(existingArticle) {
  const sel = document.getElementById('n-status');
  if (!sel) return;
  const allowed = _getAllowedStatuses();
  const current = existingArticle ? existingArticle.status : 'مسودة';
  // Always include current status even if not in allowed (can't change it, but can see it)
  const options = Object.entries(NEWS_WORKFLOW).filter(([s]) =>
    (allowed.includes(s) || s === current) && !(_review && ['مقدم', 'يحتاج تعديل', 'مؤرشف'].includes(s))
  );
  sel.innerHTML = options.map(([s, def]) =>
    `<option value="${escHtml(s)}" ${escHtml(s === current ? 'selected' : '')} ${!allowed.includes(s) ? 'disabled style="color:var(--text-dim)"' : ''}>${escHtml(def.icon)} ${escHtml(def.label)}</option>`
  ).join('');
}

// ── Show/hide review note field based on status ──
function _toggleReviewNoteField(status) {
  const group = document.getElementById('n-review-note-group');
  const label = document.getElementById('n-review-note-label');
  if (!group) return;
  if (['يحتاج تعديل','مرفوض'].includes(status)) {
    group.style.display = 'block';
    if (label) label.textContent = status === 'مرفوض' ? 'سبب الرفض' : 'ملاحظات التعديل المطلوب';
  } else {
    group.style.display = 'none';
  }
}

// ── Configure action buttons in modal footer based on role + article state ──
/** What happens after saving with each status, shown under the choice. */
const STATUS_NEXT = {
  'منشور':        'يظهر على الموقع فور الحفظ، وفي القوائم التي تحددها أدناه.',
  'مجدول':        'يظهر على الموقع وحده في الموعد الذي تحدده.',
  'معتمد':        'لا يظهر على الموقع بعد. تجده في قائمة الأخبار، وتنشره بزر 🌐 متى شئت.',
  'مسودة':        'لا يظهر على الموقع. تكمله لاحقاً من قائمة الأخبار.',
  'مقدم':         'ينتظر المراجعة في قائمة الاعتماد.',
  'قيد المراجعة': 'لا يظهر على الموقع. ينتظر القرار في قائمة الاعتماد.',
  'يحتاج تعديل':  'يعود إلى الكاتب مع ملاحظاتك.',
  'مرفوض':        'لا يُنشر، ويبقى في تبويب «مرفوض» في قائمة الاعتماد.',
  'مؤرشف':        'يُخفى عن الموقع، ويبقى في تبويب «مؤرشف» في قائمة الاعتماد.',
};
function _setupNewsModalButtons(article) {
  // Change 4: modal footer simplified to Cancel + Save only.
  // Status workflow is controlled by الحاله dropdown.
  const saveBtn = document.getElementById('n-save-btn');
  if (saveBtn) saveBtn.style.display = '';

  // Toggle review/schedule fields based on current status
  const statusSel = document.getElementById('n-status');
  if (statusSel) {
    statusSel.onchange = () => {
      _toggleReviewNoteField(statusSel.value);
      document.getElementById('n-schedule-group').style.display = statusSel.value === 'مجدول' ? 'block' : 'none';
      document.getElementById('n-status-next').textContent = STATUS_NEXT[statusSel.value] || '';
    };
    statusSel.onchange();
  }
}

function addNewsToLatest(id) {
  const n = newsData.find(x=>x.id===id); if(!n) return;
  addToLatest(n.title);
}
function addNewsToBreaking(id) {
  const n = newsData.find(x=>x.id===id); if(!n) return;
  addToBreaking(n.title);
}

// ─── PHOTO / THUMBNAIL ────────────────────────────────────────
/** Make a chosen photo small enough to save: an article may hold about 1 MB. */
async function shrinkPhoto(file, maxWidth, maxChars) {
  const img = new Image(), url = URL.createObjectURL(file);
  try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  for (let width = Math.min(maxWidth, img.naturalWidth); ; width = Math.round(width * 0.8)) {
    canvas.width = width; canvas.height = Math.max(1, Math.round(img.naturalHeight * width / img.naturalWidth));
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.84, 0.74, 0.62]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= maxChars || width < 200) return data;
    }
  }
}

const _thumb = src => `<img src="${escHtml(src)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:var(--radius)">`;

/** Until a photo is chosen, the form shows the one readers will see. */
function showDefaultThumb() {
  if (document.getElementById('n-thumbnail').value) return;
  document.getElementById('n-thumb-preview').innerHTML =
    _thumb(defaultPhoto(catsData, document.getElementById('n-cat').value, document.getElementById('news-edit-id').value));
}

async function previewNewsThumb(input) {
  const file = input.files[0]; input.value = '';
  if (!file) return;
  try {
    const data = await shrinkPhoto(file, 1280, 450000);
    document.getElementById('n-thumbnail').value = data;
    document.getElementById('n-photo-url').value = '';
    document.getElementById('n-thumb-preview').innerHTML = _thumb(data);
  } catch (_) { showToast('تعذّر فتح الصورة. اختر صورة JPG أو PNG'); }
}
function previewNewsThumbUrl(url) {
  document.getElementById('n-thumbnail').value = url;
  if (!url) { showDefaultThumb(); return; }
  document.getElementById('n-thumb-preview').innerHTML = _thumb(url);
  document.querySelector('#n-thumb-preview img').onerror = e => { e.target.parentElement.textContent = 'لا تظهر'; };
}
window.showDefaultThumb = showDefaultThumb;

// ─── A SECTION'S DEFAULT PHOTO ────────────────────────────────
function setCatPhoto(src) {
  const slug = document.getElementById('c-slug').value, name = document.getElementById('c-name').value.trim();
  document.getElementById('c-photo').value = src;
  document.getElementById('c-photo-preview').innerHTML = _thumb(src || defaultPhoto([{ name, slug }], name));
  document.getElementById('c-photo-reset').hidden = !src;
}
async function pickCatPhoto(input) {
  const file = input.files[0]; input.value = '';
  if (!file) return;
  // All sections are saved together, so each photo has to stay small.
  try { setCatPhoto(await shrinkPhoto(file, 800, 80000)); }
  catch (_) { showToast('تعذّر فتح الصورة. اختر صورة JPG أو PNG'); }
}
window.setCatPhoto = setCatPhoto;
window.pickCatPhoto = pickCatPhoto;

// ─── CATS ─────────────────────────────────────────────────────
function refreshNewsCatDropdown() {
  const sel = document.getElementById('n-cat');
  if (!sel) return;
  const cur = sel.value;
  // Build from catsData first, then fallback defaults
  const defaults = ['الذكاء الاصطناعي','الهواتف والأجهزة','الفضاء','العلوم','الصحة والطب','البيئة والمناخ',
    'الأمن الرقمي','الشركات والأعمال','ألعاب الفيديو','السيارات الكهربائية','الروبوتات','التقنية الحيوية'];
  let cats = (catsData && catsData.length)
    ? catsData.map(c => c.name || c.label || c)
    : defaults;
  // Restrict to current editor's allowed cats (if any)
  const allowed = _currentAllowedCats();
  if (allowed) cats = cats.filter(c => allowed.indexOf(c) !== -1);
  const opts = '<option value="">اختر القسم *</option>' +
    cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
  sel.innerHTML = opts;
  if (cur) sel.value = cur;
  // Also update n-nav-cat
  const navSel = document.getElementById('n-nav-cat');
  if (navSel) {
    const navCur = navSel.value;
    navSel.innerHTML = '<option value="">لا يظهر في القائمة بشكل خاص</option>' +
      '<option value="الرئيسية">الرئيسية</option>' +
      cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    if (navCur) navSel.value = navCur;
  }
  // Also update the news list category filter select
  const filterSel = document.getElementById('news-filter-cat');
  if (filterSel) {
    const filterCur = filterSel.value;
    filterSel.innerHTML = '<option value="">كل الأقسام</option>' +
      cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    if (filterCur) filterSel.value = filterCur;
  }
}

const _catCount = name => newsData.filter(n => n.cat === name).length;

function renderCats() {
  refreshNewsCatDropdown(); // sync news modal dropdown with current categories
  const canEdit = _hasPerm('manage_cats');
  const last = catsData.length - 1;
  document.getElementById('cats-grid').innerHTML = catsData.map((c, i) => `
    <div class="cat-row">
      <img class="cat-photo" src="${escHtml(defaultPhoto(catsData, c.name))}" alt="" title="الصورة الافتراضية">
      <div class="cat-main">
        <div class="cat-name">${escHtml(c.name)}</div>
        <div class="cat-stat"><strong>${escHtml(_catCount(c.name))}</strong> خبر</div>
      </div>
      ${canEdit ? `
      <label class="cat-menu"><span>في القائمة العلوية</span>
        <span class="toggle-switch"><input type="checkbox" ${c.inMenu !== false ? 'checked' : ''} onchange="setCatInMenu(${toNum(c.id)},this.checked)"><span class="toggle-slider"></span></span>
      </label>
      <div class="cat-actions">
        <button class="btn-view" onclick="moveCat(${toNum(c.id)},-1)" ${i === 0 ? 'disabled' : ''} aria-label="تقديم ${escHtml(c.name)}" title="تقديم">↑</button>
        <button class="btn-view" onclick="moveCat(${toNum(c.id)},1)" ${i === last ? 'disabled' : ''} aria-label="تأخير ${escHtml(c.name)}" title="تأخير">↓</button>
        <button class="btn-edit" onclick="editCat(${toNum(c.id)})">تعديل</button>
        <button class="btn-del" onclick="askDeleteCat(${toNum(c.id)})">حذف</button>
      </div>` : ''}
    </div>`).join('');
}

// Asked from the database, since other members add articles while this panel is open.
const _catArticles = async name =>
  (await getDocs(query(collection(_db, DB.NEWS), where('cat', '==', name)))).docs.map(d => d.ref);

/**
 * Save the categories. With `from` and `to`, the articles of one category move
 * to the other in the same write, so none is left without a section.
 */
async function _saveCats(items, from = null, to = null) {
  try {
    const moved = from === null ? [] : await _catArticles(from);
    // Firestore takes 500 writes at a time; the list itself goes last.
    for (let i = 0; i <= moved.length; i += 400) {
      const batch = writeBatch(_db), part = moved.slice(i, i + 400);
      part.forEach(ref => batch.update(ref, { cat: to }));
      if (i + 400 > moved.length) batch.set(doc(_db, DB.SETTINGS, DB.S.CATS), { items });
      await batch.commit();
    }
    siteChanged();
  } catch (e) {
    _fbWriteFailed('saveCats', e);
    if (e?.code !== 'permission-denied') showToast('تعذّر حفظ الأقسام. تحقق من اتصالك وحاول مرة أخرى');
    return false;
  }
  if (from !== null) newsData.forEach(n => { if (n.cat === from) n.cat = to; });
  catsData = items;
  try {
    localStorage.setItem(STORE.CATS, JSON.stringify(catsData));
    localStorage.setItem(STORE.NEWS, JSON.stringify(newsData));
  } catch (_) { /* silent */ }
  renderCats(); refreshCatDropdowns();
  if (from !== null) renderNewsTable(newsData);
  return true;
}

// Members limited to a category keep their access when it is renamed.
async function _renameCatForMembers(from, to) {
  const limited = editorsData.filter(e => e.uid && Array.isArray(e.allowedCats) && e.allowedCats.includes(from));
  for (const e of limited) {
    const allowedCats = e.allowedCats.map(c => c === from ? to : c);
    try { await updateDoc(doc(_db, 'members', e.uid), { allowedCats }); e.allowedCats = allowedCats; }
    catch (err) { console.warn('[FB] member categories:', err); showToast(`عدّل أقسام العضو «${e.name}» من صفحة المستخدمين`); }
  }
}

/** The category typed in the form, or null (with a message) when it is not usable. */
function _catFromForm(id) {
  const name = document.getElementById('c-name').value.trim();
  if (!name) { showToast('أدخل اسم القسم'); return null; }
  if (['الكل', 'اليوم'].includes(name) || catsData.some(c => c.id !== id && c.name === name)) {
    showToast('هذا الاسم مستخدم. اختر اسماً آخر'); return null;
  }
  // The short name is part of the section's address: /section/ai
  const slug = (document.getElementById('c-slug').value || name).trim().replace(/[\s/?#%]+/g, '-');
  if (catsData.some(c => c.id !== id && c.slug === slug)) { showToast('الرابط المختصر مستخدم في قسم آخر'); return null; }
  return {
    name, slug,
    photo: document.getElementById('c-photo').value,
    icon:  document.getElementById('c-icon').value || '📁',
    color: _selColor,
    desc:  document.getElementById('c-desc').value,
  };
}

async function saveCat() {
  const c = _catFromForm(null);
  if (!c || !await _saveCats([...catsData, { id: Date.now(), ...c, inMenu: true }])) return;
  closeModal('cat-modal'); resetCatModal();
  showToast('تم إضافة القسم إلى القائمة العلوية والفوتر');
}

async function moveCat(id, step) {
  const i = catsData.findIndex(c => c.id === id), j = i + step;
  if (i < 0 || j < 0 || j >= catsData.length) return;
  const items = [...catsData];
  [items[i], items[j]] = [items[j], items[i]];
  if (await _saveCats(items)) showToast('تم حفظ الترتيب');
}

async function setCatInMenu(id, inMenu) {
  const saved = await _saveCats(catsData.map(c => c.id === id ? { ...c, inMenu } : c));
  if (!saved) { renderCats(); return; }
  showToast(inMenu ? 'القسم ظاهر في القائمة العلوية' : 'القسم مخفي من القائمة العلوية');
}

async function askDeleteCat(id) {
  const c = catsData.find(x => x.id === id);
  if (!c) return;
  if (catsData.length < 2) { showToast('يجب أن يبقى قسم واحد على الأقل'); return; }
  let count;
  try { count = (await _catArticles(c.name)).length; }
  catch (_) { showToast('تعذّر الاتصال. حاول مرة أخرى'); return; }
  if (count && !_hasPerm('edit_any_article')) { showToast('في هذا القسم أخبار، ونقلها يحتاج صلاحية تعديل كل الأخبار'); return; }
  askDelete('cat', id, c.name);
  if (!count) return;
  document.getElementById('del-msg').textContent = `في قسم «${c.name}» أخبار عددها ${count}. اختر القسم الذي تنتقل إليه، ثم يُحذف القسم.`;
  document.getElementById('del-move').hidden = false;
  document.getElementById('del-move-to').innerHTML = catsData.filter(x => x.id !== id)
    .map(x => `<option value="${escHtml(x.name)}">${escHtml(x.name)}</option>`).join('');
}

async function _deleteCat(id) {
  const c = catsData.find(x => x.id === id);
  if (!c) return;
  const moving = !document.getElementById('del-move').hidden;
  const to = document.getElementById('del-move-to').value;
  const items = catsData.filter(x => x.id !== id);
  if (!(moving ? await _saveCats(items, c.name, to) : await _saveCats(items))) return;
  showToast(moving ? `تم حذف القسم ونقل أخباره إلى «${to}»` : 'تم حذف القسم');
}

function refreshCatDropdowns() {
  // Update category dropdowns in news modal + filter
  const catSelectors = ['n-cat', 'n-cat'];
  const allCatNames = catsData.map(c => c.name);
  document.querySelectorAll('select#n-cat, select.filter-select').forEach(sel => {
    if (sel.id === 'n-cat') {
      const cur = sel.value;
      sel.innerHTML = '<option value="">اختر القسم</option>' +
        allCatNames.map(n => `<option${escHtml(cur===n?' selected':'')}>${escHtml(n)}</option>`).join('');
    } else if (sel.options[1] && allCatNames.includes(sel.options[1].text)) {
      // Category filter select - rebuild
      const cur = sel.value;
      if (!sel.classList.contains('no-cat-update')) {
        // Only update first filter-select (categories), not status one
        sel.innerHTML = '<option value="">كل الأقسام</option>' +
          allCatNames.map(n => `<option${escHtml(cur===n?' selected':'')}>${escHtml(n)}</option>`).join('');
        sel.classList.add('no-cat-update'); // prevent double update
      }
    }
  });
}

function editCat(id) {
  const c = catsData.find(x=>x.id===id); if(!c) return;
  document.getElementById('c-name').value  = c.name;
  document.getElementById('c-slug').value  = c.slug;
  document.getElementById('c-icon').value  = c.icon;
  document.getElementById('c-desc').value  = c.desc||'';
  setCatPhoto(c.photo || '');
  _selColor = c.color;
  document.querySelector('#cat-modal .modal-title').textContent = 'تعديل القسم';
  const btn = document.querySelector('#cat-modal .modal-foot .btn-primary');
  btn.textContent = 'حفظ التعديلات';
  btn.onclick = () => doEditCat(id);
  openModal('cat-modal');
}
async function doEditCat(id) {
  const old = catsData.find(c => c.id === id), c = _catFromForm(id);
  if (!old || !c) return;
  const renamed = c.name !== old.name;
  if (renamed && _catCount(old.name) && !_hasPerm('edit_any_article')) {
    showToast('تغيير الاسم يعدّل أخبار القسم، ويحتاج صلاحية تعديل كل الأخبار'); return;
  }
  const items = catsData.map(x => x.id === id ? { ...x, ...c } : x);
  if (!(renamed ? await _saveCats(items, old.name, c.name) : await _saveCats(items))) return;
  if (renamed) await _renameCatForMembers(old.name, c.name);
  closeModal('cat-modal'); resetCatModal();
  showToast(renamed ? 'تم تغيير اسم القسم في الموقع وفي كل أخباره' : 'تم تحديث القسم');
}
function resetCatModal() {
  ['c-name','c-slug','c-icon','c-desc'].forEach(id => { const el=document.getElementById(id); if(el) el.value=''; });
  setCatPhoto('');
  document.querySelector('#cat-modal .modal-title').textContent = 'إضافة قسم جديد';
  const btn = document.querySelector('#cat-modal .modal-foot .btn-primary');
  btn.textContent = 'إضافة القسم'; btn.onclick = saveCat;
}
function selectColor(el, color) {
  document.querySelectorAll('.color-opt').forEach(e => e.style.borderColor='transparent');
  el.style.borderColor = 'white';
  _selColor = color;
  document.getElementById('c-color').value = color;
}

// ─── LATEST TICKER ────────────────────────────────────────────
function renderLatest() {
  const container = document.getElementById('latest-list');
  if (!container) return;
  const sorted = [...latestData].sort((a, b) => Number(b.id) - Number(a.id));
  const active  = sorted.filter(l => l.status === 'نشط');
  document.getElementById('latest-count').textContent = `${latestData.length} نص — ${active.length} نشط`;
  if (!sorted.length) {
    container.innerHTML = '<div style="padding:28px;text-align:center;color:var(--text-dim);font-size:13px">لا توجد نصوص بعد</div>';
    return;
  }
  const B = 'display:inline-flex;align-items:center;border-radius:var(--radius);cursor:pointer;font-family:inherit;font-size:13px;padding:3px 10px;border:1px solid;background:none;transition:.15s;';
  container.innerHTML = sorted.map(l => {
    const on  = l.status === 'نشط';
    const dot = `<span style="width:8px;height:8px;border-radius:50%;background:${escHtml(on ? 'var(--green)' : 'var(--text-dim)')};flex-shrink:0;display:inline-block"></span>`;
    const togStyle = on ? `color:var(--red);border-color:color-mix(in srgb,var(--red) 35%,transparent);${B}` : `color:var(--green);border-color:color-mix(in srgb,var(--green) 35%,transparent);${B}`;
    return `<div style="display:flex;align-items:center;gap:8px;padding:7px 12px;border-bottom:1px solid var(--border-dim)">
      ${dot}
      <span style="flex:1;font-size:13px;color:var(--text);overflow:hidden;white-space:nowrap;text-overflow:ellipsis" title="${escHtml(l.text)}">${escHtml(l.text)}</span>
      <div style="display:flex;gap:4px;flex-shrink:0">
        <button style="${escHtml(togStyle)}" onmousedown="return false;" onclick="toggleLatest(${toNum(l.id)})" title="${escHtml(on ? 'إيقاف' : 'تفعيل')}">${escHtml(on ? '⏸' : '▶')}</button>
        <button style="color:var(--text-muted);border-color:var(--border-dim);${escHtml(B)}" onmousedown="return false;" onclick="editLatest(${toNum(l.id)})" title="تعديل">✏️</button>
        <button style="color:var(--red);border-color:color-mix(in srgb,var(--red) 30%,transparent);${escHtml(B)}" onmousedown="return false;" onclick="askDelete('latest',${toNum(l.id)},'النص')" title="حذف">🗑</button>
      </div>
    </div>`;
  }).join('');
}

function toggleLatest(id) {
  const l = latestData.find(x=>x.id===id); if(!l) return;
  l.status = l.status==='نشط'?'متوقف':'نشط';
  renderLatest(); saveAll(); renderNewsTable(newsData);
  showToast(l.status==='نشط'?'تم التفعيل':'تم الإيقاف');
}
function editLatest(id) {
  const l = latestData.find(x=>x.id===id); if(!l) return;
  document.getElementById('l-edit-id').value = id;
  document.getElementById('l-text').value    = l.text;
  document.getElementById('l-status').value  = l.status;
  document.querySelector('#latest-modal .modal-title').textContent = 'تعديل نص الشريط';
  openModal('latest-modal');
}
function saveLatest() {
  const text = document.getElementById('l-text').value.trim();
  if (!text) { showToast('أدخل نص الخبر'); return; }
  const eid = document.getElementById('l-edit-id').value;
  if (eid) {
    const idx = latestData.findIndex(l=>l.id==eid);
    if (idx!==-1) { latestData[idx].text=text; latestData[idx].status=document.getElementById('l-status').value; }
    showToast('تم التحديث');
  } else {
    latestData.unshift({id:Date.now(), text, status:document.getElementById('l-status').value});
    showToast('تم الإضافة');
  }
  renderLatest(); saveAll(); renderNewsTable(newsData);
  closeModal('latest-modal');
  document.getElementById('l-text').value='';
  document.getElementById('l-edit-id').value='';
  document.querySelector('#latest-modal .modal-title').textContent='📰 إضافة نص لشريط أبرز العناوين';
}
function removeFromLatestByTitle(newsId) {
  const n = newsData.find(x=>x.id===newsId); if(!n) return;
  latestData = latestData.filter(l => l.text !== n.title);
  renderLatest(); renderNewsTable(newsData); saveAll();
  showToast('تم إزالة الخبر من شريط أبرز العناوين');
}

function removeFromBreakingByTitle(newsId) {
  const n = newsData.find(x=>x.id===newsId); if(!n) return;
  breakingData = breakingData.filter(b => b.text !== n.title);
  renderBreaking(); renderNewsTable(newsData); saveAll();
  showToast('تم إزالة الخبر من الشريط العاجل');
}

function addToBreakingById(id) {
  const l = latestData.find(x=>x.id===id); if(!l) return;
  addToBreaking(l.text);
}
function addToLatestById(id) {
  const b = breakingData.find(x=>x.id===id); if(!b) return;
  addToLatest(b.text);
}
function addToLatest(text) {
  if (latestData.find(l=>l.text===text)) { showToast('النص موجود بالفعل'); return; }
  latestData.push({id:Date.now(), text, status:'نشط'});
  renderLatest(); saveAll(); renderNewsTable(newsData);
  showToast('تم الإضافة لشريط أبرز العناوين');
}

// ─── BREAKING NEWS ────────────────────────────────────────────
function renderBreaking() {
  const tb = document.getElementById('breaking-tbody');
  const sortedBreaking = [...breakingData].sort((a, b) => Number(b.id||0) - Number(a.id||0));
  tb.innerHTML = sortedBreaking.map(b => `
    <tr>
      <td class="td-title">${escHtml(b.text)}</td>
      <td><span class="badge ${escHtml(b.active?'badge-published':'badge-draft')}">${escHtml(b.active?'نشط':'في القائمة')}</span></td>
      <td>
        <div class="actions" style="justify-content:flex-start;flex-wrap:nowrap;gap:4px">
          <button class="${escHtml(b.active?'btn-del':'btn-view')}"
            style="font-size:12px;padding:4px 8px;${escHtml(b.active?'background:color-mix(in srgb,var(--red) 10%,transparent);color:var(--red);border-color:color-mix(in srgb,var(--red) 30%,transparent)':'background:color-mix(in srgb,var(--green) 10%,transparent);color:var(--green);border-color:color-mix(in srgb,var(--green) 30%,transparent)')}"
            onclick="toggleBreakingItem(${toNum(b.id)})">${escHtml(b.active?'إيقاف':'▶ تفعيل')}</button>
          <button class="btn-edit" style="font-size:12px;padding:4px 8px" onclick="editBreaking(${toNum(b.id)})">تعديل</button>
          <button class="btn-view" style="font-size:12px;padding:4px 8px;background:color-mix(in srgb,var(--brand) 8%,transparent);color:var(--brand);border-color:color-mix(in srgb,var(--brand) 20%,transparent)" onclick="addToLatestById(${toNum(b.id)})">آخر</button>
          <button class="btn-del" style="font-size:12px;padding:4px 8px" onclick="askDelete('breaking',${toNum(b.id)},'الخبر العاجل')">حذف</button>
        </div>
      </td>
    </tr>`).join('') ||
    `<tr><td colspan="3"><div class="empty-state"><div class="icon">⚡</div><p>لا توجد أخبار عاجلة بعد</p></div></td></tr>`;

  const activeB = breakingData.filter(b=>b.active);
  document.getElementById('breaking-preview').textContent =
    activeB.map(b=>b.text).join('  ◆  ') || 'لا توجد أخبار نشطة';

  const isOn = localStorage.getItem('atq_breaking_active') === '1';
  const tog  = document.getElementById('breaking-master-toggle');
  if (tog) tog.checked = isOn;
  document.getElementById('breaking-status-text').textContent = isOn ? 'نشط على الموقع' : 'متوقف';
  const badge = document.getElementById('breaking-nav-badge');
  if (badge) badge.style.display = (isOn && activeB.length>0) ? 'inline' : 'none';
}

function toggleBreakingItem(id) {
  const b = breakingData.find(x=>x.id===id); if(!b) return;
  b.active = !b.active;
  renderBreaking(); saveAll(); renderNewsTable(newsData);
  showToast(b.active?'🔴 تم تفعيل الخبر العاجل':'تم إيقاف الخبر');
}
function editBreaking(id) {
  const b = breakingData.find(x=>x.id===id); if(!b) return;
  document.getElementById('b-edit-id').value = id;
  document.getElementById('b-text').value    = b.text;
  document.querySelector('#breaking-modal .modal-title').textContent = 'تعديل الخبر العاجل';
  openModal('breaking-modal');
}
function saveBreaking() {
  const text = document.getElementById('b-text').value.trim();
  if (!text) { showToast('أدخل نص الخبر'); return; }
  const eid = document.getElementById('b-edit-id').value;
  if (eid) {
    const idx = breakingData.findIndex(b=>b.id==eid);
    if (idx!==-1) breakingData[idx].text = text;
    showToast('تم التحديث');
  } else {
    breakingData.push({id:Date.now(), text, active:false});
    showToast('تم الإضافة');
  }
  renderBreaking(); saveAll(); renderNewsTable(newsData);
  closeModal('breaking-modal');
  document.getElementById('b-text').value='';
  document.getElementById('b-edit-id').value='';
  document.querySelector('#breaking-modal .modal-title').textContent='⚡ إضافة خبر عاجل';
}
function addToBreaking(text) {
  if (breakingData.find(b=>b.text===text)) { showToast('الخبر موجود بالفعل'); return; }
  breakingData.push({id:Date.now(), text, active:true});
  renderBreaking(); saveAll(); renderNewsTable(newsData);
  showToast('تم الإضافة للشريط العاجل');
}

function toggleBreakingMaster() {
  const isOn = document.getElementById('breaking-master-toggle').checked;
  localStorage.setItem('atq_breaking_active', isOn?'1':'0');
  const bStart = isOn ? Date.now() : null;
  if (isOn) localStorage.setItem('atq_breaking_start', String(bStart));
  else      localStorage.removeItem('atq_breaking_start');
  _fbUpdateSite({ breaking_active: isOn, breaking_start: bStart ? String(bStart) : null });
  document.getElementById('breaking-status-text').textContent = isOn ? 'نشط على الموقع' : 'متوقف';
  const activeB = breakingData.filter(b=>b.active);
  const badge = document.getElementById('breaking-nav-badge');
  if (badge) badge.style.display = (isOn && activeB.length>0) ? 'inline' : 'none';
  saveAll();
  showToast(isOn?'🔴 تم تفعيل الشريط العاجل على الموقع':'تم إيقاف الشريط العاجل');
}
function saveDuration() {
  const val  = parseInt(document.getElementById('breaking-duration-val').value) || 5;
  const unit = parseInt(document.getElementById('breaking-duration-unit').value) || 60;
  const secs = val * unit;
  localStorage.setItem('atq_breaking_duration', secs);
  _fbUpdateSite({ breaking_duration: secs });
  const label = unit===3600?'ساعة':unit===60?'دقيقة':'ثانية';
  document.getElementById('breaking-duration-hint').textContent = `سيختفي بعد ${val} ${label} من التفعيل`;
  showToast(`تم حفظ المدة: ${val} ${label}`);
}

// ─── EDITORS ──────────────────────────────────────────────────
// Render the per-editor cats checkbox list inside the editor modal.
// `allowed` is an array of cat names to pre-check; empty = none pre-checked = all allowed.
// ─── ANALYTICS ────────────────────────────────────────────────
function loadAnalytics() {
  const pub      = newsData.filter(n => n.status === 'منشور' || n.status === 'مجدول - تم النشر');
  const drafts   = newsData.filter(n => n.status === 'مسودة');
  const pending  = newsData.filter(n => ['مقدم','قيد المراجعة','يحتاج تعديل'].includes(n.status));
  const scheduled = newsData.filter(n => n.status === 'مجدول');
  const rejected = newsData.filter(n => n.status === 'مرفوض');

  // Unified stat setter — writes to any element by ID
  const _s = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  _s('an-total-news',    newsData.length);
  _s('an-pub-news',      pub.length);
  _s('an-editors',       editorsData.length);
  _s('an-pending-news',  pending.length);
  _s('an-scheduled-news',scheduled.length);
  _s('an-drafts-news',   drafts.length);
  _s('ov-stat-total', newsData.length); _s('ov-stat-published', pub.length); _s('ov-stat-pending', pending.length);
  _s('ov-stat-scheduled', scheduled.length); _s('ov-stat-editors', editorsData.length); _s('ov-stat-drafts', drafts.length);

  // Rebuild recent activity from real news data (last 8 published)
  const recentNews = [...pub].sort((a,b) => Number(b.id||0)-Number(a.id||0)).slice(0, 8);
  const activityEl = document.getElementById('ov-activity-list');
  if (activityEl && recentNews.length) {
    activityEl.innerHTML = recentNews.map(n => `
      <div class="activity-item">
        <div class="activity-dot" style="background:var(--green)"></div>
        <div>
          <div class="activity-text"><strong>${escHtml(n.author||'محرر')}</strong> نشر: ${escHtml(n.title.substring(0,40))}${escHtml(n.title.length>40?'...':'')}</div>
          <div class="activity-time">${escHtml(n.cat)} — ${escHtml(n.date||'—')}</div>
        </div>
      </div>`).join('');
  }

  // Rebuild chart with fresh data
  buildChart();

  // Subscriber count
  _refreshSubscriberCount();

  loadVisitStats();

  // Editors table
  document.getElementById('an-editors-table').innerHTML = editorsData.map(e =>
    `<tr>
      <td><strong>${escHtml(e.name)}</strong><br><span style="font-size:12px;color:var(--text-dim)">${escHtml(e.user||'')}</span></td>
      <td>${pub.filter(n => n.author === e.name || (n.createdBy && n.createdBy === e.user)).length}</td>
      <td><span class="badge ${escHtml(e.role==='مدير'?'badge-admin':e.role==='محرر'?'badge-editor':'badge-writer')}">${escHtml(e.role)}</span></td>
      <td><span style="color:${escHtml(e.active!==false?'var(--green)':'var(--red)')}">${escHtml(e.active!==false?'نشط':'موقوف')}</span></td>
    </tr>`
  ).join('');

  // Cats chart
  const catCounts = {};
  newsData.forEach(n => { catCounts[n.cat] = (catCounts[n.cat]||0) + 1; });
  const total = newsData.length || 1;
  document.getElementById('an-cats-chart').innerHTML = Object.entries(catCounts)
    .sort((a,b) => b[1]-a[1])
    .map(([cat, cnt]) => {
      const pct = Math.round(cnt/total*100);
      return `<div style="flex:1;min-width:160px">
        <div style="font-size:13px;font-weight:600;color:var(--text);margin-bottom:6px">${escHtml(cat)}</div>
        <div style="background:var(--dark-3);border-radius:var(--radius);height:8px;overflow:hidden">
          <div style="height:100%;background:var(--brand);width:${escHtml(pct)}%;border-radius:var(--radius);transition:.5s"></div>
        </div>
        <div style="font-size:12px;color:var(--text-dim);margin-top:4px">${escHtml(cnt)} خبر (${escHtml(pct)}%)</div>
      </div>`;
    }).join('');
}

// Members are created, edited and suspended in rbac.html, which talks to
// Firebase Authentication. These remain only for old onclick handlers.
function _openMembersPage() { window.open('rbac.html', '_blank', 'noopener'); }
function refreshAuthorSelect() {
  const sel = document.getElementById('n-author'); if(!sel) return;
  const cur = sel.value;

  // ── RBAC: writers can only assign their own name ──────────
  const isWriter = !_hasPerm('edit_any_article'); // writers & supervisors without this perm
  if (isWriter && !_review && _curUser && _curUser.name) {
    // Only show the current user's own name — no impersonation allowed
    sel.innerHTML = `<option value="${escHtml(_curUser.name)}">${escHtml(_curUser.name)}</option>`;
    sel.value = _curUser.name;
    sel.disabled = true; // visually locked
    sel.title = 'الكاتب يُعيَّن تلقائياً باسمك';
    return;
  }

  // Editors, admins, managers: members, plus names already credited on articles
  // (editing an article whose author is missing here would blank its author)
  const memberNames = new Set(editorsData.map(e => e.name));
  const otherNames  = [...new Set([_review?.story.author, ...newsData.map(n => n.author)])].filter(a => a && !memberNames.has(a));
  sel.disabled = false;
  sel.title = '';
  sel.innerHTML = '<option value="">اختر المحرر</option>' +
    editorsData.map(e => `<option value="${escHtml(e.name)}">${escHtml(e.name)}${escHtml(e.active === false ? ' (موقوف)' : '')}</option>`).join('') +
    otherNames.map(a => `<option value="${escHtml(a)}">${escHtml(a)}</option>`).join('');
  if (cur) sel.value = cur;
}

// ─── DELETE ───────────────────────────────────────────────────
function askDelete(type, id, label) {
  _delTarget=id; _delType=type;
  document.getElementById('del-move').hidden = true;
  document.getElementById('del-msg').textContent = `سيتم حذف "${label}" نهائياً ولا يمكن التراجع.`;
  openModal('del-modal');
}
function confirmDelete() {
  // ── RBAC security check ────────────────────────────────────
  if (_delType === 'news' && !_hasPerm('delete_articles')) {
    showToast('ليس لديك صلاحية حذف الأخبار');
    closeModal('del-modal');
    return;
  }
  if (_delType === 'cat' && !_hasPerm('manage_cats')) {
    showToast('ليس لديك صلاحية حذف الأقسام');
    closeModal('del-modal');
    return;
  }
  if (_delType === 'editor' && !_hasPerm('manage_users')) {
    showToast('ليس لديك صلاحية إدارة المستخدمين');
    closeModal('del-modal');
    return;
  }
  // Ownership check for news deletion
  if (_delType === 'news') {
    const article = newsData.find(n => n.id === _delTarget);
    if (article && !_canEditArticle(article) && !_hasPerm('delete_articles')) {
      showToast('لا يمكنك حذف مقالات الآخرين');
      closeModal('del-modal');
      return;
    }
    // Audit: log deletion
    if (article) _auditStamp(article, 'delete');
  }
  if (_delType==='news')    { newsData    =newsData.filter(n=>n.id!==_delTarget); renderNewsTable(newsData); _fbDelNews(_delTarget); }
  if (_delType==='cat')     { closeModal('del-modal'); _deleteCat(_delTarget); return; }
  if (_delType==='editor')  { closeModal('del-modal'); _openMembersPage(); return; }
  if (_delType==='latest')  { latestData  =latestData.filter(l=>l.id!==_delTarget); renderLatest(); }
  if (_delType==='breaking'){ breakingData=breakingData.filter(b=>b.id!==_delTarget); renderBreaking(); }
  saveAll(); closeModal('del-modal'); showToast('تم الحذف');
}

// ─── PAGE CONTROLS ────────────────────────────────────────────
function savePageControl(key, value) {
  // Ticker visibility is a separate key (not in atq_site_buttons)
  if (key === 'ticker-on') {
    localStorage.setItem('atq_ticker_visible', value ? '1' : '0');
    _fbUpdateSite({ ticker_visible: value });
    showToast(value ? 'الشريط ظاهر' : 'الشريط مخفي');
    return;
  }
  // All other controls stored in atq_site_buttons object
  const controls = JSON.parse(localStorage.getItem('atq_site_buttons') || '{}');
  const idMap = {
    'search':      'search-box',
    'theme':       'theme-btn',
    'subscribe':   'subscribe-btn',
    'newsletter':  'site-newsletter',
    'hero':        'site-hero',
    'scrolltop':   'scroll-top',
    'cats':        'cats-strip',
    'ticker-bar':  'site-ticker',
    'footer':      'site-footer',
    'breaking-bar':'breaking-bar-wrap',
  };
  const siteId = idMap[key];
  if (siteId) {
    controls[siteId] = value;
    localStorage.setItem('atq_site_buttons', JSON.stringify(controls));
  }
  if (key === 'force-theme') {
    controls['force-theme'] = value;
    localStorage.setItem('atq_site_buttons', JSON.stringify(controls));
  }
  _fbUpdateSite({ site_buttons: controls });
  showToast(value ? 'تم التفعيل' : 'تم الإيقاف');
}

// ── The lists beside «المزيد من الأخبار» ──────────────────────────
initComments({ story: id => newsData.find(n => String(n.id) === String(id)), toast: showToast, allowed: () => _hasPerm('manage_comments') });
initSubmissions({
  can: _hasPerm, cats: _currentAllowedCats, toast: showToast,
  newsRef: _newsDoc,
  review: (fields, save) => {
    const ts = fields.createdAt;
    const story = { ...fields, id: Date.now(), date: new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' }), views: '٠', priority: 'عادي', tags: [],
      status: _getAllowedStatuses().includes('منشور') && _hasPerm('publish_articles') ? 'منشور' : 'معتمد', audit: [{ action: 'submit', who: fields.author, role: 'قارئ', ts }] };
    _openEditor(story, { story, save });
  },
  changed: () => { _updateApprovalBadge(); if (document.getElementById('page-approval-queue').classList.contains('active')) renderApprovalQueue(); },
});
initImport({
  apiKey: () => _getActiveApiKey() || '', toast: showToast,
  cats: () => catsData.map(c => c.name).filter(Boolean),
  openDraft: story => {
    if (!_hasPerm('add_articles')) { showToast('ليس لديك صلاحية إضافة الأخبار'); return false; }
    const n = { ...story, id: Date.now(), author: 'فريق التحرير', date: new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' }), views: '٠', status: 'مسودة', priority: 'عادي', thumbnail: '', imported: true };
    _auditStamp(n, 'create'); newsData.unshift(n); _fbSetNews(n);
    showNewsSubTab('main'); renderNewsTable(newsData); editNews(n.id);
    return true;
  },
});
initVisitStats({ news: () => newsData, allowed: () => _hasPerm('view_analytics') });
initSideLists({
  read: () => _siteSettingsCache,
  save: list => _fbUpdateSite({ side_lists: list }),
  cats: () => catsData.map(c => c.name).filter(Boolean),
  news: () => newsData.filter(n => n.status === 'منشور' || n.status === 'مجدول - تم النشر' || (n.status === 'مجدول' && new Date(n.scheduledAt || NaN) <= Date.now())),
  views: () => readCounts(),
});
initSections({
  cats: () => catsData.map(c => c.name).filter(Boolean),
  news: () => newsData.filter(n => n.status === 'منشور'),
  views: () => readCounts(),
});

// ── The site's theme colour ('' = the default petrol) ─────────────
const THEME_COLORS = [
  ['', 'بترولي (الافتراضي)', '#063B3F'], ['#1d4289', 'أزرق'], ['#312e81', 'نيلي'], ['#5b2a6e', 'بنفسجي'],
  ['#8a1c3b', 'عنابي'], ['#8c3a12', 'نحاسي'], ['#1e5631', 'أخضر'], ['#334155', 'رمادي'],
];
function renderThemeColors() {
  const box = document.getElementById('theme-color-swatches'); if (!box) return;
  const now = window.siteTheme.color;
  box.innerHTML = THEME_COLORS.map(([hex, name, shown]) => `<button type="button" class="theme-swatch" aria-pressed="${hex === now}" title="${name}" aria-label="${name}" style="--swatch:${shown || hex}" onclick="previewThemeColor('${hex}')"></button>`).join('');
  document.getElementById('theme-color-pick').value = now || THEME_COLORS[0][2].toLowerCase();
  document.getElementById('theme-color-name').textContent = THEME_COLORS.find(([hex]) => hex === now)?.[1] || now;
  const mode = _siteSettingsCache?.site_buttons?.['force-theme'] || 'light';
  for (const m of ['light', 'dark']) document.getElementById(`theme-${m}-btn`).setAttribute('aria-pressed', String(m === mode));
  const saved = _siteSettingsCache?.theme_color || '', changed = now !== saved;
  document.getElementById('theme-color-save').disabled = !changed;
  document.getElementById('theme-color-note').textContent = changed ? 'هذه معاينة في لوحة التحكم فقط. اضغط «حفظ» ليظهر اللون على الموقع.' : 'هذا هو اللون الظاهر على الموقع الآن.';
}
/** Shown in the panel only, until it is saved. */
window.previewThemeColor = hex => { window.siteTheme.apply(hex, false); renderThemeColors(); };
window.saveThemeColor = () => {
  const hex = window.siteTheme.color;
  _fbUpdateSite({ theme_color: hex });
  try { hex ? localStorage.setItem('atq_theme_color', hex) : localStorage.removeItem('atq_theme_color'); } catch (_) { /* private mode */ }
  renderThemeColors();
  showToast('تم حفظ لون الموقع');
};

function updateTickerSpeed(val) {
  // Slider 1=slowest(200s) → 100=fastest(10s), linear interpolation
  const v = parseInt(val) || 35;
  const actual = Math.round(210 - 2 * v); // val=1→208, val=100→10
  _fbUpdateSite({ ticker_speed: actual });
  const lbl = document.getElementById('speed-label');
  if (lbl) lbl.textContent = actual + 'ث';
  localStorage.setItem('atq_ticker_speed', actual);
  showToast('سرعة الشريط: ' + actual + ' ثانية');
}

function saveSiteAppearance() {
  const sub       = document.getElementById('ctrl-subscribe-text')?.value;
  const sectTitle = document.getElementById('ctrl-section-title')?.value;
  const nlTitle   = document.getElementById('ctrl-newsletter-title')?.value;
  const nlSub     = document.getElementById('ctrl-newsletter-sub')?.value;
  if (sub)   localStorage.setItem('atq_subscribe_text', sub);
  const updates = {};
  if (sub)       updates.subscribe_text   = sub;
  if (sectTitle) updates.section_title    = sectTitle;
  if (nlTitle)   updates.newsletter_title = nlTitle;
  if (nlSub)     updates.newsletter_sub   = nlSub;
  if (Object.keys(updates).length) _fbUpdateSite(updates);
  showToast('تم حفظ المظهر');
}


function setSiteTheme(theme) {
  localStorage.setItem('atq_theme', theme);
  const ctrl = JSON.parse(localStorage.getItem('atq_site_buttons') || '{}');
  ctrl['force-theme'] = theme;
  localStorage.setItem('atq_site_buttons', JSON.stringify(ctrl));
  _fbUpdateSite({ site_buttons: ctrl });
  renderThemeColors();
  showToast(theme === 'light' ? 'السمة الفاتحة مفعّلة' : 'السمة الداكنة مفعّلة');
}

function loadPageControls() {
  const controls = JSON.parse(localStorage.getItem('atq_site_buttons')||'{}');
  const map = {
    'ctrl-search':    'search-box',
    'ctrl-theme':     'theme-btn',
    'ctrl-subscribe': 'subscribe-btn',
    'ctrl-newsletter':'site-newsletter',
    'ctrl-hero':      'site-hero',
    'ctrl-scrolltop': 'scroll-top',
    'ctrl-cats':      'cats-strip',
  };
  Object.entries(map).forEach(([ctrlId, siteId]) => {
    const el = document.getElementById(ctrlId);
    if (el) el.checked = controls[siteId] !== false;
  });
  const speed = localStorage.getItem('atq_ticker_speed') || '20';
  const spEl  = document.getElementById('ctrl-ticker-speed');
  const spLbl = document.getElementById('speed-label');
  if (spEl)  spEl.value = Math.round((210 - parseInt(speed)) / 2); // invert back
  if (spLbl) spLbl.textContent = speed + 'ث';
  const tickOn = document.getElementById('ctrl-ticker-on');
  if (tickOn) tickOn.checked = localStorage.getItem('atq_ticker_visible') !== '0';
  // Breaking toggle is on the breaking news page, not here
  // New controls
  ['ctrl-ticker-bar','ctrl-footer','ctrl-breaking-bar-ctrl'].forEach(ctrlId => {
    const key = { 'ctrl-ticker-bar':'site-ticker', 'ctrl-footer':'site-footer', 'ctrl-breaking-bar-ctrl':'breaking-bar-wrap' }[ctrlId];
    const el = document.getElementById(ctrlId);
    if (el && key) el.checked = controls[key] !== false;
  });
  // Site appearance inputs
  // Footer / site settings cache — must be declared FIRST
  const footerData = _siteSettingsCache || {};

  const subEl   = document.getElementById('ctrl-subscribe-text');
  if (subEl)   subEl.value   = localStorage.getItem('atq_subscribe_text') || 'النشرة البريدية';
  const sectEl = document.getElementById('ctrl-section-title');
  const nlTEl  = document.getElementById('ctrl-newsletter-title');
  const nlSEl  = document.getElementById('ctrl-newsletter-sub');
  if (sectEl) sectEl.value = footerData.section_title    || '';
  if (nlTEl)  nlTEl.value  = footerData.newsletter_title || '';
  if (nlSEl)  nlSEl.value  = footerData.newsletter_sub   || '';

  // Footer fields — load from cache or localStorage
  const fd = document.getElementById('ctrl-footer-desc');
  const fc = document.getElementById('ctrl-footer-copy');
  if (fd)  fd.value  = footerData.footer_desc      || localStorage.getItem('atq_footer_desc')      || '';
  if (fc)  fc.value  = footerData.footer_copy      || localStorage.getItem('atq_footer_copy')      || '© ٢٠٢٥ العلوم والتقنية · جميع الحقوق محفوظة';
  // Load ad banners
  loadAdBanners();
  // Render social media manager
  renderSocialMedia();
  // Render nav menu editor
  renderNavMenuEditor();
  // Load article interaction toggles
  loadInteractionToggles();
}

// ─── LOGIN SCREEN CUSTOMIZATION ───────────────────────────────────
const _LOGIN_DEFAULTS = {
  brand:      'العلوم والتقنية',
  title:      'تسجيل الدخول إلى لوحة التحكم',
  userLabel:  'البريد الإلكتروني',
  passLabel:  'كلمة المرور',
  button:     'دخول إلى لوحة التحكم',
  error:      'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  hint:       ''
};

// Wording saved before sign-in moved to email. Swapped for the new defaults,
// and any saved hint that shows a login is dropped.
const _OLD_LOGIN_TEXT = {
  userLabel: 'اسم المستخدم',
  error:     'اسم المستخدم أو كلمة المرور غير صحيحة',
};
function _cleanLoginScreen(saved) {
  const s = { ...(saved || {}) };
  if (s.userLabel === _OLD_LOGIN_TEXT.userLabel) s.userLabel = _LOGIN_DEFAULTS.userLabel;
  if (s.error === _OLD_LOGIN_TEXT.error)         s.error     = _LOGIN_DEFAULTS.error;
  if (/admin\s*\/\s*\S+/i.test(s.hint || ''))    s.hint      = '';
  return s;
}

function loadLoginScreenControls() {
  const s = _cleanLoginScreen(_siteSettingsCache?.login_screen);
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  set('ctrl-login-brand',      s.brand      || _LOGIN_DEFAULTS.brand);
  set('ctrl-login-title',      s.title      || _LOGIN_DEFAULTS.title);
  set('ctrl-login-user-label', s.userLabel  || _LOGIN_DEFAULTS.userLabel);
  set('ctrl-login-pass-label', s.passLabel  || _LOGIN_DEFAULTS.passLabel);
  set('ctrl-login-button',     s.button     || _LOGIN_DEFAULTS.button);
  set('ctrl-login-error',      s.error      || _LOGIN_DEFAULTS.error);
  set('ctrl-login-hint',       s.hint !== undefined ? s.hint : _LOGIN_DEFAULTS.hint);
}

function saveLoginScreen() {
  const get = id => (document.getElementById(id)?.value || '');
  const payload = {
    brand:     get('ctrl-login-brand')      || _LOGIN_DEFAULTS.brand,
    title:     get('ctrl-login-title')      || _LOGIN_DEFAULTS.title,
    userLabel: get('ctrl-login-user-label') || _LOGIN_DEFAULTS.userLabel,
    passLabel: get('ctrl-login-pass-label') || _LOGIN_DEFAULTS.passLabel,
    button:    get('ctrl-login-button')     || _LOGIN_DEFAULTS.button,
    error:     get('ctrl-login-error')      || _LOGIN_DEFAULTS.error,
    hint:      get('ctrl-login-hint'),  // empty allowed → hides hint
  };
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.login_screen = payload;
  _fbUpdateSite({ login_screen: payload });
  // Debounced toast
  if (!window._loginScrToast) window._loginScrToast = null;
  clearTimeout(window._loginScrToast);
  window._loginScrToast = setTimeout(() => showToast('تم حفظ شاشة تسجيل الدخول'), 900);
}

// Apply the stored login-screen content BEFORE any login attempt
// (runs at startup when _siteSettingsCache is first populated by Firebase).
function applyLoginScreenFromCache() {
  const s = _cleanLoginScreen(_siteSettingsCache?.login_screen);
  const setText = (id, txt) => { const el = document.getElementById(id); if (el && txt) el.textContent = txt; };
  setText('login-logo-text',   s.brand);
  setText('login-title-text',  s.title);
  setText('login-user-label',  s.userLabel);
  setText('login-pass-label',  s.passLabel);
  setText('login-button-text', s.button);
  const hintEl = document.getElementById('login-hint-text');
  if (hintEl) {
    if (!s.hint) { hintEl.style.display = 'none'; }
    else { hintEl.textContent = s.hint; hintEl.style.display = ''; }
  }
}

function saveFooterSettings() {
  const desc      = document.getElementById('ctrl-footer-desc')?.value      || '';
  const copy      = document.getElementById('ctrl-footer-copy')?.value      || '';

  // Cache locally
  localStorage.setItem('atq_footer_desc',      desc);
  localStorage.setItem('atq_footer_copy',       copy);

  // Push to Firebase so index.html picks it up instantly
  _fbUpdateSite({ footer_desc: desc, footer_copy: copy });

  showToast('تم حفظ إعدادات الفوتر');
}

// ─── API KEY MANAGEMENT ────────────────────────────────────────
function _getApiKeys() {
  try { return JSON.parse(localStorage.getItem('atq_api_keys')) || []; }
  catch(_) { return []; }
}
function _saveApiKeys(keys) { localStorage.setItem('atq_api_keys', JSON.stringify(keys)); }
function _getActiveApiKey() {
  const keys = _getApiKeys();
  const active = keys.find(k => k.active && k.key);
  return active ? active.key : '';
}

function renderApiKeysList() {
  const keys = _getApiKeys();
  const list = document.getElementById('api-keys-list');
  if (!list) return;
  if (!keys.length) {
    list.innerHTML = '<div style="font-size:12px;color:var(--text-dim);padding:8px 0">لا توجد مفاتيح مضافة</div>';
    _updateApiStatus();
    return;
  }
  list.innerHTML = keys.map((k, i) => `
    <div style="display:flex;gap:8px;align-items:center;background:var(--dark-3);border-radius:var(--radius);padding:10px 12px">
      <div style="flex:1">
        <div style="font-size:12px;color:var(--text-dim);margin-bottom:4px">${escHtml(k.label || 'Anthropic API')} ${k.active?'<span style=color:var(--green)>● نشط</span>':''}</div>
        <input type="password" value="${escHtml(k.key)}" onchange="updateApiKey(${toNum(i)},'key',this.value)"
          style="background:none;border:none;outline:none;color:var(--text);font-family:monospace;font-size:12px;width:100%;border-bottom:1px solid var(--border-dim);padding-bottom:2px">
      </div>
      <input type="text" value="${escHtml(k.label||'')}" placeholder="اسم المفتاح" onchange="updateApiKey(${toNum(i)},'label',this.value)"
        style="width:100px;background:var(--dark-4);border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;font-family:inherit;font-size:12px;color:var(--text);outline:none">
      <label class="toggle-switch" style="flex-shrink:0"><input type="checkbox" ${escHtml(k.active?'checked':'')} onchange="setActiveApiKey(${toNum(i)},this.checked)"><span class="toggle-slider"></span></label>
      <button onclick="deleteApiKey(${toNum(i)})" style="background:none;border:none;color:var(--red);cursor:pointer;font-size:16px;padding:0 4px" title="حذف">×</button>
    </div>`).join('');
  _updateApiStatus();
}

function addApiKeyRow() {
  const keys = _getApiKeys();
  keys.push({key:'', label:'Anthropic API', active: keys.length === 0});
  _saveApiKeys(keys);
  renderApiKeysList();
}
function deleteApiKey(i) {
  const keys = _getApiKeys();
  keys.splice(i, 1);
  _saveApiKeys(keys);
  renderApiKeysList();
}
function updateApiKey(i, field, val) {
  const keys = _getApiKeys();
  if (keys[i]) keys[i][field] = val;
  _saveApiKeys(keys);
  _updateApiStatus();
}
function setActiveApiKey(i, active) {
  const keys = _getApiKeys();
  keys.forEach((k,j) => k.active = (j === i && active));
  _saveApiKeys(keys);
  renderApiKeysList();
}
function toggleApiKeysPanel() {
  const panel = document.getElementById('api-keys-panel');
  if (!panel) return;
  const open = panel.style.display !== 'none';
  panel.style.display = open ? 'none' : 'block';
  if (!open) renderApiKeysList();
  const btn = document.getElementById('api-keys-toggle');
  if (btn) btn.textContent = open ? 'إدارة المفاتيح' : 'إغلاق';
}
function _updateApiStatus() {
  const active = _getActiveApiKey();
  const ind = document.getElementById('api-status-indicator');
  const txt = document.getElementById('api-status-text');
  if (ind) ind.style.background = active ? 'var(--green)' : 'var(--text-dim)';
  if (txt) txt.textContent = active ? `مفتاح API نشط (${active.substring(0,10)}...)` : 'لم يتم تعيين مفتاح API بعد — الاستيراد غير متاح';
}
// ─── DYNAMIC SOCIAL MEDIA MANAGER ────────────────────────────────
function _getSocialMedia() {
  const SOCIAL_DEFAULTS = [
    {name:'تويتر/X',  icon:'𝕏',  url:''},
    {name:'لينكدإن',  icon:'in', url:''},
    {name:'يوتيوب',   icon:'▶',  url:''},
    {name:'إنستغرام', icon:'📷', url:''},
    {name:'فيسبوك',   icon:'f',  url:''},
    {name:'تيك توك',  icon:'♪',  url:''},
  ];
  const saved = _siteSettingsCache && _siteSettingsCache.social_media;
  if (!saved || !saved.length) return SOCIAL_DEFAULTS;
  // Merge: ensure new defaults (Facebook, TikTok) always present
  const savedNames = new Set(saved.map(s => s.name));
  const missing = SOCIAL_DEFAULTS.filter(d => !savedNames.has(d.name));
  return [...saved, ...missing];
}

function renderSocialMedia() {
  const list = document.getElementById('social-media-list');
  if (!list) return;
  const socials = _getSocialMedia();
  list.innerHTML = socials.map((s,i) => `
    <div style="display:flex;gap:8px;align-items:center;background:var(--dark-3);border-radius:var(--radius);padding:8px 10px">
      <input type="text" value="${escHtml(s.icon||'')}" oninput="updateSocialMedia(${toNum(i)},'icon',this.value)"
        style="width:40px;text-align:center;background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px;font-size:14px;color:var(--text);outline:none" placeholder="أيقونة">
      <input type="text" value="${escHtml(s.name||'')}" oninput="updateSocialMedia(${toNum(i)},'name',this.value)"
        style="width:90px;background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;font-size:12px;color:var(--text);font-family:inherit;outline:none" placeholder="الاسم">
      <input type="text" value="${escHtml(s.url||'')}" oninput="updateSocialMedia(${toNum(i)},'url',this.value)"
        style="flex:1;background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;font-size:12px;color:var(--text);font-family:inherit;outline:none" placeholder="https://...">
      <button onclick="deleteSocialMedia(${toNum(i)})" style="background:none;border:none;color:var(--red);cursor:pointer;font-size:16px;padding:0 4px">×</button>
    </div>`).join('') || '<div style="font-size:12px;color:var(--text-dim);padding:8px">لا توجد حسابات. أضف بالزر أعلاه.</div>';
}

function addSocialMedia() {
  const socials = _getSocialMedia();
  socials.push({name:'', icon:'🔗', url:''});
  _siteSettingsCache.social_media = socials;
  renderSocialMedia();
  _saveSocialMedia(socials);
}
function deleteSocialMedia(i) {
  const socials = _getSocialMedia();
  socials.splice(i,1);
  _siteSettingsCache.social_media = socials;
  renderSocialMedia();
  _saveSocialMedia(socials);
}
function updateSocialMedia(i, field, val) {
  const socials = _getSocialMedia();
  if (socials[i]) socials[i][field] = val;
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.social_media = [...socials];
  // Debounce: wait 800ms after last keystroke before saving
  clearTimeout(window._socTimer);
  window._socTimer = setTimeout(() => {
    _saveSocialMedia(socials);
    renderSocialMedia();
  }, 800);
}
function _saveSocialMedia(socials) {
  _fbUpdateSite({ social_media: socials });
  showToast('تم حفظ حسابات التواصل');
}

// ─── DISABLE/ENABLE ALL COMMENTS ─────────────────────────────────
// ─── STATS BAR ────────────────────────────────────────────────────
// ─── NAV MENU EDITOR ──────────────────────────────────────────────
const _defaultNavItems = [{ label:'الرئيسية', cat:'الكل', type:'home' }];

// Sections are managed on the categories page; older saved menus still list them.
function _getNavItems() {
  return (_siteSettingsCache?.nav_menu || _defaultNavItems).filter(l => l.type !== 'cat');
}

function renderNavMenuEditor() {
  const items = _getNavItems();
  const html = items.map((item, i) => `
    <div style="display:flex;gap:8px;align-items:center;background:var(--dark-3);border-radius:var(--radius);padding:8px 10px">
      <span style="font-size:12px;color:var(--text-dim);min-width:20px;text-align:center">${escHtml(i+1)}</span>
      <input type="text" value="${escHtml(item.label||'')}" onchange="updateNavItem(${toNum(i)},'label',this.value)"
        style="flex:1;background:none;border:none;border-bottom:1px solid var(--border-dim);padding:4px 6px;font-family:inherit;font-size:13px;color:var(--text);outline:none" placeholder="اسم الرابط">
      <select onchange="updateNavItem(${toNum(i)},'type',this.value)"
        style="background:var(--dark-4);border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 6px;font-family:inherit;font-size:12px;color:var(--text);outline:none">
        <option value="home" ${escHtml(item.type==='home'?'selected':'')}>الرئيسية</option>
        <option value="url"  ${escHtml(item.type==='url'?'selected':'')}>رابط خارجي</option>
        <option value="allnews" ${escHtml(item.type==='allnews'?'selected':'')}>كل الأخبار</option>
      </select>
      <input type="text" value="${escHtml(item.cat||item.url||'')}" onchange="updateNavItem(${toNum(i)},'cat',this.value)"
        style="width:130px;background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;font-family:inherit;font-size:12px;color:var(--text);outline:none" placeholder="https://" ${item.type==='url'?'':'hidden'}>
      <button onclick="deleteNavItem(${toNum(i)})" style="background:none;border:none;color:var(--red);cursor:pointer;font-size:16px;padding:0 4px">×</button>
    </div>`).join('') || '<div style="color:var(--text-dim);font-size:13px;padding:8px">لا توجد روابط — أضف بالزر أعلاه.</div>';
  // Render into both legacy and new identity-page containers
  const editor = document.getElementById('nav-menu-editor');
  if (editor) editor.innerHTML = html;
  const idNav = document.getElementById('id-nav-menu-list');
  if (idNav) idNav.innerHTML = html;
}
// Alias used when the identity page opens
function addNavMenuItem() {
  const items = _getNavItems();
  items.push({label:'رابط جديد', cat:'', type:'url'});
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.nav_menu = items;
  renderNavMenuEditor();
}
function deleteNavItem(i) {
  const items = _getNavItems();
  items.splice(i,1);
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.nav_menu = items;
  renderNavMenuEditor();
}
function updateNavItem(i, field, val) {
  const items = _getNavItems();
  if (items[i]) items[i][field] = val;
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.nav_menu = items;
  if (field === 'type') renderNavMenuEditor(); // only outside links need an address
}
function saveNavMenu() {
  const items = _getNavItems();
  _fbUpdateSite({ nav_menu: items });
  showToast('تم حفظ القائمة — ستظهر على الموقع فوراً');
}
function resetNavMenu() {
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.nav_menu = _defaultNavItems.map(l => ({ ...l }));
  _fbUpdateSite({ nav_menu: _defaultNavItems });
  renderNavMenuEditor();
  showToast('تم إعادة ضبط القائمة');
}


// ─── IDENTITY SETTINGS (logo + brand name) ─────────────────────────
const _IDENTITY_DEFAULTS = { logoIcon: 'ت', brandName: 'العلوم والتقنية', logoImage: '/assets/img/logo.svg' };

function loadIdentitySettings() {
  const id = (_siteSettingsCache && _siteSettingsCache.identity) || {};
  const iconEl  = document.getElementById('id-logo-icon');
  const brandEl = document.getElementById('id-brand-name');
  const imgEl   = document.getElementById('id-logo-image');
  if (iconEl)  iconEl.value  = id.logoIcon  || _IDENTITY_DEFAULTS.logoIcon;
  if (brandEl) brandEl.value = id.brandName || _IDENTITY_DEFAULTS.brandName;
  if (imgEl)   imgEl.value   = id.logoImage ?? _IDENTITY_DEFAULTS.logoImage;
  _refreshIdentityPreview();
}

function _refreshIdentityPreview() {
  const iconEl   = document.getElementById('id-logo-icon');
  const brandEl  = document.getElementById('id-brand-name');
  const imgEl    = document.getElementById('id-logo-image');
  const previewI = document.getElementById('id-preview-icon');
  const previewB = document.getElementById('id-preview-brand');
  const uploadP  = document.getElementById('id-logo-img-preview');
  const hasImage = imgEl && imgEl.value;
  // Main preview (right of "معاينة" label) — show image if present, else emoji/letter
  if (previewI) {
    if (hasImage) {
      previewI.innerHTML = `<img src="${escHtml(imgEl.value)}" alt="logo" style="width:100%;height:100%;object-fit:contain">`;
      previewI.style.background = 'var(--dark-3)';
    } else {
      previewI.innerHTML = '';
      previewI.textContent = (iconEl && iconEl.value) || _IDENTITY_DEFAULTS.logoIcon;
      previewI.style.background = 'var(--brand)';
    }
  }
  if (brandEl && previewB) previewB.textContent = brandEl.value || _IDENTITY_DEFAULTS.brandName;
  // File-input preview box
  if (uploadP) {
    if (hasImage) {
      uploadP.innerHTML = `<img src="${escHtml(imgEl.value)}" alt="logo" style="width:100%;height:100%;object-fit:contain">`;
    } else {
      uploadP.innerHTML = '🖼';
    }
  }
}

function saveIdentitySettings() {
  _refreshIdentityPreview();
  const payload = {
    logoIcon:  document.getElementById('id-logo-icon')?.value  || _IDENTITY_DEFAULTS.logoIcon,
    brandName: document.getElementById('id-brand-name')?.value || _IDENTITY_DEFAULTS.brandName,
    logoImage: document.getElementById('id-logo-image')?.value || '',
  };
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.identity = payload;
  _fbUpdateSite({ identity: payload });
  // Debounced toast
  if (!window._idToastTimer) window._idToastTimer = null;
  clearTimeout(window._idToastTimer);
  window._idToastTimer = setTimeout(() => showToast('تم حفظ الهوية'), 900);
}

function restoreIdentityDefaults() {
  const iconEl  = document.getElementById('id-logo-icon');
  const brandEl = document.getElementById('id-brand-name');
  const imgEl   = document.getElementById('id-logo-image');
  if (iconEl)  iconEl.value  = _IDENTITY_DEFAULTS.logoIcon;
  if (brandEl) brandEl.value = _IDENTITY_DEFAULTS.brandName;
  if (imgEl)   imgEl.value   = _IDENTITY_DEFAULTS.logoImage;
  saveIdentitySettings();
  showToast('تم استعادة الهوية الافتراضية');
}

// Handle file upload: read image → base64 data URL → save to Firebase
function uploadLogoImage(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  // Size guard: 500 KB max
  if (file.size > 500 * 1024) {
    showToast('الصورة كبيرة جداً — الحد الأقصى 500 KB. استخدم صورة أصغر أو اضغطها أولاً.');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const hiddenEl = document.getElementById('id-logo-image');
    if (hiddenEl) hiddenEl.value = dataUrl;
    saveIdentitySettings();
    showToast('تم رفع الشعار');
  };
  reader.onerror = () => showToast('فشل قراءة الصورة');
  reader.readAsDataURL(file);
  input.value = ''; // allow re-uploading the same file
}

function removeLogoImage() {
  const hiddenEl = document.getElementById('id-logo-image');
  if (hiddenEl) hiddenEl.value = '';
  saveIdentitySettings();
  showToast('تم إزالة الشعار — سيتم استخدام الأيقونة البديلة');
}

// ─── LAYOUT SETTINGS (hero height + ad banner heights) ─────────────
// Height of the main story on the home page.
const HERO_HEIGHT = 500;
const loadLayoutSettings = () => { document.getElementById('id-hero-main-h').value = _siteSettingsCache?.layout?.heroHeight || HERO_HEIGHT; };
window.saveLayoutSettings = (height = Number(document.getElementById('id-hero-main-h').value)) => {
  if (!(height >= 300 && height <= 900)) return; // still typing
  _fbUpdateSite({ layout: { heroHeight: height } });
  clearTimeout(window._layoutToastTimer);
  window._layoutToastTimer = setTimeout(() => showToast('تم حفظ ارتفاع الخبر الرئيسي'), 900);
};
window.restoreHeroDefaults = () => { window.saveLayoutSettings(HERO_HEIGHT); loadLayoutSettings(); };

// ─── MAINTENANCE MODE ─────────────────────────────────────────────
const _MAINT_DEFAULTS = {
  active: false,
  text:   'الموقع تحت الصيانة... نعود قريباً',
  image:  '',
};
function loadMaintenance() {
  const m = (_siteSettingsCache && _siteSettingsCache.maintenance) || {};
  const activeEl = document.getElementById('maint-active');
  const textEl   = document.getElementById('maint-text');
  const prevEl   = document.getElementById('maint-image-preview');
  if (activeEl) activeEl.checked = !!m.active;
  if (textEl)   textEl.value     = m.text != null ? m.text : _MAINT_DEFAULTS.text;
  if (prevEl) {
    if (m.image) {
      prevEl.style.backgroundImage = `url("${m.image}")`;
      prevEl.textContent = '';
    } else {
      prevEl.style.backgroundImage = '';
      prevEl.textContent = '🛠️';
    }
  }
}
function saveMaintenance() {
  const activeEl = document.getElementById('maint-active');
  const textEl   = document.getElementById('maint-text');
  const prev     = (_siteSettingsCache && _siteSettingsCache.maintenance) || {};
  const payload = {
    active: !!(activeEl && activeEl.checked),
    text:   (textEl && textEl.value != null) ? textEl.value : _MAINT_DEFAULTS.text,
    image:  prev.image || '',  // image is only updated via handleMaintImageUpload/clearMaintImage
  };
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.maintenance = payload;
  clearTimeout(window._maintSaveTimer);
  window._maintSaveTimer = setTimeout(() => {
    _fbUpdateSite({ maintenance: payload });
    showToast(payload.active ? 'وضع الصيانة مفعَّل' : 'تم الحفظ');
  }, 600);
}
function handleMaintImageUpload(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.size > 500 * 1024) {
    alert('⚠️ حجم الصورة أكبر من 500KB. الرجاء اختيار صورة أصغر.');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = function(e) {
    const dataUrl = e.target.result;
    const prevEl = document.getElementById('maint-image-preview');
    if (prevEl) { prevEl.style.backgroundImage = `url("${dataUrl}")`; prevEl.textContent = ''; }
    if (!_siteSettingsCache) _siteSettingsCache = {};
    if (!_siteSettingsCache.maintenance) _siteSettingsCache.maintenance = {};
    _siteSettingsCache.maintenance.image = dataUrl;
    saveMaintenance();
  };
  reader.readAsDataURL(file);
}
function clearMaintImage() {
  const prevEl = document.getElementById('maint-image-preview');
  if (prevEl) { prevEl.style.backgroundImage = ''; prevEl.textContent = '🛠️'; }
  const inputEl = document.getElementById('maint-image-input');
  if (inputEl) inputEl.value = '';
  if (!_siteSettingsCache) _siteSettingsCache = {};
  if (!_siteSettingsCache.maintenance) _siteSettingsCache.maintenance = {};
  _siteSettingsCache.maintenance.image = '';
  saveMaintenance();
}
function restoreMaintDefaults() {
  if (!confirm('هل تريد إعادة ضبط نص وصورة الصيانة إلى القيم الافتراضية؟')) return;
  const activeEl = document.getElementById('maint-active');
  const textEl   = document.getElementById('maint-text');
  if (textEl)   textEl.value = _MAINT_DEFAULTS.text;
  if (activeEl) activeEl.checked = false;
  clearMaintImage(); // resets image + triggers save
  showToast('تم استعادة القيم الافتراضية');
}
window.saveMaintenance        = saveMaintenance;
window.handleMaintImageUpload = handleMaintImageUpload;
window.clearMaintImage        = clearMaintImage;
window.restoreMaintDefaults   = restoreMaintDefaults;
window.loadMaintenance        = loadMaintenance;

// ─── SUBSCRIBERS ─────────────────────────────────────────────────
let _subscribersData = [];


// ─── EMAIL SUBSCRIBERS ────────────────────────────────────────
let _selectedSubs = new Set();

function toggleAllSubs(checked) {
  _selectedSubs = checked ? new Set(_subscribersData.map(s => s.email)) : new Set();
  document.querySelectorAll('.sub-check').forEach(cb => cb.checked = checked);
}
function toggleSubSelect(email, checked) {
  if (checked) _selectedSubs.add(email);
  else _selectedSubs.delete(email);
}
function openEmailModal() {
  const targets = _selectedSubs.size > 0 ? [..._selectedSubs] : _subscribersData.map(s => s.email);
  const info = document.getElementById('email-recipients-info');
  if (info) info.textContent = targets.length + ' مشترك' + (_selectedSubs.size > 0 ? ' (محدد)' : ' (الكل)');
  openModal('email-modal');
}
function sendEmailToSubs() {
  const subject = document.getElementById('email-subject')?.value.trim();
  const body    = document.getElementById('email-body')?.value.trim();
  if (!subject || !body) { showToast('أدخل الموضوع والرسالة'); return; }
  const targets = _selectedSubs.size > 0 ? [..._selectedSubs] : _subscribersData.map(s => s.email);
  if (!targets.length) { showToast('لا يوجد مشتركون'); return; }
  // Open mailto with BCC for privacy
  const bcc   = targets.slice(0, 50).join(','); // browser limit ~50
  const mailto = `mailto:?bcc=${encodeURIComponent(bcc)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  window.open(mailto);
  if (targets.length > 50) showToast(`تم فتح أول 50 مستقبل من ${targets.length}. أرسل دفعات متعددة.`);
  closeModal('email-modal');
}

function _showSubscriberCount(n) {
  const stat = document.getElementById('an-subs');
  if (stat) stat.textContent = n;
  const badge = document.getElementById('subscribers-count-badge');
  if (badge) { badge.textContent = n; badge.style.display = n > 0 ? 'inline' : 'none'; }
}

async function _refreshSubscriberCount() {
  if (!_hasPerm('manage_emails')) return; // the database refuses this count to others
  try {
    const snap = await getCountFromServer(collection(_db, 'subscribers'));
    _showSubscriberCount(snap.data().count);
  } catch(e) { console.warn('[FB] subscriber count:', e); }
}

async function loadSubscribers() {
  const tbody = document.getElementById('sub-tbody');
  if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:20px"><div class="ai-spinner"></div></td></tr>';
  try {
    const snap = await getDocs(collection(_db, 'subscribers'));
    _subscribersData = [];
    snap.forEach(d => {
      const data = d.data();
      _subscribersData.push({ id: d.id, email: data.email || '', source: data.source || 'newsletter',
        date: data.subscribedAt ? new Date(data.subscribedAt.seconds * 1000).toLocaleDateString('ar-EG') : '—' });
    });
    _subscribersData.sort((a,b) => b.id.localeCompare(a.id)); // newest first
    renderSubscribersTable(_subscribersData);
    _showSubscriberCount(_subscribersData.length);
    const total = document.getElementById('sub-total');
    if (total) total.textContent = _subscribersData.length + ' مشترك';
  } catch(e) {
    console.error('Load subscribers error:', e);
    if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:20px;color:var(--red)">خطأ في تحميل البيانات: ' + escHtml(e.message) + '</td></tr>';
  }
}

// ─── INBOX (Contact Us messages) ────────────────────────────────
let _inboxData = [];
let _inboxUnsub = null;

// Start a snapshot listener for live unread-count badge (called once at init)
function _startInboxListener() {
  if (_inboxUnsub || !_hasPerm('manage_inbox')) return;
  try {
    _inboxUnsub = onSnapshot(collection(_db, 'contact_messages'), snap => {
      let unread = 0;
      snap.forEach(d => { if (d.data().read === false) unread++; });
      const badge = document.getElementById('inbox-unread-badge');
      if (badge) {
        if (unread > 0) {
          badge.textContent = String(unread);
          badge.style.display = 'inline';
        } else {
          badge.style.display = 'none';
        }
      }
    }, err => console.warn('[FB] inbox listener:', err));
  } catch(e) { console.warn('[FB] inbox listener init:', e); }
}

async function loadInboxMessages() {
  const host = document.getElementById('inbox-list');
  if (!host) return;
  host.innerHTML = '<div style="text-align:center;padding:20px"><div class="ai-spinner"></div></div>';
  try {
    const snap = await getDocs(collection(_db, 'contact_messages'));
    _inboxData = [];
    snap.forEach(d => {
      const data = d.data();
      _inboxData.push({
        id: d.id,
        name: data.name || '',
        email: data.email || '',
        mobile: data.mobile || '',
        subject: data.subject || '',
        message: data.message || '',
        read: data.read === true,
        createdAt: data.createdAt ? data.createdAt.seconds * 1000 : 0,
      });
    });
    _inboxData.sort((a, b) => b.createdAt - a.createdAt); // newest first
    _renderInbox();
  } catch(e) {
    console.error('Load inbox error:', e);
    host.innerHTML = '<div style="text-align:center;padding:40px;color:var(--red)">خطأ: ' + escHtml(e.message) + '</div>';
  }
}

function _renderInbox() {
  const host = document.getElementById('inbox-list');
  const label = document.getElementById('inbox-count-label');
  if (!host) return;
  if (label) {
    const unread = _inboxData.filter(m => !m.read).length;
    label.textContent = `${_inboxData.length} رسالة${unread ? ` (${unread} غير مقروءة)` : ''}`;
  }
  if (!_inboxData.length) {
    host.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-dim)"><div style="font-size:32px;margin-bottom:8px">📭</div>لا توجد رسائل بعد</div>';
    return;
  }
  host.innerHTML = _inboxData.map(m => {
    const dateStr = m.createdAt
      ? new Date(m.createdAt).toLocaleString('ar-EG', { dateStyle:'medium', timeStyle:'short' })
      : '—';
    const unreadBadge = !m.read
      ? '<span style="background:var(--red);color:white;font-size:12px;font-weight:700;padding:2px 8px;border-radius:var(--radius);">جديد</span>'
      : '';
    const mobileRow = m.mobile
      ? `<div style="font-size:12px;color:var(--text-dim)">📞 <a href="tel:${escHtml(m.mobile)}" style="color:var(--accent);text-decoration:none">${escHtml(m.mobile)}</a></div>`
      : '';
    const subjectRow = m.subject
      ? `<div style="font-size:13px;font-weight:600;color:var(--text);margin:6px 0">${escHtml(m.subject)}</div>`
      : '';
    return `
    <div style="background:${escHtml(m.read?'var(--dark-3)':'color-mix(in srgb,var(--red) 4%,transparent)')};border:1px solid ${escHtml(m.read?'var(--border-dim)':'color-mix(in srgb,var(--red) 20%,transparent)')};border-radius:var(--radius);padding:14px 16px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px">
        <div style="flex:1;min-width:0">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap">
            <span style="font-size:14px;font-weight:700;color:var(--text)">${escHtml(m.name)}</span>
            ${unreadBadge}
          </div>
          <div style="font-size:12px;color:var(--text-dim)">📧 <a href="mailto:${escHtml(encodeURIComponent(m.email))}${escHtml(m.subject?'?subject='+encodeURIComponent('رد: '+m.subject):'')}" style="color:var(--accent);text-decoration:none">${escHtml(m.email)}</a></div>
          ${mobileRow}
        </div>
        <div style="font-size:12px;color:var(--text-dim);white-space:nowrap">${escHtml(dateStr)}</div>
      </div>
      ${subjectRow}
      <div style="font-size:13px;color:var(--text-muted);line-height:1.6;white-space:pre-wrap;background:var(--dark-4);border-radius:var(--radius);padding:10px 12px;margin:8px 0">${escHtml(m.message)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${!m.read
          ? `<button class="btn-secondary" onclick="markMessageRead('${escJs(m.id)}', true)" style="font-size:12px;padding:5px 12px">وسم كمقروء</button>`
          : `<button class="btn-secondary" onclick="markMessageRead('${escJs(m.id)}', false)" style="font-size:12px;padding:5px 12px">وسم كغير مقروء</button>`}
        <a href="mailto:${escHtml(encodeURIComponent(m.email))}?subject=${escHtml(encodeURIComponent('رد: '+(m.subject||'رسالتك')))}" class="btn-secondary" style="font-size:12px;padding:5px 12px;text-decoration:none;display:inline-flex;align-items:center;gap:4px">رد</a>
        <button onclick="forwardInboxMessage('${escJs(m.id)}')" class="btn-secondary" style="font-size:12px;padding:5px 12px">↗ تحويل</button>
        <button onclick="deleteInboxMessage('${escJs(m.id)}')" class="btn-secondary" style="font-size:12px;padding:5px 12px;color:var(--red);border-color:color-mix(in srgb,var(--red) 30%,transparent);margin-right:auto">حذف</button>
      </div>
    </div>`;
  }).join('');
}

async function markMessageRead(id, read) {
  try {
    await updateDoc(doc(_db, 'contact_messages', id), { read: !!read });
    const m = _inboxData.find(x => x.id === id);
    if (m) m.read = !!read;
    _renderInbox();
    showToast(read ? 'تم وسم الرسالة كمقروءة' : 'تم وسمها كغير مقروءة');
  } catch(e) { console.error(e); showToast('خطأ: ' + e.message); }
}

async function deleteInboxMessage(id) {
  if (!confirm('هل تريد حذف هذه الرسالة نهائياً؟')) return;
  try {
    await deleteDoc(doc(_db, 'contact_messages', id));
    _inboxData = _inboxData.filter(m => m.id !== id);
    _renderInbox();
    showToast('تم الحذف');
  } catch(e) { console.error(e); showToast('خطأ: ' + e.message); }
}

function forwardInboxMessage(id) {
  const m = _inboxData.find(x => x.id === id);
  if (!m) return;
  const fwdEmail = _inboxForward.email;
  if (!fwdEmail) {
    showToast('لم يتم ضبط بريد التحويل في أعلى الصفحة');
    return;
  }
  const subject = encodeURIComponent('تحويل: ' + (m.subject || 'رسالة من موقع العلوم والتقنية'));
  const body = encodeURIComponent(
    `رسالة مُحوَّلة من موقع العلوم والتقنية\n\n` +
    `من: ${m.name}\n` +
    `البريد: ${m.email}\n` +
    (m.mobile ? `الهاتف: ${m.mobile}\n` : '') +
    (m.subject ? `الموضوع: ${m.subject}\n` : '') +
    `التاريخ: ${new Date(m.createdAt).toLocaleString('ar-EG')}\n\n` +
    `----- الرسالة -----\n${m.message}\n`
  );
  window.location.href = `mailto:${fwdEmail}?subject=${subject}&body=${body}`;
}

// Kept in settings/inbox: settings/site can be read by every visitor.
let _inboxForward = { active: false, email: '' };

async function loadInboxForwarding() {
  try {
    const snap = await getDoc(doc(_db, 'settings', 'inbox'));
    if (snap.exists()) _inboxForward = { active: snap.data().active === true, email: snap.data().email || '' };
  } catch(e) { console.warn('[FB] inbox forwarding:', e); }
  const { active, email } = _inboxForward;
  const activeEl = document.getElementById('inbox-fwd-active');
  const emailEl  = document.getElementById('inbox-fwd-email');
  if (activeEl) {
    activeEl.checked = active;
    _updateInboxFwdSwitchColor(active);
  }
  if (emailEl) emailEl.value = email;
}

function _updateInboxFwdSwitchColor(on) {
  const slider = document.querySelector('#inbox-fwd-active + span');
  if (!slider) return;
  slider.style.background = on ? 'var(--green)' : 'var(--dark-4)';
  const knob = slider.querySelector('span');
  if (knob) knob.style.right = on ? '22px' : '3px';
}

function saveInboxForwarding() {
  const active = !!(document.getElementById('inbox-fwd-active')?.checked);
  const email  = (document.getElementById('inbox-fwd-email')?.value || '').trim();
  _updateInboxFwdSwitchColor(active);
  _inboxForward = { active, email };
  clearTimeout(window._inboxFwdTimer);
  window._inboxFwdTimer = setTimeout(async () => {
    try {
      await setDoc(doc(_db, 'settings', 'inbox'), { active, email });
      showToast('تم حفظ إعدادات التحويل');
    } catch(e) { console.error(e); showToast('خطأ: ' + e.message); }
  }, 700);
}

function openInboxFwdInfo() {
  alert('كيف يعمل تحويل الرسائل:\n\n' +
    '• عند تفعيل هذا الخيار وإدخال بريدك، يظهر زر «↗ تحويل» في كل رسالة.\n' +
    '• عند النقر على «تحويل»، يُفتح برنامج البريد لديك مع نص الرسالة جاهزاً للإرسال إلى بريدك.\n' +
    '• هذه طريقة يدوية — للإرسال التلقائي عبر SMTP تحتاج ربطاً بخدمة مثل SendGrid أو Firebase Functions.');
}

window.loadInboxMessages    = loadInboxMessages;
window.markMessageRead      = markMessageRead;
window.deleteInboxMessage   = deleteInboxMessage;
window.forwardInboxMessage  = forwardInboxMessage;
window.loadInboxForwarding  = loadInboxForwarding;
window.saveInboxForwarding  = saveInboxForwarding;
window.openInboxFwdInfo     = openInboxFwdInfo;

function renderSubscribersTable(data) {
  const tbody = document.getElementById('sub-tbody');
  const lbl   = document.getElementById('sub-count-label');
  if (lbl) lbl.textContent = '(' + data.length + ')';
  if (!tbody) return;
  if (!data.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:40px;color:var(--text-dim)"><div style="font-size:32px;margin-bottom:8px">📭</div>لا يوجد مشتركون حتى الآن</td></tr>';
    return;
  }
  tbody.innerHTML = data.map(s => `
    <tr>
      <td><input type="checkbox" class="sub-check" ${escHtml(_selectedSubs.has(s.email)?'checked':'')} onchange="toggleSubSelect('${escJs(s.email)}',this.checked)" style="cursor:pointer"></td>
      <td style="font-family:monospace;font-size:13px">${escHtml(s.email)}</td>
      <td>${escHtml(s.date)}</td>
      <td><span class="badge badge-published">${escHtml(s.source)}</span></td>
      <td><button class="btn-del" onclick="deleteSubscriber('${escJs(s.id)}')" style="font-size:12px">حذف</button></td>
    </tr>`).join('');
}

function filterSubscribers(q) {
  const v = q.toLowerCase().trim();
  renderSubscribersTable(v ? _subscribersData.filter(s => s.email.includes(v)) : _subscribersData);
}

async function deleteSubscriber(id) {
  if (!confirm('حذف هذا المشترك نهائياً؟')) return;
  try {
    await deleteDoc(doc(_db, 'subscribers', id));
    _subscribersData = _subscribersData.filter(s => s.id !== id);
    renderSubscribersTable(_subscribersData);
    _showSubscriberCount(_subscribersData.length);
    const total = document.getElementById('sub-total');
    if (total) total.textContent = _subscribersData.length + ' مشترك';
    showToast('تم حذف المشترك');
  } catch(e) { showToast('خطأ: ' + e.message); }
}

// Visitors choose these values: a leading = + - @ would run as a spreadsheet formula.
function _csvCell(v) {
  const t = String(v ?? '').replace(/"/g, '""');
  return `"${/^[=+\-@\t\r]/.test(t) ? "'" : ''}${t}"`;
}

function exportSubscribers() {
  if (!_subscribersData.length) { showToast('لا توجد بيانات للتصدير'); return; }
  const csv = 'البريد الإلكتروني,تاريخ الاشتراك,المصدر\n' +
    _subscribersData.map(s => [s.email, s.date, s.source].map(_csvCell).join(',')).join('\n');
  const blob = new Blob(['﻿'+csv], {type:'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'subscribers_' + new Date().toISOString().slice(0,10) + '.csv';
  a.click(); URL.revokeObjectURL(url);
  showToast('تم تصدير ' + _subscribersData.length + ' مشترك');
}


// ─── FOOTER COLUMN EDITOR ─────────────────────────────────────────
const _defaultFooterCompany = [
  {id:1, label:'من نحن',           icon:'',  url:'', active:true, content:''},
  {id:2, label:'فريق التحرير',     icon:'',  url:'', active:true, content:''},
  {id:6, label:'سياسة التحرير',    icon:'',  url:'', active:true, content:''},
  {id:7, label:'التصحيحات',        icon:'',  url:'', active:true, content:''},
  {id:3, label:'أعلن معنا',        icon:'',  url:'', active:true, content:''},
  {id:4, label:'سياسة الخصوصية',  icon:'',  url:'', active:true, content:''},
  {id:5, label:'تواصل معنا',       icon:'',  url:'', active:true},
];
const _defaultFooterMore = [
  {id:1, label:'النشرة البريدية',  icon:'📧', url:'', active:true},
  {id:2, label:'خلاصة RSS',        icon:'📡', url:'/rss.xml', active:true},
  {id:3, label:'خريطة الموقع',     icon:'🗺️', url:'/sitemap.xml', active:true},
  {id:4, label:'شروط الاستخدام',   icon:'📋', url:'', active:true},
  {id:5, label:'سياسة الكوكيز',    icon:'🍪', url:'', active:true},
  {id:6, label:'إمكانية الوصول',   icon:'♿', url:'', active:true},
];

function _getFooterCol(col) {
  if (col === 'company') return _siteSettingsCache.footer_company || JSON.parse(JSON.stringify(_defaultFooterCompany));
  return _siteSettingsCache.footer_more || JSON.parse(JSON.stringify(_defaultFooterMore));
}

function renderFooterColEditor(col) {
  const editorId = col === 'company' ? 'footer-company-editor' : 'footer-more-editor';
  const el = document.getElementById(editorId);
  if (!el) return;
  const items = _getFooterCol(col);
  el.innerHTML = items.map((item, i) => `
    <details style="background:var(--dark-3);border-radius:var(--radius);margin-bottom:6px;border:1px solid var(--border-dim)">
      <summary style="padding:10px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;list-style:none;user-select:none">
        <label class="toggle-switch" style="flex-shrink:0" onclick="event.stopPropagation()">
          <input type="checkbox" ${escHtml(item.active!==false?'checked':'')} onchange="updateFooterLink('${escJs(col)}',${toNum(i)},'active',this.checked)">
          <span class="toggle-slider"></span>
        </label>
        <span style="font-size:16px">${escHtml(item.icon||'🔗')}</span>
        <span style="flex:1;font-size:13px;font-weight:600;color:var(--text)">${escHtml(item.label||'رابط')}</span>
        <span style="font-size:12px;color:var(--text-dim)">تفاصيل ▾</span>
        <button onclick="event.stopPropagation();deleteFooterLink('${escJs(col)}',${toNum(i)})" style="background:none;border:none;color:var(--red);cursor:pointer;font-size:16px;padding:0 4px">×</button>
      </summary>
      <div style="padding:12px;border-top:1px solid var(--border-dim);display:flex;flex-direction:column;gap:10px">
        <div style="display:grid;grid-template-columns:60px 1fr 1fr;gap:8px">
          <div>
            <div style="font-size:12px;color:var(--text-dim);margin-bottom:3px">أيقونة</div>
            <input type="text" value="${escHtml(item.icon||'')}" placeholder="🔗" oninput="updateFooterLink('${escJs(col)}',${toNum(i)},'icon',this.value)"
              style="width:100%;background:var(--dark-4);border:1px solid var(--border-dim);border-radius:var(--radius);padding:5px;text-align:center;font-size:16px;color:var(--text);outline:none">
          </div>
          <div>
            <div style="font-size:12px;color:var(--text-dim);margin-bottom:3px">الاسم *</div>
            <input type="text" value="${escHtml(item.label||'')}" placeholder="اسم الرابط" oninput="updateFooterLink('${escJs(col)}',${toNum(i)},'label',this.value)"
              style="width:100%;background:var(--dark-4);border:1px solid var(--border-dim);border-radius:var(--radius);padding:5px 8px;font-family:inherit;font-size:13px;color:var(--text);outline:none">
          </div>
          <div>
            <div style="font-size:12px;color:var(--text-dim);margin-bottom:3px">رابط خارجي (اختياري)</div>
            <input type="text" value="${escHtml(item.url||'')}" placeholder="https://..." oninput="updateFooterLink('${escJs(col)}',${toNum(i)},'url',this.value)"
              style="width:100%;background:var(--dark-4);border:1px solid var(--border-dim);border-radius:var(--radius);padding:5px 8px;font-family:inherit;font-size:12px;color:var(--text);outline:none">
          </div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:4px">محتوى الصفحة. اتركه فارغاً ليظهر النص الجاهز للصفحات المعروفة مثل «من نحن» و«سياسة الخصوصية»</div>
          <!-- Mini RTE toolbar -->
          <div style="background:var(--dark-4);border:1px solid var(--border-dim);border-bottom:none;border-radius:var(--radius) 8px 0 0;padding:6px 8px;display:flex;gap:4px;flex-wrap:wrap;align-items:center">
            <button type="button" class="rte-btn" title="عريض" onclick="footerRteCmd('${escJs(col)}',${toNum(i)},'bold')"><b>B</b></button>
            <button type="button" class="rte-btn" title="مائل" onclick="footerRteCmd('${escJs(col)}',${toNum(i)},'italic')"><i>I</i></button>
            <button type="button" class="rte-btn" title="تسطير" onclick="footerRteCmd('${escJs(col)}',${toNum(i)},'underline')"><u>U</u></button>
            <div style="width:1px;height:18px;background:var(--border-dim);margin:0 3px"></div>
            <select class="rte-select" title="حجم الخط" onchange="footerRteCmd('${escJs(col)}',${toNum(i)},'fontSize',this.value);this.value=''">
              <option value="">حجم</option>
              <option value="1">صغير جداً</option><option value="2">صغير</option>
              <option value="3">عادي</option><option value="4">كبير</option>
              <option value="5">كبير جداً</option><option value="6">ضخم</option>
            </select>
            <select class="rte-select" title="نوع الخط" onchange="footerRteCmd('${escJs(col)}',${toNum(i)},'fontName',this.value);this.value=''">
              <option value="">نوع الخط</option>
              <option value="Tajawal">Tajawal</option>
              <option value="Cairo">Cairo</option>
              <option value="Amiri">Amiri</option>
              <option value="Noto Kufi Arabic">Kufi</option>
              <option value="Arial">Arial</option>
              <option value="Georgia">Georgia</option>
            </select>
            <select class="rte-select" title="لون النص" onchange="footerRteCmd('${escJs(col)}',${toNum(i)},'foreColor',this.value);this.value=''">
              <option value="">لون</option>
              <option value="#F0EDE6">أبيض</option><option value="#C9A84C">ذهبي</option>
              <option value="#4A9EFF">أزرق</option><option value="#3DDC84">أخضر</option>
              <option value="#FF5252">أحمر</option><option value="#A078FF">بنفسجي</option>
              <option value="#FF9A3C">برتقالي</option>
            </select>
            <div style="width:1px;height:18px;background:var(--border-dim);margin:0 3px"></div>
            <button type="button" class="rte-btn" title="قائمة نقطية" onclick="footerRteCmd('${escJs(col)}',${toNum(i)},'insertUnorderedList')">≡</button>
            <button type="button" class="rte-btn" title="قائمة مرقمة" onclick="footerRteCmd('${escJs(col)}',${toNum(i)},'insertOrderedList')">1.</button>
          </div>
          <div contenteditable="true"
            id="footer-content-${escHtml(col)}-${escHtml(i)}"
            oninput="updateFooterLink('${escJs(col)}',${toNum(i)},'content',this.innerHTML)"
            style="width:100%;min-height:100px;background:var(--dark-4);border:1px solid var(--border-dim);border-top:none;border-radius:0 0 8px 8px;padding:10px;font-family:inherit;font-size:13px;color:var(--text);outline:none;direction:rtl;line-height:1.6">${cleanHtml(item.content||'')}</div>
        </div>
        <button onclick="saveFooterCol('${escJs(col)}')" class="btn-primary" style="font-size:12px;align-self:flex-end">حفظ</button>
      </div>
    </details>`).join('');
}

function addFooterLink(col) {
  const items = _getFooterCol(col);
  items.push({id: Date.now(), label:'رابط جديد', icon:'', url:'', active:true});
  _cacheFooterCol(col, items);
  renderFooterColEditor(col);
}
function deleteFooterLink(col, i) {
  const items = _getFooterCol(col);
  items.splice(i, 1);
  _cacheFooterCol(col, items);
  renderFooterColEditor(col);
}
function updateFooterLink(col, i, field, val) {
  const items = _getFooterCol(col);
  if (items[i]) items[i][field] = val;
  _cacheFooterCol(col, items);
  // Auto-save immediately for toggles (no need to click save button)
  if (field === 'active') {
    const key = col === 'company' ? 'footer_company' : 'footer_more';
    _fbUpdateSite({[key]: items});
    showToast(val ? 'تم تفعيل الرابط' : 'تم إيقاف الرابط');
    return;
  }
  // Debounce auto-save for text inputs (icon/label/url/content/descStyle) so user doesn't need to click save
  if (!window._footerSaveTimer) window._footerSaveTimer = {};
  clearTimeout(window._footerSaveTimer[col]);
  window._footerSaveTimer[col] = setTimeout(() => {
    const key = col === 'company' ? 'footer_company' : 'footer_more';
    _fbUpdateSite({[key]: items});
  }, 800);
}
function _cacheFooterCol(col, items) {
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache[col === 'company' ? 'footer_company' : 'footer_more'] = items;
}
function footerRteCmd(col, i, cmd, val) {
  const editor = document.getElementById('footer-content-' + col + '-' + i);
  if (!editor) return;
  editor.focus();
  try { document.execCommand(cmd, false, val || null); } catch(_) {}
  // Persist the new content
  updateFooterLink(col, i, 'content', editor.innerHTML);
}
function saveFooterCol(col) {
  const items = _getFooterCol(col);
  const key   = col === 'company' ? 'footer_company' : 'footer_more';
  _fbUpdateSite({[key]: items});
  showToast('تم حفظ الروابط');
}


// ─── ADS MANAGER ──────────────────────────────────────────────────
const ADS_CONFIG = [
  {slot:'top',     label:'📢 بانر أعلى الأخبار الرئيسية',  desc:'يظهر فوق الخبر الرئيسي'},
  {slot:'bottom',  label:'📢 بانر أسفل الأخبار الرئيسية',  desc:'يظهر أسفل الخبر الرئيسي مباشرة'},
  {slot:'article', label:'📰 بانر داخل الخبر',              desc:'يظهر بين محتوى الخبر والأخبار المقترحة'},
  {slot:'grid',    label:'📋 بانر داخل قائمة الأخبار',      desc:'يظهر بعد قائمة الأخبار في الصفحة الرئيسية'},
  {slot:'allnews', label:'🗞️ بانر في صفحة كل الأخبار',     desc:'يظهر في أعلى صفحة جميع الأخبار'},
];

function renderAdsManager() {
  const container = document.getElementById('ads-manager-list');
  if (!container) return;
  container.innerHTML = ADS_CONFIG.map(cfg => {
    const slot = cfg.slot;
    const d = _siteSettingsCache && _siteSettingsCache['ad_'+slot] || {};
    return `
    <div class="card">
      <div class="card-head">
        <div>
          <div class="card-head-title">${escHtml(cfg.label)}</div>
          <div style="font-size:12px;color:var(--text-dim);margin-top:2px">${escHtml(cfg.desc)}</div>
        </div>
        <label class="toggle-switch"><input type="checkbox" id="ad-${escHtml(slot)}-active" ${escHtml(d.active?'checked':'')} onchange="saveAdBanner('${escJs(slot)}')"><span class="toggle-slider"></span></label>
      </div>
      <div style="padding:16px;display:flex;flex-direction:column;gap:10px">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="form-group" style="margin:0">
            <label class="form-label" style="font-size:12px">العرض (px أو %)</label>
            <div style="display:flex;gap:6px;align-items:center">
              <input class="form-input" id="ad-${escHtml(slot)}-width" value="${escHtml(d.width||'100%')}" placeholder="100%" oninput="saveAdBanner('${escJs(slot)}')" style="font-size:12px">
              <button onclick="document.getElementById('ad-${slot}-width').value='100%';saveAdBanner('${escJs(slot)}')" title="القيمة الافتراضية" style="background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;cursor:pointer;font-size:12px;color:var(--text-dim);white-space:nowrap">افتراضي</button>
            </div>
          </div>
          <div class="form-group" style="margin:0">
            <label class="form-label" style="font-size:12px">الارتفاع (px أو auto)</label>
            <div style="display:flex;gap:6px;align-items:center">
              <input class="form-input" id="ad-${escHtml(slot)}-height" value="${escHtml(d.height||'auto')}" placeholder="auto" oninput="saveAdBanner('${escJs(slot)}')" style="font-size:12px">
              <button onclick="document.getElementById('ad-${slot}-height').value='auto';saveAdBanner('${escJs(slot)}')" title="القيمة الافتراضية" style="background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;cursor:pointer;font-size:12px;color:var(--text-dim);white-space:nowrap">افتراضي</button>
            </div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="form-group" style="margin:0">
            <label class="form-label" style="font-size:12px">المسافة من الأعلى (px)</label>
            <div style="display:flex;gap:6px;align-items:center">
              <input class="form-input" id="ad-${escHtml(slot)}-mtop" type="number" min="0" value="${escHtml(d.marginTop!==undefined?d.marginTop:'')}" placeholder="0" oninput="saveAdBanner('${escJs(slot)}')" style="font-size:12px">
              <button onclick="document.getElementById('ad-${slot}-mtop').value='';saveAdBanner('${escJs(slot)}')" title="القيمة الافتراضية" style="background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;cursor:pointer;font-size:12px;color:var(--text-dim);white-space:nowrap">افتراضي</button>
            </div>
          </div>
          <div class="form-group" style="margin:0">
            <label class="form-label" style="font-size:12px">المسافة من الأسفل (px)</label>
            <div style="display:flex;gap:6px;align-items:center">
              <input class="form-input" id="ad-${escHtml(slot)}-mbot" type="number" min="0" value="${escHtml(d.marginBottom!==undefined?d.marginBottom:'')}" placeholder="0" oninput="saveAdBanner('${escJs(slot)}')" style="font-size:12px">
              <button onclick="document.getElementById('ad-${slot}-mbot').value='';saveAdBanner('${escJs(slot)}')" title="القيمة الافتراضية" style="background:none;border:1px solid var(--border-dim);border-radius:var(--radius);padding:4px 8px;cursor:pointer;font-size:12px;color:var(--text-dim);white-space:nowrap">افتراضي</button>
            </div>
          </div>
        </div>
        <div class="form-group" style="margin:0"><label class="form-label" style="font-size:12px">نص الإعلان</label><textarea class="form-textarea" id="ad-${escHtml(slot)}-text" style="min-height:50px" placeholder="نص البانر..." oninput="saveAdBanner('${escJs(slot)}')">${escHtml(d.text||'')}</textarea></div>
        <div class="form-group" style="margin:0"><label class="form-label" style="font-size:12px">رابط صورة / GIF</label><input class="form-input" id="ad-${escHtml(slot)}-image" value="${escHtml(d.imageUrl||'')}" placeholder="https://..." oninput="saveAdBanner('${escJs(slot)}')" style="font-size:12px"></div>
        <div class="form-group" style="margin:0"><label class="form-label" style="font-size:12px">رابط فيديو (mp4)</label><input class="form-input" id="ad-${escHtml(slot)}-video" value="${escHtml(d.videoUrl||'')}" placeholder="https://...mp4" oninput="saveAdBanner('${escJs(slot)}')" style="font-size:12px"></div>
        <div class="form-group" style="margin:0"><label class="form-label" style="font-size:12px">رابط الإعلان</label><input class="form-input" id="ad-${escHtml(slot)}-link" value="${escHtml(d.linkUrl||'')}" placeholder="https://..." oninput="saveAdBanner('${escJs(slot)}')" style="font-size:12px"></div>
        <div class="form-group" style="margin:0"><label class="form-label" style="font-size:12px">HTML مخصص</label><textarea class="form-textarea" id="ad-${escHtml(slot)}-html" style="min-height:50px;font-size:12px;font-family:monospace" placeholder="<div>...</div>" oninput="saveAdBanner('${escJs(slot)}')">${escHtml(d.html||'')}</textarea></div>
        <div style="background:var(--dark-3);border-radius:var(--radius);min-height:44px;padding:8px;display:flex;align-items:center;justify-content:center" id="ad-${escHtml(slot)}-preview">
          <span style="font-size:12px;color:var(--text-dim)">معاينة البانر</span>
        </div>
      </div>
    </div>`;
  }).join('');
  // Load preview for each
  // Fix 4: use _previewAdBanner (read-only) instead of saveAdBanner to avoid phantom toast
  ADS_CONFIG.forEach(cfg => { try { _previewAdBanner(cfg.slot); } catch(_) {} });
}

const _AD_EMPTY_NOTE = '<span style="color:var(--orange);font-size:13px;font-weight:600">البانر مفعّل لكنه فارغ. أضف نصاً أو رابط صورة، وإلا ستظهر عبارة «مساحة إعلانية متاحة».</span>';
// A link to a web page (not to the file itself) is the usual reason a picture stays blank.
function _watchAdMedia(box) {
  box.querySelector('img,video')?.addEventListener('error', () => {
    box.innerHTML = '<span style="color:var(--red);font-size:13px;font-weight:600">تعذّر تحميل الصورة أو الفيديو. استخدم رابطاً مباشراً للملف يبدأ بـ https.</span>';
  });
}

// Fix 4: Preview ad banner without saving to Firebase (no toast)
function _previewAdBanner(slot) {
  const data = (_siteSettingsCache && _siteSettingsCache['ad_' + slot]) || {};
  const previewEl = document.getElementById('ad-' + slot + '-preview');
  if (!previewEl) return;
  if (data.videoUrl) {
    previewEl.innerHTML = `<video src="${escHtml(data.videoUrl)}" autoplay muted loop playsinline style="width:100%;max-height:120px;object-fit:cover;border-radius:var(--radius)"></video>`;
  } else if (data.imageUrl) {
    previewEl.innerHTML = `<img src="${escHtml(data.imageUrl)}" alt="" style="width:100%;max-height:120px;object-fit:cover;border-radius:var(--radius)">`;
  } else if (data.html) {
    previewEl.innerHTML = `<div style="padding:8px;font-size:12px;color:var(--text-dim);border-radius:var(--radius);background:var(--dark-4)">${escHtml(data.html.substring(0,80))}...</div>`;
  } else if (data.text) {
    previewEl.innerHTML = `<div style="padding:12px;text-align:center;font-size:13px;color:var(--text)">${escHtml(data.text)}</div>`;
  } else {
    previewEl.innerHTML = data.active ? _AD_EMPTY_NOTE : '<span style="font-size:12px;color:var(--text-dim)">معاينة البانر</span>';
  }
  _watchAdMedia(previewEl);
}

// ─── EDITOR ACCESS CONTROL ────────────────────────────────────────


function saveCommentsControl(enabled) {
  _fbUpdateSite({ comments_enabled: enabled });
  showToast(enabled ? 'تعليقات مفعّلة للموقع' : 'تعليقات موقوفة للموقع');
}
function loadCommentsControl() {
  const el = document.getElementById('ctrl-comments-global');
  if (el) el.checked = !(_siteSettingsCache && _siteSettingsCache.comments_enabled === false);
}
window.loadCommentsControl = loadCommentsControl;

// ─── ARTICLE INTERACTIONS (like/share/facebook/...) ────────────────
const _INTERACTION_KEYS = ['share','facebook','twitter','whatsapp','copy','print','bookmark','like','related'];
const _INTERACTION_DEFAULTS = {
  share:    { label: 'مشاركة',    desc: 'زر مشاركة عام (قائمة النظام)' },
  facebook: { label: '📘 Facebook',  desc: 'مشاركة على فيسبوك' },
  twitter:  { label: '𝕏 X',         desc: 'مشاركة على X (تويتر)' },
  whatsapp: { label: '💬 WhatsApp',  desc: 'مشاركة على واتساب' },
  copy:     { label: 'نسخ الرابط', desc: 'نسخ رابط الخبر' },
  print:    { label: 'طباعة',     desc: 'طباعة المقال' },
  bookmark: { label: 'حفظ',       desc: 'حفظ للقراءة لاحقاً' },
  like:     { label: 'إعجاب',     desc: 'زر الإعجاب مع العداد' },
  related:  { label: 'أخبار ذات صلة', desc: 'قائمة الأخبار بجانب المقال، وأسفله على الهاتف' },
};

function _renderInteractionsEditor() {
  const host = document.getElementById('interactions-editor');
  if (!host) return;
  const s      = (_siteSettingsCache && _siteSettingsCache.interactions) || {};
  const labels = (_siteSettingsCache && _siteSettingsCache.interaction_labels) || {};
  // The `related` key is a section toggle with its own count, rendered below, not here
  const buttonKeys = _INTERACTION_KEYS.filter(k => k !== 'related');
  host.innerHTML = buttonKeys.map(k => {
    const def = _INTERACTION_DEFAULTS[k];
    const active = (s[k] !== false);
    const customLabel = (labels[k] != null ? labels[k] : def.label);
    return `
    <div style="display:grid;grid-template-columns:auto 1fr 1.5fr;gap:10px;align-items:center;background:var(--dark-3);padding:10px 14px;border-radius:var(--radius);border:1px solid var(--border-dim)">
      <label class="toggle-switch" style="position:relative;display:inline-block;width:44px;height:22px;flex-shrink:0;cursor:pointer">
        <input type="checkbox" ${escHtml(active?'checked':'')} onchange="updateInteractionToggle('${escJs(k)}', this.checked)" style="opacity:0;width:0;height:0">
        <span style="position:absolute;cursor:pointer;inset:0;background:${escHtml(active?'var(--green)':'var(--dark-4)')};border-radius:22px;transition:.3s">
          <span style="position:absolute;height:16px;width:16px;right:${escHtml(active?'22px':'3px')};bottom:3px;background:white;border-radius:50%;transition:.3s"></span>
        </span>
      </label>
      <div style="font-size:12px;color:var(--text-dim)">${escHtml(def.desc)}</div>
      <input class="form-input" style="font-size:13px;padding:6px 10px" placeholder="${escHtml(def.label)}" value="${escHtml(customLabel||'')}" oninput="updateInteractionLabel('${escJs(k)}', this.value)">
    </div>`;
  }).join('');
}

function updateInteractionToggle(key, enabled) {
  if (!_siteSettingsCache) _siteSettingsCache = {};
  if (!_siteSettingsCache.interactions) _siteSettingsCache.interactions = {};
  _siteSettingsCache.interactions[key] = !!enabled;
  _fbUpdateSite({ interactions: _siteSettingsCache.interactions });
  _renderInteractionsEditor(); // refresh to update switch color
  clearTimeout(window._intTogToast);
  window._intTogToast = setTimeout(() => showToast('تم الحفظ'), 400);
}

function updateInteractionLabel(key, val) {
  if (!_siteSettingsCache) _siteSettingsCache = {};
  if (!_siteSettingsCache.interaction_labels) _siteSettingsCache.interaction_labels = {};
  _siteSettingsCache.interaction_labels[key] = val;
  clearTimeout(window._intLabelTimer);
  window._intLabelTimer = setTimeout(() => {
    _fbUpdateSite({ interaction_labels: _siteSettingsCache.interaction_labels });
    showToast('تم الحفظ');
  }, 700);
}

function saveInteractionToggles() {
  // Also called when the related-count input or related-toggle checkbox changes.
  if (!_siteSettingsCache) _siteSettingsCache = {};
  if (!_siteSettingsCache.interactions) _siteSettingsCache.interactions = {};
  const relEl = document.getElementById('ctrl-int-related');
  if (relEl) _siteSettingsCache.interactions.related = !!relEl.checked;
  const countEl = document.getElementById('ctrl-related-count');
  const countV  = Number(countEl?.value) || 8;
  _fbUpdateSite({
    interactions: _siteSettingsCache.interactions,
    related_count: Math.max(1, Math.min(20, countV)),
  });
  clearTimeout(window._intTogToast);
  window._intTogToast = setTimeout(() => showToast('تم الحفظ'), 500);
}

function loadInteractionToggles() {
  _renderInteractionsEditor();
  const s = (_siteSettingsCache && _siteSettingsCache.interactions) || {};
  const relEl = document.getElementById('ctrl-int-related');
  if (relEl) relEl.checked = (s.related !== false);
  const countEl = document.getElementById('ctrl-related-count');
  if (countEl) countEl.value = (_siteSettingsCache && _siteSettingsCache.related_count) || 8;
}

function restoreInteractionDefaults() {
  if (!confirm('هل تريد إعادة ضبط كل أزرار التفاعل إلى القيم الافتراضية؟')) return;
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.interactions       = {};
  _siteSettingsCache.interaction_labels = {};
  _siteSettingsCache.related_count      = 8;
  _fbUpdateSite({
    interactions:       {},
    interaction_labels: {},
    related_count:      8,
  });
  loadInteractionToggles();
  showToast('تم إعادة الضبط');
}

window.saveInteractionToggles     = saveInteractionToggles;
window.loadInteractionToggles     = loadInteractionToggles;
window.updateInteractionToggle    = updateInteractionToggle;
window.updateInteractionLabel     = updateInteractionLabel;
window.restoreInteractionDefaults = restoreInteractionDefaults;

function saveAdBanner(slot) {
  const active   = document.getElementById('ad-' + slot + '-active')?.checked || false;
  const text     = document.getElementById('ad-' + slot + '-text')?.value || '';
  const imageUrl = document.getElementById('ad-' + slot + '-image')?.value || '';
  const videoUrl = document.getElementById('ad-' + slot + '-video')?.value || '';
  const html     = document.getElementById('ad-' + slot + '-html')?.value || '';
  const linkUrl  = document.getElementById('ad-' + slot + '-link')?.value || '';
  const width    = document.getElementById('ad-' + slot + '-width')?.value  || '100%';
  const height   = document.getElementById('ad-' + slot + '-height')?.value || 'auto';
  const mTopRaw  = document.getElementById('ad-' + slot + '-mtop')?.value;
  const mBotRaw  = document.getElementById('ad-' + slot + '-mbot')?.value;
  const marginTop    = (mTopRaw === '' || mTopRaw == null) ? null : Number(mTopRaw);
  const marginBottom = (mBotRaw === '' || mBotRaw == null) ? null : Number(mBotRaw);

  const data = { active, text, imageUrl, videoUrl, html, linkUrl, width, height, marginTop, marginBottom };
  const key  = 'ad_' + slot;
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache[key] = data;
  _fbUpdateSite({ [key]: data });

  // Live preview
  const prev = document.getElementById('ad-' + slot + '-preview');
  if (prev) {
    if (!active) { prev.innerHTML = '<span style="color:var(--text-dim);font-size:12px">البانر مخفي</span>'; return; }
    if (videoUrl) prev.innerHTML = `<video src="${escHtml(videoUrl)}" muted autoplay loop style="max-height:80px;border-radius:var(--radius)"></video>`;
    else if (imageUrl) prev.innerHTML = `<img src="${escHtml(imageUrl)}" style="max-height:80px;border-radius:var(--radius);max-width:100%">`;
    else if (html) prev.innerHTML = cleanHtml(html);
    else if (text) prev.innerHTML = `<span style="font-size:13px;color:var(--text)">${escHtml(text)}</span>`;
    else prev.innerHTML = _AD_EMPTY_NOTE;
    _watchAdMedia(prev);
  }
  // Debounce toast to avoid spam while typing
  if (!window._adBannerToastTimer) window._adBannerToastTimer = {};
  clearTimeout(window._adBannerToastTimer[slot]);
  window._adBannerToastTimer[slot] = setTimeout(() => showToast('تم حفظ البانر'), 900);
}

function loadAdBanners() {
  if (!_siteSettingsCache) return;
  ['top','bottom','article','grid','allnews'].forEach(slot => {
    const d = _siteSettingsCache['ad_' + slot];
    if (!d) return;
    const activeEl = document.getElementById('ad-' + slot + '-active');
    const textEl   = document.getElementById('ad-' + slot + '-text');
    const imgEl    = document.getElementById('ad-' + slot + '-image');
    const vidEl    = document.getElementById('ad-' + slot + '-video');
    const htmlEl   = document.getElementById('ad-' + slot + '-html');
    const linkEl   = document.getElementById('ad-' + slot + '-link');
    const wEl      = document.getElementById('ad-' + slot + '-width');
    const hEl      = document.getElementById('ad-' + slot + '-height');
    const mtEl     = document.getElementById('ad-' + slot + '-mtop');
    const mbEl     = document.getElementById('ad-' + slot + '-mbot');
    if (activeEl) activeEl.checked = d.active || false;
    if (textEl)   textEl.value   = d.text     || '';
    if (imgEl)    imgEl.value    = d.imageUrl  || '';
    if (vidEl)    vidEl.value    = d.videoUrl  || '';
    if (htmlEl)   htmlEl.value   = d.html      || '';
    if (linkEl)   linkEl.value   = d.linkUrl   || '';
    if (wEl)      wEl.value      = d.width     || '100%';
    if (hEl)      hEl.value      = d.height    || 'auto';
    if (mtEl)     mtEl.value     = (d.marginTop    != null ? d.marginTop    : '');
    if (mbEl)     mbEl.value     = (d.marginBottom != null ? d.marginBottom : '');
    _previewAdBanner(slot); // Fix 4: preview only — no Firebase save, no toast
  });
  // Comments
  const commEl = document.getElementById('ctrl-comments-global');
  if (commEl) commEl.checked = _siteSettingsCache.comments_enabled !== false;
  // Also render custom banners list
  renderCustomBanners();
}

// ─── CUSTOM AD BANNERS ────────────────────────────────────────────
// Users can add extra banners at any location. Data model:
//   { id, slot: 'top'|'bottom'|'grid'|'article'|'allnews'|'after-hero'|'after-featured'|'footer-top',
//     stackMode: 'below'|'beside', active, text, imageUrl, videoUrl, html, linkUrl,
//     width, height, marginTop, marginBottom }
const _CUSTOM_BANNER_LOCATIONS = [
  { value:'top',            label:'أعلى الصفحة (فوق الخبر الرئيسي)' },
  { value:'after-hero',     label:'بعد الخبر الرئيسي' },
  { value:'after-featured', label:'قبل قائمة الأخبار' },
  { value:'grid',           label:'داخل شبكة الأخبار' },
  { value:'bottom',         label:'أسفل الأخبار (قبل التذييل)' },
  { value:'article',        label:'داخل صفحة الخبر' },
  { value:'allnews',        label:'في صفحة كل الأخبار' },
  { value:'footer-top',     label:'فوق التذييل مباشرة' },
];

function _getCustomBanners() {
  if (!_siteSettingsCache) _siteSettingsCache = {};
  return _siteSettingsCache.custom_banners || [];
}

function _saveCustomBanners(list) {
  if (!_siteSettingsCache) _siteSettingsCache = {};
  _siteSettingsCache.custom_banners = list;
  _fbUpdateSite({ custom_banners: list });
}

function renderCustomBanners() {
  const cont = document.getElementById('custom-banners-list');
  if (!cont) return;
  const list = _getCustomBanners();
  if (!list.length) {
    cont.innerHTML = '<div style="color:var(--text-dim);font-size:13px;text-align:center;padding:24px">لا توجد بانرات مخصصة بعد. اضغط «إضافة بانر» لإنشاء واحد.</div>';
    return;
  }
  cont.innerHTML = list.map((b, i) => {
    const locOptions = _CUSTOM_BANNER_LOCATIONS.map(o =>
      `<option value="${escHtml(o.value)}" ${escHtml(b.slot===o.value?'selected':'')}>${escHtml(o.label)}</option>`
    ).join('');
    return `
    <div class="card" style="border:1px solid var(--border-dim);margin:0">
      <div style="padding:12px 16px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border-dim);gap:12px">
        <div style="display:flex;align-items:center;gap:10px;flex:1">
          <label class="switch" style="position:relative;display:inline-block;width:44px;height:22px;flex-shrink:0">
            <input type="checkbox" ${escHtml(b.active?'checked':'')} onchange="updateCustomBanner(${toNum(i)},'active',this.checked)" style="opacity:0;width:0;height:0">
            <span style="position:absolute;cursor:pointer;inset:0;background:${escHtml(b.active?'var(--green)':'var(--dark-4)')};border-radius:22px;transition:.3s">
              <span style="position:absolute;content:'';height:16px;width:16px;right:${escHtml(b.active?'22px':'3px')};bottom:3px;background:white;border-radius:50%;transition:.3s"></span>
            </span>
          </label>
          <div style="font-size:13px;font-weight:600;color:var(--text)">بانر مخصص #${escHtml(i+1)}</div>
          <div style="font-size:12px;color:var(--text-dim)">${escHtml(_CUSTOM_BANNER_LOCATIONS.find(o=>o.value===b.slot)?.label || '')}</div>
        </div>
        <button onclick="deleteCustomBanner(${toNum(i)})" title="حذف" style="background:none;border:1px solid color-mix(in srgb,var(--red) 30%,transparent);color:var(--red);padding:4px 10px;border-radius:var(--radius);cursor:pointer;font-size:12px">حذف</button>
      </div>
      <div style="padding:14px 16px;display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group" style="margin:0">
          <label class="form-label">الموقع في الصفحة</label>
          <select class="form-select" onchange="updateCustomBanner(${toNum(i)},'slot',this.value)">${locOptions}</select>
        </div>
        <div class="form-group" style="margin:0">
          <label class="form-label">عند وجود بانر في نفس الموقع</label>
          <select class="form-select" onchange="updateCustomBanner(${toNum(i)},'stackMode',this.value)">
            <option value="below" ${escHtml(b.stackMode==='below'?'selected':'')}>تحت البانر الموجود</option>
            <option value="beside" ${escHtml(b.stackMode==='beside'?'selected':'')}>بجانب البانر الموجود</option>
          </select>
        </div>
        <div class="form-group" style="margin:0;grid-column:1/-1">
          <label class="form-label">رابط صورة البانر (URL)</label>
          <input class="form-input" value="${escHtml(b.imageUrl||'')}" oninput="updateCustomBanner(${toNum(i)},'imageUrl',this.value)" placeholder="https://example.com/banner.jpg">
        </div>
        <div class="form-group" style="margin:0">
          <label class="form-label">رابط الفيديو (MP4 اختياري)</label>
          <input class="form-input" value="${escHtml(b.videoUrl||'')}" oninput="updateCustomBanner(${toNum(i)},'videoUrl',this.value)" placeholder="https://example.com/ad.mp4">
        </div>
        <div class="form-group" style="margin:0">
          <label class="form-label">الرابط عند النقر</label>
          <input class="form-input" value="${escHtml(b.linkUrl||'')}" oninput="updateCustomBanner(${toNum(i)},'linkUrl',this.value)" placeholder="https://advertiser.com">
        </div>
        <div class="form-group" style="margin:0;grid-column:1/-1">
          <label class="form-label">نص بديل / HTML مخصص (عند عدم وجود صورة)</label>
          <input class="form-input" value="${escHtml(b.text||'')}" oninput="updateCustomBanner(${toNum(i)},'text',this.value)" placeholder="إعلانك هنا...">
        </div>
        <div class="form-group" style="margin:0">
          <label class="form-label">العرض (px أو %)</label>
          <input class="form-input" value="${escHtml(b.width||'100%')}" oninput="updateCustomBanner(${toNum(i)},'width',this.value)" placeholder="100%">
        </div>
        <div class="form-group" style="margin:0">
          <label class="form-label">الارتفاع (px)</label>
          <input class="form-input" type="number" value="${escHtml(b.height||'')}" oninput="updateCustomBanner(${toNum(i)},'height',this.value)" placeholder="تلقائي">
        </div>
      </div>
    </div>`;
  }).join('');
}

function addCustomBanner() {
  const list = _getCustomBanners();
  list.push({
    id: Date.now(),
    slot: 'top',
    stackMode: 'below',
    active: true,
    text: '',
    imageUrl: '',
    videoUrl: '',
    linkUrl: '',
    width: '100%',
    height: '',
  });
  _saveCustomBanners(list);
  renderCustomBanners();
  showToast('تم إضافة بانر جديد — عدّل التفاصيل أدناه');
}

function updateCustomBanner(idx, field, val) {
  const list = _getCustomBanners();
  if (!list[idx]) return;
  list[idx][field] = val;
  _saveCustomBanners(list);
  // Debounced toast for text/URL fields; immediate for toggles/selects
  if (field === 'active' || field === 'slot' || field === 'stackMode') {
    renderCustomBanners(); // re-render so the color swatch / location label updates
    showToast('تم الحفظ');
  } else {
    clearTimeout(window._customBanTimer);
    window._customBanTimer = setTimeout(() => showToast('تم الحفظ'), 800);
  }
}

function deleteCustomBanner(idx) {
  if (!confirm('هل تريد حذف هذا البانر؟')) return;
  const list = _getCustomBanners();
  list.splice(idx, 1);
  _saveCustomBanners(list);
  renderCustomBanners();
  showToast('تم الحذف');
}


// ─── ADMIN LIGHT THEME ────────────────────────────────────────
function toggleAdminTheme() {
  document.body.classList.toggle('light');
  const isLight = document.body.classList.contains('light');
  const btn = document.getElementById('admin-theme-btn');
  if (btn) btn.textContent = isLight ? 'داكن' : 'فاتح';
  localStorage.setItem('atq_admin_theme', isLight?'light':'dark');
}

// ─── MODALS ───────────────────────────────────────────────────
function openModal(id)  { const el=document.getElementById(id); if(el) el.classList.add('open'); }
function closeModal(id) { const el=document.getElementById(id); if(el) el.classList.remove('open'); }

document.querySelectorAll('.modal-overlay').forEach(m => {
  m.addEventListener('click', e => { if (e.target===m) m.classList.remove('open'); });
});

// ─── TOAST ────────────────────────────────────────────────────
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

// ─── CHART ────────────────────────────────────────────────────
function buildChart() {
  const area = document.getElementById('chart-area');
  if (!area) return;
  // Published news on each of the last 7 calendar days, oldest first, today last.
  const dayNames = ['الأحد','الإثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  const keyOf = (y, m, d) => `${y}-${m}-${d}`;
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    return { key: keyOf(d.getFullYear(), d.getMonth() + 1, d.getDate()), name: dayNames[d.getDay()], count: 0 };
  });
  const byKey = new Map(days.map(d => [d.key, d]));
  newsData.filter(n => n.status === 'منشور' || n.status === 'مجدول - تم النشر').forEach(n => {
    const date = storyDate(n);
    if (!date) return;
    const [y, m, d] = date;
    const day = byKey.get(keyOf(y, m, d));
    if (day) day.count++;
  });
  const max = Math.max(...days.map(d => d.count), 1);
  area.innerHTML = days.map(({ name, count }) => {
    const h = Math.max(Math.round((count / max) * 100), 2);
    const top = count > 0 && count === max;
    return `<div class="bar-wrap" title="${escHtml(name)}: ${toNum(count)} خبر">
      <span class="bar-num${top ? ' top' : ''}">${toNum(count)}</span>
      <div class="bar${top ? ' top' : ''}" style="height:${toNum(h)}px"></div>
      <span class="bar-lbl">${escHtml(name)}</span>
    </div>`;
  }).join('');
}

// ─── PASSWORD STRENGTH ────────────────────────────────────────
function checkPw(v) {
  const bar = document.getElementById('pw-bar'); if(!bar) return;
  const s = v.length>10&&/[A-Z]/.test(v)&&/[0-9]/.test(v)?3:v.length>6?2:v.length>0?1:0;
  bar.style.background = ['transparent','var(--red)','var(--orange)','var(--green)'][s];
  bar.style.width      = ['0%','33%','66%','100%'][s];
  bar.style.height     = v.length > 0 ? '4px' : '0';
  bar.style.borderRadius = '2px';
  bar.style.marginTop  = '6px';
  bar.style.transition = 'all 0.3s';
}

// ─── CHANGE ADMIN PASSWORD ────────────────────────────────────
async function changeAdminPassword() {
  const errEl  = document.getElementById('pw-change-error');
  const okEl   = document.getElementById('pw-change-success');
  const hide   = el => { if(el) el.style.display='none'; };
  const show   = (el, msg) => { if(el){ el.textContent=msg; el.style.display='block'; } };

  hide(errEl); hide(okEl);

  const current = document.getElementById('pw-current')?.value || '';
  const newPw   = document.getElementById('pw-new')?.value || '';
  const confirm = document.getElementById('pw-confirm')?.value || '';

  if (!current) { show(errEl, '⚠️ أدخل كلمة المرور الحالية'); return; }
  if (newPw.length < MIN_PASSWORD) { show(errEl, `⚠️ كلمة المرور الجديدة يجب أن تكون ${MIN_PASSWORD} أحرف على الأقل`); return; }
  if (newPw !== confirm) { show(errEl, 'كلمة المرور الجديدة غير متطابقة'); return; }

  try { await changeOwnPassword(current, newPw); }
  catch(e) { show(errEl, isBadCredentials(e) ? 'كلمة المرور الحالية غير صحيحة' : authMessage(e)); return; }

  // Clear fields
  ['pw-current','pw-new','pw-confirm'].forEach(id => {
    const el = document.getElementById(id); if(el) el.value = '';
  });
  const bar = document.getElementById('pw-bar');
  if (bar) { bar.style.width='0'; bar.style.height='0'; }

  show(okEl, 'تم تحديث كلمة المرور بنجاح! استخدمها في تسجيل الدخول القادم.');
  showToast('تم تحديث كلمة المرور');
}

// ─── RICH TEXT EDITOR ─────────────────────────────────────────
function rteCmd(cmd, val) {
  document.getElementById('rte-editor').focus();
  document.execCommand(cmd, false, val||null);
}
function rteGetContent() { return document.getElementById('rte-editor')?.innerHTML || ''; }
function rteSetContent(v) { const el=document.getElementById('rte-editor'); if(el) el.innerHTML=cleanHtml(v); }

// ─── Excerpt (ملخص الخبر) mini RTE ─────────────────────────────
function excerptRteCmd(cmd, val) {
  const ed = document.getElementById('n-excerpt-editor');
  if (ed) ed.focus();
  document.execCommand(cmd, false, val || null);
}
function excerptGetContent() { return document.getElementById('n-excerpt-editor')?.innerHTML || ''; }
function excerptSetContent(v) {
  const ed = document.getElementById('n-excerpt-editor');
  if (ed) ed.innerHTML = cleanHtml(v);
}
window.excerptRteCmd = excerptRteCmd;
function rteInsertLink() {
  const url=prompt('أدخل رابط URL:'); if(url) rteCmd('createLink',url);
}
function rteInsertImage() { document.getElementById('rte-img-input')?.click(); }
function rteHandleImage(input) {
  const file=input.files[0]; if(!file) return;
  const r=new FileReader();
  r.onload=e=>{ document.getElementById('rte-editor').focus(); document.execCommand('insertImage',false,e.target.result); };
  r.readAsDataURL(file); input.value='';
}
function rteInsertVideo() {
  const url=prompt('رابط يوتيوب:'); if(!url) return;
  const m=url.match(/(?:v=|\/embed\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if(!m){showToast('رابط غير صحيح');return;}
  document.getElementById('rte-editor').focus();
  document.execCommand('insertHTML',false,
    `<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:var(--radius);margin:12px 0">
      <iframe src="https://www.youtube.com/embed/${escHtml(m[1])}" style="position:absolute;top:0;left:0;width:100%;height:100%;border:none;border-radius:var(--radius)" allowfullscreen></iframe>
    </div>`);
}

function rteInsertDivider() {
  document.getElementById('rte-editor').focus();
  document.execCommand('insertHTML',false,'<hr style="border:none;border-top:1px solid rgba(255,255,255,0.1);margin:16px 0">');
}
// ================================================================
// EXPOSE FUNCTIONS TO GLOBAL SCOPE (required for type="module")
// ================================================================
window.changeAdminPassword   = changeAdminPassword;
window.saveCommentsControl   = saveCommentsControl;
window.saveAdBanner          = saveAdBanner;
window.toggleApiKeysPanel    = toggleApiKeysPanel;
window.addApiKeyRow          = addApiKeyRow;
window.deleteApiKey          = deleteApiKey;
window.updateApiKey          = updateApiKey;
window.setActiveApiKey       = setActiveApiKey;
window.refreshCatDropdowns   = refreshCatDropdowns;
window.addSocialMedia        = addSocialMedia;
window.deleteSocialMedia     = deleteSocialMedia;
window.updateSocialMedia     = updateSocialMedia;
window.renderSocialMedia     = renderSocialMedia;
window.renderFooterColEditor = renderFooterColEditor;
window.addFooterLink         = addFooterLink;
window.deleteFooterLink      = deleteFooterLink;
window.updateFooterLink      = updateFooterLink;
window.saveFooterCol         = saveFooterCol;
window.renderAdsManager      = renderAdsManager;
window.loadSubscribers       = loadSubscribers;
window.loadAnalytics         = loadAnalytics;
window.refreshNewsCatDropdown = refreshNewsCatDropdown;
window.openEmailModal        = openEmailModal;
window.sendEmailToSubs       = sendEmailToSubs;
window.toggleAllSubs         = toggleAllSubs;
window.toggleSubSelect       = toggleSubSelect;
window.filterSubscribers     = filterSubscribers;
window.deleteSubscriber      = deleteSubscriber;
window.exportSubscribers     = exportSubscribers;
window.addNavMenuItem        = addNavMenuItem;
window.deleteNavItem         = deleteNavItem;
window.updateNavItem         = updateNavItem;
window.saveNavMenu           = saveNavMenu;
window.resetNavMenu          = resetNavMenu;
window.renderNavMenuEditor   = renderNavMenuEditor;
window.loadAdBanners         = loadAdBanners;
window.addCustomBanner       = addCustomBanner;
window.updateCustomBanner    = updateCustomBanner;
window.deleteCustomBanner    = deleteCustomBanner;
window.renderCustomBanners   = renderCustomBanners;
window.showNewsSubTab        = showNewsSubTab;
window.toggleNewsComments    = toggleNewsComments;
window.saveFooterSettings  = saveFooterSettings;
window.addNewsToBreaking = addNewsToBreaking;
window.addNewsToLatest = addNewsToLatest;
window.addToBreakingById = addToBreakingById;
window.addToLatestById = addToLatestById;
window.askDelete = askDelete;
window.checkPw = checkPw;
window.closeModal = closeModal;
window.confirmDelete = confirmDelete;
window.doLogin = doLogin;
window.doLogout = doLogout;
window.editBreaking = editBreaking;
window.editCat = editCat;
window.moveCat = moveCat;
window.setCatInMenu = setCatInMenu;
window.askDeleteCat = askDeleteCat;
window.editLatest = editLatest;
window.editNews = editNews;
window.filterNews = filterNews;
window.openModal = openModal;
window.previewNewsThumb = previewNewsThumb;
window.previewNewsThumbUrl = previewNewsThumbUrl;
window.removeFromBreakingByTitle = removeFromBreakingByTitle;
window.removeFromLatestByTitle = removeFromLatestByTitle;
window.rteCmd = rteCmd;
window.rteHandleImage = rteHandleImage;
window.rteInsertDivider = rteInsertDivider;
window.rteInsertImage = rteInsertImage;
window.rteInsertLink = rteInsertLink;
window.rteInsertVideo = rteInsertVideo;
window.saveBreaking = saveBreaking;
window.saveCat = saveCat;
window.saveDuration = saveDuration;
window.saveLatest = saveLatest;
window.saveNews = saveNews;
window.savePageControl = savePageControl;
window.saveSiteAppearance = saveSiteAppearance;
window.selectColor = selectColor;
window.setSiteTheme = setSiteTheme;
window.showPage = showPage;
window.showToast = showToast;
window.toggleAdminTheme = toggleAdminTheme;
window.toggleBreakingItem = toggleBreakingItem;
window.toggleBreakingMaster = toggleBreakingMaster;
window.toggleLatest = toggleLatest;
window.updateTickerSpeed = updateTickerSpeed;

// ─── CRITICAL: Expose module-scoped functions called from inline HTML handlers ───
// Because <script type="module"> scopes declarations, these MUST be exposed on window
// or inline onclick/oninput/onchange handlers will throw ReferenceError silently.
window.resetNewsForm         = resetNewsForm;
window.resetCatModal         = resetCatModal;
window.footerRteCmd          = footerRteCmd;
window.applyRolePermissions  = applyRolePermissions;
window._getSocialMedia       = _getSocialMedia;
window._saveSocialMedia      = _saveSocialMedia;
window._currentAllowedCats   = _currentAllowedCats;
// Expose new RBAC helpers
window._hasPerm              = _hasPerm;
window._loadRbacSession      = _loadRbacSession;
window._loadRoles            = _loadRoles;
window._updateNewsRoleBanner = _updateNewsRoleBanner;
// Expose new workflow functions
window.quickSetStatus        = quickSetStatus;
window.renderApprovalQueue   = renderApprovalQueue;
window._updateApprovalBadge  = _updateApprovalBadge;
window.saveNewsAs             = saveNewsAs;
window._canEditArticle        = _canEditArticle;
window._setupNewsModalButtons = _setupNewsModalButtons;
// Login-screen customization (called from oninput handlers in page controls)
window.saveLoginScreen            = saveLoginScreen;
window.loadLoginScreenControls    = loadLoginScreenControls;
window.applyLoginScreenFromCache  = applyLoginScreenFromCache;
// Identity & Layout page (الهوية والتخطيط)
window.loadIdentitySettings    = loadIdentitySettings;
window.saveIdentitySettings    = saveIdentitySettings;
window.restoreIdentityDefaults = restoreIdentityDefaults;
window.uploadLogoImage         = uploadLogoImage;
window.removeLogoImage         = removeLogoImage;
// Footer-column helpers (already exposed above but making sure)
if (!window.updateFooterLink) window.updateFooterLink = updateFooterLink;
if (!window.addFooterLink)    window.addFooterLink    = addFooterLink;
if (!window.deleteFooterLink) window.deleteFooterLink = deleteFooterLink;
if (!window.saveFooterCol)    window.saveFooterCol    = saveFooterCol;



// ── Members added or removed in the members page, open in another tab ──
// The member's own permissions arrive on any device (_watchAccess).
new BroadcastChannel('atq-panel').addEventListener('message', () => { if (_curUser) _refreshMembers().then(refreshAuthorSelect); });
// ================================================================
// Change 2: SCHEDULED PUBLISHING
// Checks all articles with status 'مجدول' on load and every minute.
// Auto-publishes when scheduledAt <= now, sets status to 'مجدول - تم النشر'.
// ================================================================
function _checkScheduledArticles() {
  if (!_curUser || !_hasPerm('publish_articles') || !_hasPerm('edit_any_article')) return;
  if (!Array.isArray(newsData) || !newsData.length) return;
  const now = Date.now();
  let changed = false;
  newsData.forEach(n => {
    if (n.status !== 'مجدول') return;
    if (!n.scheduledAt) return;
    const scheduledTime = new Date(n.scheduledAt).getTime();
    if (isNaN(scheduledTime) || scheduledTime > now) return;

    // ── Auto-publish: time has arrived ────────────────────────
    // status = 'منشور' so the public site onSnapshot immediately shows it.
    // scheduledPublished = true lets the admin table display 'مجدول - تم النشر' badge.
    n.status           = 'منشور';
    n.scheduledPublished = true;
    n.publishedAt      = new Date().toLocaleDateString('ar-EG');
    n.publishedBy      = 'النظام (نشر مجدول)';
    _fbSetNews(n);
    changed = true;
    console.info('[Scheduler] Auto-published:', n.title);
  });
  if (changed) {
    saveAll();
    renderNewsTable(newsData);
    showToast('تم النشر التلقائي للمقال المجدول');
  }
}

// ================================================================
// Change 6: SESSION PERSISTENCE — 30-minute inactivity timeout
// Restores session on page reload if still within 30-minute window.
// Resets activity timer on every user interaction.
// ================================================================
const _SESSION_DURATION_MS = 30 * 60 * 1000; // 30 minutes

function _isSessionValid(session) {
  if (!session || !session.loginAt) return false;
  const lastAct = session.lastActivity || session.loginAt;
  return (Date.now() - lastAct) < _SESSION_DURATION_MS;
}

async function _restoreSessionOnLoad() {
  try {
    let session = null;
    try { session = JSON.parse(localStorage.getItem('atq_rbac_user') || 'null'); } catch(_) {}
    // Firebase decides who is signed in; the stored session only tracks idle time.
    const member = await currentMember();
    if (_loginBusy || _curUser) return;
    if (!member || !_isSessionValid(session) || session.uid !== member.uid) {
      localStorage.removeItem('atq_rbac_user');
      await signOutMember();
      return;
    }
    await _enterDashboard(member, session);
  } catch(e) {
    console.warn('[Session] Restore error:', e.message);
  }
}

function _startActivityTracker() {
  // Update lastActivity on user interaction (debounced to 10s)
  let _actTimer = null;
  const _updateActivity = () => {
    clearTimeout(_actTimer);
    _actTimer = setTimeout(() => {
      try {
        const stored = localStorage.getItem('atq_rbac_user');
        if (stored) {
          const sess = JSON.parse(stored);
          sess.lastActivity = Date.now();
          localStorage.setItem('atq_rbac_user', JSON.stringify(sess));
        }
      } catch(_) { /* silent */ }
    }, 10000);
  };
  ['click', 'keydown', 'mousemove', 'touchstart'].forEach(evt =>
    document.addEventListener(evt, _updateActivity, { passive: true })
  );
  // Check session expiry every 2 minutes
  setInterval(() => {
    try {
      const stored = localStorage.getItem('atq_rbac_user');
      if (!stored) return;
      const sess = JSON.parse(stored);
      if (!_isSessionValid(sess)) {
        showToast('انتهت جلسة العمل — سيتم تسجيل الخروج');
        setTimeout(doLogout, 2000);
      }
    } catch(_) { /* silent */ }
  }, 2 * 60 * 1000);
}

// ── Auto-restore session on page load (Change 6) ──
(function() {
  // Only restore if dashboard not already visible
  const dash = document.getElementById('dashboard');
  if (dash && dash.style.display === 'block') return;
  _restoreSessionOnLoad();
})();

// ── Start scheduled article checker (Change 2) ──
// Runs once on load (after data loads) + every 60s
setTimeout(_checkScheduledArticles, 2000);
setInterval(_checkScheduledArticles, 60 * 1000);

window._checkScheduledArticles = _checkScheduledArticles;
window._restoreSessionOnLoad   = _restoreSessionOnLoad;
window._startActivityTracker   = _startActivityTracker;
