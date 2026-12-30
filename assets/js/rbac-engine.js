// ================================================================
// rbac-engine.js  —  Unified RBAC Engine (Single Source of Truth)
// Version: 2.0.0
//
// ALL permission definitions, role defaults, and core RBAC functions
// live here. Both admin.js and rbac.js import from this module.
// Never duplicate these definitions in any other file.
//
// PERMISSION MODEL:
//   session.roleId      → base role (perms from role definition)
//   session.addPerms    → extra perms ADDED on top of role (new)
//   session.denyPerms   → perms DENIED despite role (new, deny > allow)
//   session.customPerms → legacy FULL OVERRIDE (replaces role perms)
//   session.allowedCats → category scope restriction
// ================================================================

// ── Permission Catalog ───────────────────────────────────────────
// Canonical list. Add new permissions here — NEVER elsewhere.
export const PERMISSIONS = [
  // ── محتوى الأخبار ─────────────────────────────────────────────
  { id: 'add_articles',      label: 'إضافة أخبار',                group: 'محتوى',  icon: '➕' },
  { id: 'edit_articles',     label: 'تعديل مقالاتي',              group: 'محتوى',  icon: '✏️' },
  { id: 'edit_any_article',  label: 'تعديل أي مقال (عدا مسودات غيره)',              group: 'محتوى',  icon: '✏️' },
  { id: 'delete_articles',   label: 'حذف الأخبار',                group: 'محتوى',  icon: '🗑' },
  { id: 'publish_articles',  label: 'نشر الأخبار',                group: 'محتوى',  icon: '📤' },
  { id: 'approve_articles',  label: 'اعتماد المقالات',            group: 'محتوى',  icon: '✅' },
  { id: 'review_articles',   label: 'مراجعة المقالات',            group: 'محتوى',  icon: '🔍' },
  { id: 'assign_articles',   label: 'إسناد الأخبار للمراجعين',     group: 'محتوى',  icon: '👤' },
  { id: 'schedule_articles', label: 'جدولة النشر',                group: 'محتوى',  icon: '🗓' },
  { id: 'story_details',     label: 'تفاصيل الخبر: عاجل والتعليقات وما يظهر فيه', group: 'محتوى', icon: '🏷️' },
  { id: 'import_articles',   label: 'البحث عن أخبار واستيرادها',           group: 'محتوى',  icon: '📥' },
  // ── إدارة الموقع ──────────────────────────────────────────────
  // The names of the menu's pages
  { id: 'manage_sections',   label: 'أقسام وقوائم الموقع',        group: 'الموقع', icon: '📑' },
  // ── هيكل الموقع: one permission a tab ─────────────────────────
  { id: 'manage_cats',         label: 'الأقسام والتصنيفات',      group: 'هيكل الموقع', icon: '📂' },
  { id: 'manage_nav',          label: 'القائمة العلوية',         group: 'هيكل الموقع', icon: '🔗' },
  { id: 'manage_design',       label: 'تصميم صفحات الموقع',      group: 'هيكل الموقع', icon: '📐' },
  { id: 'manage_interactions', label: 'التفاعل مع الأخبار',      group: 'هيكل الموقع', icon: '👍' },
  { id: 'manage_footer',       label: 'الفوتر والنشرة البريدية',  group: 'هيكل الموقع', icon: '📎' },
  { id: 'manage_general',      label: 'إعدادات عامة',            group: 'هيكل الموقع', icon: '🎛️' },
  // ── الإعلانات والرسائل، أشرطة الأخبار: one permission a tab ────
  { id: 'manage_ads',        label: 'الإعلانات',                 group: 'الإعلانات والرسائل', icon: '📣' },
  { id: 'manage_homepage',   label: 'الرسالة المنبثقة',          group: 'الإعلانات والرسائل', icon: '🪧' }, // the id is older than the name
  { id: 'manage_ticker',     label: 'شريط أبرز العناوين',        group: 'أشرطة الأخبار', icon: '🗞️' },
  { id: 'manage_breaking',   label: 'شريط الأخبار العاجلة',      group: 'أشرطة الأخبار', icon: '⚡' },
  // ── إعدادات النظام: the first tab, and the other three ──────────
  { id: 'manage_identity',   label: 'الهوية والألوان',           group: 'إعدادات النظام', icon: '🎨' },
  { id: 'system_settings',   label: 'Google والصيانة وشاشة الدخول', group: 'إعدادات النظام', icon: '⚙️' },
  // ── صندوق الوارد ──────────────────────────────────────────────
  { id: 'manage_inbox',      label: 'قراءة صندوق الوارد',        group: 'صندوق الوارد', icon: '✉️' },
  { id: 'reply_inbox',       label: 'الرد على الرسائل وتحويلها',  group: 'صندوق الوارد', icon: '↩️' },
  { id: 'delete_inbox',      label: 'حذف الرسائل',                group: 'صندوق الوارد', icon: '🗑' },
  // ── الجمهور ───────────────────────────────────────────────────
  { id: 'manage_comments',   label: 'مراجعة التعليقات',          group: 'الجمهور', icon: '💬' },
  { id: 'manage_emails',     label: 'إدارة المشتركين',           group: 'الجمهور', icon: '📧' },
  // ── إدارة النظام ──────────────────────────────────────────────
  { id: 'manage_users',      label: 'إدارة المستخدمين',          group: 'الإدارة', icon: '👥' },
  { id: 'manage_roles',      label: 'إدارة الأدوار والصلاحيات',  group: 'الإدارة', icon: '🔐' },
  { id: 'view_analytics',    label: 'التحليلات والإحصاءات',      group: 'الإدارة', icon: '📊' },
  { id: 'view_audit_log',    label: 'سجل تغييرات الأخبار',            group: 'الإدارة', icon: '📋' },
  { id: 'view_notices',      label: 'جرس الإشعارات في اللوحة',    group: 'الإدارة', icon: '🔔' },
];

// Raised when a permission is added or removed. The members page then brings
// saved roles up to date once (upgradeRoles), so none is left behind.
export const CATALOG_VERSION = 7;
const ADDED = { 2: ['manage_comments'], 3: ['assign_articles'], 4: ['reply_inbox', 'delete_inbox', 'view_notices'] };
// Taken out of a wider permission: whoever had that one keeps this part of it.
const SPLIT = { 5: { manage_footer: 'manage_identity', manage_interactions: 'manage_homepage' }, 6: { manage_design: 'manage_identity', manage_general: 'manage_identity' },
  7: { story_details: ['publish_articles', 'approve_articles'] } }; // either one

/** A saved list of permissions with the split ones added beside the permission they came from.
 *  `denied`: a list of what is taken away, where every one of the old permissions must be there. */
export function upgradePerms(perms, from = 1, denied = false) {
  const had = old => [].concat(old)[denied ? 'every' : 'some'](p => perms.includes(p));
  const parts = Object.keys(SPLIT).filter(v => v > from).flatMap(v => Object.entries(SPLIT[v]));
  return [...new Set([...perms, ...parts.filter(([, old]) => had(old)).map(([part]) => part)])];
}

/** Saved roles without permissions that no longer exist, and with new ones where the built-in role has them. */
export function upgradeRoles(roles, from = 1) {
  const known = new Set(PERMISSIONS.map(p => p.id));
  const fresh = Object.keys(ADDED).filter(v => v > from).flatMap(v => ADDED[v]);
  return roles.map(r => {
    if (r.perms?.includes('*')) return r;
    const own = DEFAULT_ROLES.find(d => d.id === r.id)?.perms || [];
    // «التقارير» was a second name for the statistics page
    const perms = (r.perms || []).map(p => p === 'view_reports' ? 'view_analytics' : p).filter(p => known.has(p));
    return { ...r, perms: upgradePerms([...new Set([...perms, ...fresh.filter(p => own.includes(p))])], from) };
  });
}

// ── Default Role Definitions ─────────────────────────────────────
// Canonical list. 6 roles, ordered by access level descending.
export const DEFAULT_ROLES = [
  {
    id: 'manager', name: 'مدير عام', icon: '👑', color: '#0E5B60',
    level: 100, protected: true,
    desc: 'وصول كامل غير محدود لجميع أجزاء النظام',
    perms: ['*'],
  },
  {
    id: 'admin', name: 'مسؤول', icon: '🛡️', color: '#4A9EFF',
    level: 80, protected: false,
    desc: 'صلاحيات واسعة على المحتوى والموقع وإدارة المستخدمين',
    perms: [
      'add_articles', 'edit_articles', 'edit_any_article', 'delete_articles',
      'publish_articles', 'approve_articles', 'review_articles', 'assign_articles', 'schedule_articles', 'story_details',
      'import_articles',
      'manage_homepage', 'manage_cats', 'manage_breaking', 'manage_ticker',
      'manage_ads', 'manage_nav', 'manage_design', 'manage_interactions', 'manage_footer', 'manage_general', 'manage_identity', 'manage_sections',
      'manage_users',
      'view_analytics', 'view_audit_log',
      'manage_emails', 'manage_comments', 'manage_inbox', 'reply_inbox', 'view_notices',
    ],
  },
  {
    id: 'editor', name: 'محرر', icon: '✍️', color: '#A078FF',
    level: 60, protected: false,
    desc: 'إنشاء المحتوى ونشره وإدارة الشريط والأقسام',
    perms: [
      'add_articles', 'edit_articles', 'edit_any_article',
      'publish_articles', 'approve_articles', 'review_articles', 'assign_articles', 'schedule_articles', 'story_details',
      'import_articles',
      'manage_homepage', 'manage_interactions', 'manage_breaking', 'manage_ticker', 'manage_sections', 'manage_comments',
      'view_analytics', 'view_audit_log',
    ],
  },
  {
    id: 'supervisor', name: 'مشرف', icon: '👁️', color: '#FF9A3C',
    level: 50, protected: false,
    desc: 'مراجعة المقالات والإشراف على المحتوى',
    perms: [
      'add_articles', 'edit_articles', 'edit_any_article',
      'review_articles', 'approve_articles', 'story_details', 'manage_comments',
      'view_analytics',
    ],
  },
  {
    id: 'writer', name: 'كاتب', icon: '📝', color: '#3DDC84',
    level: 40, protected: false,
    desc: 'كتابة الأخبار فقط — بدون نشر مباشر',
    perms: ['add_articles', 'edit_articles'],
  },
  {
    id: 'viewer', name: 'مراقب', icon: '📊', color: '#40C8F0',
    level: 20, protected: false,
    desc: 'عرض الإحصائيات فقط — لا يمكن التعديل',
    perms: ['view_analytics'],
  },
];

// ── Permission → Admin Page ID Map ───────────────────────────────
// Used to compute sidebar nav visibility and page access guards.
export const PERM_PAGE_MAP = {
  add_articles:      ['news'],
  edit_articles:     ['news'],
  edit_any_article:  ['news'],
  delete_articles:   ['news'],
  publish_articles:  ['news', 'approval-queue'],
  approve_articles:  ['news', 'approval-queue'],
  review_articles:   ['news', 'approval-queue'],
  assign_articles:   ['news', 'approval-queue'],
  schedule_articles: ['news'],
  story_details:     ['news', 'approval-queue'],
  import_articles:   ['news'],
  manage_homepage:   ['ads-manager'],
  manage_cats:       ['site-structure'], // each opens its own tab there
  manage_breaking:   ['tickers'],
  manage_ticker:     ['tickers'],
  manage_ads:        ['ads-manager'],
  manage_nav:        ['site-structure'],
  manage_interactions: ['site-structure'],
  manage_footer:     ['site-structure'],
  manage_design:     ['site-structure'],
  manage_general:    ['site-structure'],
  manage_identity:   ['settings'],
  manage_sections:   ['custom-sections'],
  manage_users:      ['editors'],
  manage_roles:      ['editors'],
  view_analytics:    ['analytics'],
  view_audit_log:    ['approval-queue'],
  system_settings:   ['settings'],
  manage_emails:     ['subscribers'],
  manage_comments:   ['comments'],
  manage_inbox:      ['inbox'],
  reply_inbox:       ['inbox'],
  delete_inbox:      ['inbox'],
  view_notices:      [], // the bell at the top of the panel, on every page
};

// ── RBAC Panel Access Requirements ───────────────────────────────
// Permissions that grant access to the RBAC management interface.
export const RBAC_ACCESS_PERMS = ['manage_users', 'manage_roles'];

// ================================================================
// CORE FUNCTIONS
// ================================================================

/**
 * Get the effective permissions for a session.
 *
 * Evaluation order:
 *   1. session.customPerms (legacy full override)  → replaces everything
 *   2. role.perms base                             → from loaded role definition
 *   3. + session.addPerms                          → extra grants on top
 *   4. - session.denyPerms                         → explicit denials win
 *
 * @param {object} session  - { roleId, customPerms?, addPerms?, denyPerms? }
 * @param {object[]} roles  - loaded role definitions array
 * @returns {string[]}      - effective permission IDs (or ['*'] for super-admin)
 */
export function getEffectivePerms(session, roles) {
  if (!session || !session.roleId) return [];

  // ── Legacy mode: customPerms completely replaces role perms ──
  if (session.customPerms && Array.isArray(session.customPerms) && session.customPerms.length) {
    let perms = [...session.customPerms];
    // Still apply explicit denyPerms for safety even in override mode
    if (Array.isArray(session.denyPerms) && session.denyPerms.length) {
      perms = perms.filter(p => p === '*' || !session.denyPerms.includes(p));
    }
    return perms;
  }

  // ── Normal mode: role perms + addPerms - denyPerms ───────────
  const role = roles.find(r => r.id === session.roleId);
  let perms = role ? [...(role.perms || [])] : [];

  // Wildcard: super-admin bypass (denyPerms intentionally not applied)
  if (perms.includes('*')) return ['*'];

  // Add extra permissions granted directly to this user
  if (Array.isArray(session.addPerms) && session.addPerms.length) {
    session.addPerms.forEach(p => {
      if (p && typeof p === 'string' && !perms.includes(p)) perms.push(p);
    });
  }

  // Remove explicitly denied permissions (deny always wins over allow)
  if (Array.isArray(session.denyPerms) && session.denyPerms.length) {
    perms = perms.filter(p => !session.denyPerms.includes(p));
  }

  return perms;
}

/**
 * Check if a session has a specific permission.
 *
 * @param {string} perm     - permission ID to check
 * @param {object} session  - RBAC session object
 * @param {object[]} roles  - loaded role definitions
 * @returns {boolean}
 */
export function hasPerm(perm, session, roles) {
  if (!session || !session.roleId) return false;
  const perms = getEffectivePerms(session, roles);
  return perms.includes('*') || perms.includes(perm);
}

/**
 * Get the list of admin page IDs the session is allowed to access.
 * Returns null for full access (wildcard), or a string[] of page IDs.
 *
 * @param {object} session  - RBAC session object
 * @param {object[]} roles  - loaded role definitions
 * @returns {string[]|null}
 */
export function getAllowedPages(session, roles) {
  if (!session || !session.roleId) return ['account']; // no session → no access
  const perms = getEffectivePerms(session, roles);
  if (!perms.length) return ['account'];
  if (perms.includes('*')) return null; // wildcard → full access
  const pages = new Set(['account']);
  perms.forEach(p => (PERM_PAGE_MAP[p] || []).forEach(pg => pages.add(pg)));
  return [...pages];
}

/**
 * Check if a session can access the RBAC management panel.
 *
 * @param {object} session  - RBAC session
 * @param {object[]} roles  - loaded roles
 * @returns {boolean}
 */
export function canAccessRbacPanel(session, roles) {
  if (!session) return false;
  const perms = getEffectivePerms(session, roles);
  if (perms.includes('*')) return true;
  return RBAC_ACCESS_PERMS.some(p => perms.includes(p));
}

/**
 * Check if a session can manage roles (highest privilege operation).
 * Only the manager role (wildcard) can do this by default.
 *
 * @param {object} session  - RBAC session
 * @param {object[]} roles  - loaded roles
 * @returns {boolean}
 */
export function canManageRoles(session, roles) {
  return hasPerm('manage_roles', session, roles);
}

/**
 * Check if a session is a super-admin (has wildcard access).
 *
 * @param {object} session  - RBAC session
 * @param {object[]} roles  - loaded roles
 * @returns {boolean}
 */
export function isSuperAdmin(session, roles) {
  if (!session) return false;
  const perms = getEffectivePerms(session, roles);
  return perms.includes('*');
}

/**
 * Content-level access check.
 * Controls whether a session can read/write a specific piece of content.
 *
 * @param {'article'|'category'|'page'|'file'} contentType
 * @param {{ catName?, authorUser?, status?, visibility? }} contentMeta
 * @param {object} session  - RBAC session
 * @param {object[]} roles  - loaded roles
 * @returns {boolean}
 */
export function canAccessContent(contentType, contentMeta, session, roles) {
  if (!session) return false;
  const perms = getEffectivePerms(session, roles);
  if (perms.includes('*')) return true;

  const { catName, authorUser, status } = contentMeta || {};

  if (contentType === 'article') {
    // Must have at least one content permission
    const hasAnyContentPerm = perms.some(p =>
      ['add_articles','edit_articles','edit_any_article','delete_articles',
       'publish_articles','approve_articles','review_articles','schedule_articles',
       'import_articles'].includes(p)
    );
    if (!hasAnyContentPerm) return false;
    // Category scope restriction
    if (catName && Array.isArray(session.allowedCats) && session.allowedCats.length) {
      if (!session.allowedCats.includes(catName)) return false;
    }
    return true;
  }

  if (contentType === 'category') {
    if (!perms.includes('manage_cats')) return false;
    if (catName && Array.isArray(session.allowedCats) && session.allowedCats.length) {
      return session.allowedCats.includes(catName);
    }
    return true;
  }

  return true;
}

/**
 * Get role display name for a session.
 */
export function getRoleName(session, roles) {
  if (!session || !session.roleId) return '—';
  const role = roles.find(r => r.id === session.roleId);
  return role ? (role.name || session.roleId) : session.roleId;
}

/**
 * Get role display color for a session.
 */
export function getRoleColor(session, roles) {
  if (!session || !session.roleId) return '#0E5B60';
  const role = roles.find(r => r.id === session.roleId);
  return role ? (role.color || '#0E5B60') : '#0E5B60';
}

/**
 * Validate that a permission ID exists in the catalog.
 */
export function isValidPerm(permId) {
  return PERMISSIONS.some(p => p.id === permId);
}

/**
 * Get permission metadata by ID.
 */
export function getPermMeta(permId) {
  return PERMISSIONS.find(p => p.id === permId) || null;
}

/**
 * Get the role hierarchy level for a roleId.
 */
export function getRoleLevel(roleId, roles) {
  const role = roles.find(r => r.id === roleId);
  return role ? (role.level || 0) : 0;
}

/**
 * Check if a user's role is high enough to manage another user.
 * A user cannot edit users of equal or higher level.
 */
export function canManageUser(managerSession, targetRoleId, roles) {
  if (!managerSession) return false;
  const perms = getEffectivePerms(managerSession, roles);
  if (perms.includes('*')) return true;
  if (!perms.includes('manage_users')) return false;
  const managerLevel = getRoleLevel(managerSession.roleId, roles);
  const targetLevel  = getRoleLevel(targetRoleId, roles);
  return managerLevel > targetLevel;
}

// ── Default export namespace ──────────────────────────────────────
export const RBAC = {
  PERMISSIONS,
  DEFAULT_ROLES,
  PERM_PAGE_MAP,
  RBAC_ACCESS_PERMS,
  getEffectivePerms,
  hasPerm,
  getAllowedPages,
  canAccessRbacPanel,
  canManageRoles,
  isSuperAdmin,
  canAccessContent,
  getRoleName,
  getRoleColor,
  isValidPerm,
  getPermMeta,
  getRoleLevel,
  canManageUser,
};

export default RBAC;
