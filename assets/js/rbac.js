// ================================================================
// assets/js/rbac.js — RBAC user/role/permission management script
// Extracted from rbac.html. Import path updated for /assets/js/ location.
// ================================================================

import { DB } from '/config.js';
import {
  PERMISSIONS,
  DEFAULT_ROLES,
  PERM_PAGE_MAP,
  getEffectivePerms as _engineGetEffectivePerms,
  canAccessRbacPanel,
  canManageUser,
} from '/assets/js/rbac-engine.js';
import { db as _db } from '/modules/firebase.js';
import { escHtml, escJs, toNum } from '/modules/sanitize.js';
import {
  MEMBERS, MIN_PASSWORD, memberFromSnap, signInMember, currentMember, buildSession, watchMembership,
  signOutMember, createSignIn, randomPassword, sendReset, changeOwnPassword, requestReset, authMessage, isBadCredentials,
} from '/modules/auth.js';
import { doc, setDoc, getDoc, deleteDoc, updateDoc, onSnapshot, collection }
         from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

// ─── CONSTANTS ────────────────────────────────────────────────
// PERMISSIONS, DEFAULT_ROLES, and PERM_PAGE_MAP are imported from
// /assets/js/rbac-engine.js — do not redefine them here.

// rbacRoles starts with engine defaults; overwritten by Firestore on load.
let rbacRoles  = [...DEFAULT_ROLES];
let users      = [];
let activityLog = [];
let catsData   = [];
let curUser    = null;
let matrixEditing = false;
let matrixDraft   = null;   // copy being edited
let _uSelectedRole = 'editor';

function getEffectivePerms(user) {
  // Delegates to rbac-engine.js for consistent addPerms/denyPerms/customPerms logic
  return _engineGetEffectivePerms(user, rbacRoles);
}

function hasPerm(permId, user) {
  const u = user || curUser;
  if (!u) return false;
  const perms = getEffectivePerms(u);
  return perms.includes('*') || perms.includes(permId);
}

// ─── SECURITY HELPERS ─────────────────────────────────────────
// Single source for all role-scope checks throughout the file.

/** True only when curUser is the root manager (wildcard access). */
function _isManager() {
  return curUser?.roleId === 'manager';
}

/** Numeric level of curUser's role. */
function _myLevel() {
  return rbacRoles.find(r => r.id === curUser?.roleId)?.level || 0;
}

/**
 * Can curUser edit a given role object?
 * Rules:
 *  - manager  : any non-protected role
 *  - everyone else: none (the database refuses it, to prevent self-promotion)
 */
function _canEditRole(role) {
  if (!curUser || !role) return false;
  if (role.protected) return false;
  return _isManager(); // firestore.rules: only the manager can change roles
}

/**
 * Can curUser see a given role column in the matrix?
 * manager sees all; manage_roles user sees only lower-level roles.
 */
function _canSeeRoleInMatrix(role) {
  if (_isManager()) return true;
  return role.level < _myLevel();
}

/**
 * Strip manage_roles from a perms array unless curUser is manager.
 * A manage_roles user can delegate anything EXCEPT manage_roles itself.
 */
function _sanitizePerms(perms) {
  if (_isManager()) return perms;
  return perms.filter(p => p !== 'manage_roles');
}

// ─── FIREBASE ─────────────────────────────────────────────────
async function loadData() {
  // Load roles
  const rbacSnap = await getDoc(doc(_db, DB.SETTINGS, 'rbac'));
  if (rbacSnap.exists() && rbacSnap.data().roles && rbacSnap.data().roles.length) {
    rbacRoles = rbacSnap.data().roles;
  }
  // First run, or roles saved before the rules needed the lookup maps
  if (_isManager() && !rbacSnap.data()?.permsByRole) await saveRoles();

  // Load users via snapshot listener (live updates)
  onSnapshot(collection(_db, MEMBERS), snap => {
    users = snap.docs.map(memberFromSnap);
    localStorage.setItem('atq_editors', JSON.stringify(users));
    renderUsers(); renderStats(); renderRoles();
  }, e => toast(authMessage(e)));

  // Load cats
  const catsSnap = await getDoc(doc(_db, DB.SETTINGS, DB.S.CATS));
  if (catsSnap.exists()) catsData = catsSnap.data().items || [];

  // Load activity log
  loadActivityLog();
}

// Write one member document. `uid` is the document id, not a field.
async function saveMember(uid, member) {
  const { uid: _u, pass, ...data } = member;
  await setDoc(doc(_db, MEMBERS, uid), JSON.parse(JSON.stringify(data)));
}

async function saveRoles() {
  // The maps let firestore.rules look up a role without searching the list
  await setDoc(doc(_db, DB.SETTINGS, 'rbac'), {
    roles: rbacRoles,
    permsByRole:  Object.fromEntries(rbacRoles.map(r => [r.id, r.perms || []])),
    levelsByRole: Object.fromEntries(rbacRoles.map(r => [r.id, Number(r.level) || 0])),
  });
  localStorage.setItem('atq_rbac_roles', JSON.stringify(rbacRoles));
  // Tell parent to reload rbac data
  window.parent.postMessage({ type:'rbac:roles_updated', roles: rbacRoles }, location.origin);
}

async function loadActivityLog() {
  try {
    const snap = await getDoc(doc(_db, DB.SETTINGS, 'activity_log'));
    activityLog = snap.exists() ? (snap.data().entries || []) : [];
    renderLog();
  } catch { activityLog = []; }
}

async function logActivity(action, details) {
  if (!curUser) return;
  const entry = {
    id:       Date.now(),
    ts:       new Date().toISOString(),
    userId:   curUser.id || curUser.username,
    userName: curUser.name,
    action,
    details,
  };
  activityLog.unshift(entry);
  if (activityLog.length > 200) activityLog = activityLog.slice(0, 200);
  try {
    await setDoc(doc(_db, DB.SETTINGS, 'activity_log'), { entries: activityLog });
  } catch {}
  renderLog();
}

// ─── RENDER ───────────────────────────────────────────────────
function renderStats() {
  const total    = users.length;
  const active   = users.filter(u => u.active !== false).length;
  const roleCounts = {};
  rbacRoles.forEach(r => { roleCounts[r.id] = 0; });
  users.forEach(u => { if (roleCounts[u.roleId] !== undefined) roleCounts[u.roleId]++; else roleCounts[u.roleId] = 1; });

  const el = document.getElementById('stats-row');
  const stats = [
    { val: total,  lbl: 'إجمالي الأعضاء',    dot: null,          clr: '' },
    { val: active, lbl: 'الأعضاء النشطون',   dot: '#3DDC84',     clr: '' },
    { val: total - active, lbl: 'موقوفون',   dot: '#FF5252',     clr: '' },
    ...rbacRoles.map(r => ({ val: roleCounts[r.id] || 0, lbl: r.name, dot: r.color, clr: r.color })),
  ];
  el.innerHTML = stats.map(s => `
    <div class="stat-card" style="${escHtml(s.clr ? 'border-color:' + s.clr + '33' : '')}">
      <div class="s-val" style="${escHtml(s.clr ? 'color:' + s.clr : '')}">${escHtml(s.val)}</div>
      <div class="s-lbl">${s.dot ? '<span class="s-dot" style="background:' + escHtml(s.dot) + '"></span>' : ''}${escHtml(s.lbl)}</div>
    </div>`).join('');
}

function renderUsers() {
  const q    = (document.getElementById('user-search')?.value || '').trim().toLowerCase();
  const rf   = document.getElementById('role-filter')?.value || '';
  const sf   = document.getElementById('status-filter')?.value || '';

  let list = [...users];
  if (q)  list = list.filter(u => u.name?.toLowerCase().includes(q) || u.user?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q));
  if (rf) list = list.filter(u => u.roleId === rf);
  if (sf === 'active')    list = list.filter(u => u.active !== false);
  if (sf === 'suspended') list = list.filter(u => u.active === false);

  const grid = document.getElementById('users-grid');
  if (!list.length) {
    grid.innerHTML = '<div class="empty-state"><div class="es-icon">👥</div><p>لا توجد نتائج</p></div>';
    return;
  }

  grid.innerHTML = list.map(u => {
    const role   = rbacRoles.find(r => r.id === u.roleId) || { name:'غير محدد', color:'#666', icon:'?', level:0 };
    const active = u.active !== false;
    const perms  = getEffectivePerms(u);
    const pAll   = perms.includes('*');
    const permPrev = pAll ? '<span class="perm-tag">جميع الصلاحيات</span>'
      : perms.slice(0,3).map(p => {
          const pm = PERMISSIONS.find(x => x.id === p);
          return pm ? `<span class="perm-tag">${escHtml(pm.label)}</span>` : '';
        }).join('') + (perms.length > 3 ? `<span class="perm-tag">+${escHtml(perms.length - 3)}</span>` : '');

    const initials = (u.name || '?').split(' ').slice(0,2).map(w => w[0]).join('');
    const canEdit   = curUser && (curUser.roleId === 'manager' || (hasPerm('manage_users') && role.level < (rbacRoles.find(r=>r.id===curUser.roleId)?.level||0)));
    const canDelete = curUser?.roleId === 'manager' && u.roleId !== 'manager';

    return `<div class="user-card" style="--role-color:${escHtml(role.color)}">
      <div class="card-top">
        <div class="avatar" style="background:${escHtml(role.color)}22;color:${escHtml(role.color)};width:42px;height:42px;font-size:15px">${escHtml(initials)}</div>
        <div style="flex:1;overflow:hidden">
          <div class="card-name">${escHtml(u.name)}</div>
          <div class="card-username">@${escHtml(u.user || '—')}</div>
        </div>
        <span class="status-dot" style="background:${escHtml(active ? '#3DDC84' : '#FF5252')}"></span>
      </div>
      <div class="card-email" title="${escHtml(u.email || '')}">${escHtml(u.email || '—')}</div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <span class="role-badge" style="background:${escHtml(role.color)}18;color:${escHtml(role.color)};border:1px solid ${escHtml(role.color)}44">${escHtml(role.icon)} ${escHtml(role.name)}</span>
        <span style="font-size:11px;color:var(--text-dim)">${escHtml(active ? '● نشط' : '○ موقوف')}</span>
      </div>
      <div class="perm-tags">${permPrev}</div>
      <div class="user-meta">
        <span>${escHtml(u.articles || 0)} مقال</span>
        <span>${escHtml(u.allowedCats?.length ? u.allowedCats.length + ' قسم' : 'جميع الأقسام')}</span>
        <span>${escHtml(u.lastActive ? new Date(u.lastActive).toLocaleDateString('ar-EG') : '—')}</span>
      </div>
      <div class="card-actions">
        ${canEdit ? `<button class="btn-icon" onclick="editUser(${toNum(u.id)})" title="تعديل">✏️ تعديل</button>` : ''}
        ${canEdit ? `<button class="btn-icon ${escHtml(active ? '' : 'success')}" onclick="toggleUserActive(${toNum(u.id)})" title="${escHtml(active ? 'تعليق' : 'تفعيل')}">${escHtml(active ? '⏸ تعليق' : '▶ تفعيل')}</button>` : ''}
        ${canDelete ? `<button class="btn-icon danger" onclick="deleteUser(${toNum(u.id)})" title="حذف">🗑</button>` : ''}
      </div>
    </div>`;
  }).join('');
}

function renderRoles() {
  // Populate role filter dropdown
  const rf = document.getElementById('role-filter');
  if (rf) {
    rf.innerHTML = '<option value="">كل الأدوار</option>' +
      rbacRoles.map(r => `<option value="${escHtml(r.id)}">${escHtml(r.icon)} ${escHtml(r.name)}</option>`).join('');
  }

  // Roles tab
  const sorted = [...rbacRoles].sort((a,b) => b.level - a.level);
  const canEdit = _isManager();
  if (canEdit) document.getElementById('add-role-btn').style.display = '';

  document.getElementById('roles-container').innerHTML = sorted.map(r => {
    const count = users.filter(u => u.roleId === r.id).length;
    const permCount = r.perms.includes('*') ? PERMISSIONS.length : r.perms.length;
    const pct = r.level;
    return `<div class="role-row" style="--role-clr:${escHtml(r.color)}">
      <div class="role-icon">${escHtml(r.icon)}</div>
      <div class="role-info">
        <div class="role-name" style="color:${escHtml(r.color)}">${escHtml(r.name)}</div>
        <div class="role-desc">${escHtml(r.desc)}</div>
        <div class="role-level-bar"><div class="role-level-fill" style="width:${escHtml(pct)}%;background:${escHtml(r.color)}"></div></div>
      </div>
      <div class="role-stats">
        <div class="role-stat"><strong>${escHtml(count)}</strong> عضو</div>
        <div class="role-stat"><strong>${escHtml(permCount)}</strong> صلاحية</div>
        <div class="role-stat"><strong>${escHtml(r.level)}</strong> مستوى</div>
      </div>
      ${canEdit && !r.protected ? `<button class="btn-icon" onclick="editRole('${escJs(r.id)}')" style="margin-right:8px">✏️</button>` : ''}
    </div>`;
  }).join('');
}

function renderMatrix() {
  // Only roles the current user is allowed to SEE (lower level than self, or all for manager)
  const allRoles     = [...rbacRoles].sort((a,b) => b.level - a.level);
  const visibleRoles = allRoles.filter(r => _canSeeRoleInMatrix(r));
  const groups       = [...new Set(PERMISSIONS.map(p => p.group))];
  const draft        = matrixDraft || {};
  const canEditMatrix = _isManager() || hasPerm('manage_roles');

  if (canEditMatrix) {
    document.getElementById('matrix-edit-btn').style.display = '';
    document.getElementById('matrix-edit-hint').textContent = matrixEditing ? 'وضع التعديل نشط — انقر على ✅/❌ لتغيير الصلاحية' : '';
  } else {
    document.getElementById('matrix-edit-btn').style.display = 'none';
  }

  if (!visibleRoles.length) {
    document.getElementById('matrix-tbody').innerHTML =
      '<tr><td colspan="2" style="padding:24px;text-align:center;color:var(--text-dim)">لا توجد أدوار ضمن نطاق صلاحياتك</td></tr>';
    return;
  }

  let html = `<tr><th style="text-align:right;min-width:180px">الصلاحية</th>` +
    visibleRoles.map(r => `<th><span style="color:${escHtml(r.color)}">${escHtml(r.icon)}</span><br>${escHtml(r.name)}</th>`).join('') + '</tr>';

  groups.forEach(grp => {
    html += `<tr class="group-row"><td colspan="${escHtml(visibleRoles.length + 1)}">◆ ${escHtml(grp)}</td></tr>`;
    PERMISSIONS.filter(p => p.group === grp).forEach(p => {
      // manage_roles row: only editable by manager
      const isManageRolesPerm = p.id === 'manage_roles';
      html += `<tr><td class="perm-label">${escHtml(p.icon)} ${escHtml(p.label)}${isManageRolesPerm && !_isManager() ? ' <span style="font-size:10px;color:var(--text-dim)">(للمدير العام فقط)</span>' : ''}</td>`;
      visibleRoles.forEach(r => {
        const rPerms    = matrixEditing ? (draft[r.id] || r.perms) : r.perms;
        const has       = rPerms.includes('*') || rPerms.includes(p.id);
        const sym       = has ? '✅' : '❌';
        // Cell is editable only if: editing mode is on AND role is below my level AND not manage_roles (unless manager)
        const cellEditable = matrixEditing && _canEditRole(r) && !(isManageRolesPerm && !_isManager());
        if (cellEditable) {
          html += `<td><span class="perm-check editable" data-role="${escHtml(r.id)}" data-perm="${escHtml(p.id)}" onclick="toggleMatrixCell('${escJs(r.id)}','${escJs(p.id)}')">${sym}</span></td>`;
        } else {
          html += `<td><span class="perm-check">${sym}</span></td>`;
        }
      });
      html += '</tr>';
    });
  });

  document.getElementById('matrix-tbody').innerHTML = html;
}

function renderLog() {
  const q  = (document.getElementById('log-search')?.value || '').toLowerCase();
  const af = document.getElementById('log-action-filter')?.value || '';
  let list = [...activityLog];
  if (q)  list = list.filter(e => e.userName?.toLowerCase().includes(q) || e.details?.toLowerCase().includes(q));
  if (af) list = list.filter(e => e.action === af);

  const cls = { create:'log-create', edit:'log-edit', delete:'log-delete', login:'log-login', perm:'log-perm', suspend:'log-delete' };
  const lbl = { create:'إنشاء', edit:'تعديل', delete:'حذف', login:'دخول', perm:'صلاحية', suspend:'تعليق' };

  if (curUser?.roleId === 'manager') document.getElementById('clear-log-btn').style.display = '';

  document.getElementById('log-tbody').innerHTML = list.length
    ? list.slice(0, 100).map(e => `<tr>
        <td>${escHtml(new Date(e.ts).toLocaleString('ar-EG'))}</td>
        <td><strong>${escHtml(e.userName || '—')}</strong></td>
        <td><span class="log-action ${escHtml(cls[e.action] || '')}">${escHtml(lbl[e.action] || e.action)}</span></td>
        <td>${escHtml(e.details || '—')}</td>
      </tr>`).join('')
    : '<tr><td colspan="4" style="text-align:center;padding:28px;color:var(--text-dim)">لا توجد سجلات</td></tr>';
}

// ─── USER MODAL ───────────────────────────────────────────────
function openUserModal(userId) {
  _uSelectedRole = 'writer';
  document.getElementById('u-edit-id').value = '';
  document.getElementById('u-name').value     = '';
  document.getElementById('u-username').value = '';
  document.getElementById('u-email').value    = '';
  document.getElementById('u-pass').value     = '';
  document.getElementById('u-active').checked = true;
  _setAccountFields(true);
  document.getElementById('u-use-custom-perms').checked = false;
  document.getElementById('perm-override-panel').style.display = 'none';
  document.getElementById('perm-toggle-icon').textContent = '▼';
  document.getElementById('user-modal-title').textContent = 'إضافة عضو جديد';
  updateAvatarPreview();
  buildRoleSelector();
  buildCatsList([]);
  buildPermsList([], false, [], []);
  document.getElementById('user-modal').classList.add('open');
}
window.openUserModal = openUserModal;

function editUser(id) {
  const u = users.find(x => x.id === id); if (!u) return;
  _uSelectedRole = u.roleId || 'writer';
  document.getElementById('u-edit-id').value  = id;
  document.getElementById('u-name').value     = u.name;
  document.getElementById('u-username').value = u.user || '';
  document.getElementById('u-email').value    = u.email || '';
  document.getElementById('u-pass').value     = '';
  document.getElementById('u-active').checked = u.active !== false;
  _setAccountFields(false);
  document.getElementById('user-modal-title').textContent = 'تعديل بيانات العضو';
  updateAvatarPreview();
  buildRoleSelector(u.roleId);
  buildCatsList(u.allowedCats || []);
  const hasCustom = Array.isArray(u.customPerms);
  document.getElementById('u-use-custom-perms').checked = hasCustom;
  buildPermsList(u.customPerms || [], hasCustom, u.addPerms || [], u.denyPerms || []);
  document.getElementById('user-modal').classList.add('open');
}
window.editUser = editUser;

// The sign-in email and password belong to Firebase Authentication, so they
// can be set when creating a member but not edited here afterwards.
function _setAccountFields(isNew) {
  document.getElementById('u-email').disabled = !isNew;
  const pass = document.getElementById('u-pass');
  pass.disabled = !isNew;
  pass.placeholder = isNew ? 'اتركه فارغاً لإرسال رابط بالبريد' : 'تُغيَّر من تبويب كلمة المرور';
}

function closeUserModal() {
  document.getElementById('user-modal').classList.remove('open');
}
window.closeUserModal = closeUserModal;

function buildRoleSelector(selectedId) {
  const isManager = curUser?.roleId === 'manager';
  const curLevel  = rbacRoles.find(r => r.id === curUser?.roleId)?.level || 0;
  // Can only assign roles lower than own level (unless manager)
  const allowedRoles = rbacRoles.filter(r => isManager ? r.id !== 'manager' : r.level < curLevel);

  const colorMap = { manager:'201,168,76', admin:'74,158,255', editor:'160,120,255', writer:'61,220,132' };

  document.getElementById('role-selector').innerHTML = allowedRoles
    .sort((a,b) => b.level - a.level)
    .map(r => `
      <div class="role-opt ${escHtml(r.id === (selectedId || _uSelectedRole) ? 'selected' : '')}"
           style="--opt-color:${escHtml(r.color)};--opt-rgb:${escHtml(colorMap[r.id] || '201,168,76')}"
           onclick="selectRole('${escJs(r.id)}')">
        <div class="ro-icon">${escHtml(r.icon)}</div>
        <div class="ro-name" style="color:${escHtml(r.color)}">${escHtml(r.name)}</div>
        <div class="ro-level">مستوى ${escHtml(r.level)}</div>
      </div>`).join('');

  _uSelectedRole = selectedId || allowedRoles[0]?.id || 'writer';
}

window.selectRole = function(id) {
  _uSelectedRole = id;
  document.querySelectorAll('.role-opt').forEach(el => {
    el.classList.toggle('selected', el.getAttribute('onclick').includes("'" + id + "'"));
  });
};

function buildCatsList(selected) {
  const set = new Set(selected);
  document.getElementById('u-cats-list').innerHTML = catsData.map(c =>
    `<label class="check-row">
      <input type="checkbox" value="${escHtml(c.name)}" ${escHtml(set.has(c.name) ? 'checked' : '')} style="accent-color:var(--gold)">
      <span>${escHtml(c.icon || '📂')} ${escHtml(c.name)}</span>
    </label>`).join('') || '<span style="font-size:11px;color:var(--text-dim)">لا توجد أقسام</span>';
}

function buildPermsList(selected, enabled, addSelected, denySelected) {
  addSelected  = addSelected  || [];
  denySelected = denySelected || [];
  const set     = new Set(selected);
  const addSet  = new Set(addSelected);
  const denySet = new Set(denySelected);
  const grps    = [...new Set(PERMISSIONS.map(p => p.group))];

  // Helper: render one permission row with optional manage_roles lock
  function _permRow(p, cbClass, isChecked, isEnabled, accentColor) {
    const isProtected = p.id === 'manage_roles' && !_isManager();
    const disabled    = isProtected || !isEnabled;
    return `<label class="check-row" ${isProtected ? 'title="فقط المدير العام يمكنه منح هذه الصلاحية"' : ''} style="${escHtml(isProtected ? 'opacity:0.45;cursor:not-allowed' : '')}">
      <input type="checkbox" class="${escHtml(cbClass)}" value="${escHtml(p.id)}" ${escHtml(isChecked ? 'checked' : '')} ${escHtml(disabled ? 'disabled' : '')} style="accent-color:${escHtml(accentColor)}">
      <span style="font-size:12px">${escHtml(p.icon)} ${escHtml(p.label)}${escHtml(isProtected ? ' 🔒' : '')}</span>
    </label>`;
  }

  // ── Override permissions (customPerms) ────────────────────────
  let html = '';
  grps.forEach(g => {
    html += `<div class="section-label" style="grid-column:1/-1">${escHtml(g)}</div>`;
    PERMISSIONS.filter(p => p.group === g).forEach(p => {
      html += _permRow(p, 'perm-custom-cb', set.has(p.id), enabled, 'var(--gold)');
    });
  });
  document.getElementById('u-perms-list').innerHTML = html;
  const btns = document.getElementById('perm-select-btns');
  if (btns) btns.style.display = enabled ? 'flex' : 'none';

  // ── addPerms panel ────────────────────────────────────────────
  const addEl = document.getElementById('u-add-perms-list');
  if (addEl) {
    let addHtml = '';
    grps.forEach(g => {
      addHtml += `<div class="section-label" style="grid-column:1/-1;font-size:11px;color:var(--green)">${escHtml(g)}</div>`;
      PERMISSIONS.filter(p => p.group === g).forEach(p => {
        addHtml += _permRow(p, 'perm-add-cb', addSet.has(p.id), true, 'var(--green)');
      });
    });
    addEl.innerHTML = addHtml;
  }

  // ── denyPerms panel ───────────────────────────────────────────
  const denyEl = document.getElementById('u-deny-perms-list');
  if (denyEl) {
    let denyHtml = '';
    grps.forEach(g => {
      denyHtml += `<div class="section-label" style="grid-column:1/-1;font-size:11px;color:var(--red)">${escHtml(g)}</div>`;
      PERMISSIONS.filter(p => p.group === g).forEach(p => {
        // manage_roles: non-managers CAN deny it (denying is always safe); only granting is restricted
        denyHtml += `<label class="check-row">
          <input type="checkbox" class="perm-deny-cb" value="${escHtml(p.id)}" ${escHtml(denySet.has(p.id) ? 'checked' : '')} style="accent-color:var(--red)">
          <span style="font-size:12px">${escHtml(p.icon)} ${escHtml(p.label)}</span>
        </label>`;
      });
    });
    denyEl.innerHTML = denyHtml;
  }
}

window.togglePermOverride = function() {
  const panel = document.getElementById('perm-override-panel');
  const icon  = document.getElementById('perm-toggle-icon');
  const open  = panel.style.display === 'none';
  panel.style.display = open ? 'block' : 'none';
  icon.textContent = open ? '▲' : '▼';
};

window.toggleCustomPerms = function(checked) {
  document.querySelectorAll('.perm-custom-cb').forEach(cb => cb.disabled = !checked);
  const btns = document.getElementById('perm-select-btns');
  if (btns) btns.style.display = checked ? 'flex' : 'none';
};

window.selectAllCats = function(val) {
  document.querySelectorAll('#u-cats-list input').forEach(cb => cb.checked = val);
};

window.selectAllPerms = function(val) {
  document.querySelectorAll('.perm-custom-cb').forEach(cb => { if (!cb.disabled) cb.checked = val; });
};

window.updateAvatarPreview = function() {
  const name    = document.getElementById('u-name').value.trim();
  const role    = rbacRoles.find(r => r.id === _uSelectedRole);
  const color   = role?.color || '#C9A84C';
  const initials= name.split(' ').slice(0,2).map(w=>w[0]||'').join('') || '?';
  const el      = document.getElementById('u-avatar-preview');
  if (el) { el.textContent = initials; el.style.background = color + '22'; el.style.color = color; }
};

async function saveUser() {
  const name  = document.getElementById('u-name').value.trim();
  const uname = document.getElementById('u-username').value.trim();
  const email = document.getElementById('u-email').value.trim();
  if (!name || !uname || !email) { toast('⚠️ الرجاء تعبئة الحقول المطلوبة'); return; }

  const eid    = document.getElementById('u-edit-id').value;
  const pass   = document.getElementById('u-pass').value;
  const active = document.getElementById('u-active').checked;
  const role   = rbacRoles.find(r => r.id === _uSelectedRole) || rbacRoles[rbacRoles.length - 1];
  if (!eid && pass && pass.length < MIN_PASSWORD) { toast(`⚠️ كلمة المرور ${MIN_PASSWORD} أحرف على الأقل`); return; }

  // Security: non-manager cannot assign a role at or above their own level
  if (!_isManager() && role.level >= _myLevel()) {
    toast('🚫 لا يمكنك تعيين دور مساوٍ أو أعلى من مستواك');
    return;
  }

  const allowedCats = Array.from(document.querySelectorAll('#u-cats-list input:checked')).map(c => c.value);
  const useCustom   = document.getElementById('u-use-custom-perms').checked;
  let   customPerms = useCustom
    ? Array.from(document.querySelectorAll('.perm-custom-cb:checked')).map(c => c.value)
    : null;

  // addPerms and denyPerms
  let addPerms  = Array.from(document.querySelectorAll('.perm-add-cb:checked')).map(c => c.value);
  const denyPerms = Array.from(document.querySelectorAll('.perm-deny-cb:checked')).map(c => c.value);

  // Security: strip manage_roles from any perm list if editor is not manager
  if (customPerms) customPerms = _sanitizePerms(customPerms);
  addPerms = _sanitizePerms(addPerms);

  const colors = ['#C9A84C','#4A9EFF','#A078FF','#3DDC84','#FF5252','#FF9A3C','#40C8F0'];

  if (eid) {
    const idx = users.findIndex(u => u.id == eid);
    if (idx !== -1) {
      const existing = users[idx];
      // Security: non-manager cannot edit users at/above their own level
      const existingRole = rbacRoles.find(r => r.id === existing.roleId);
      if (!_isManager() && existingRole && existingRole.level >= _myLevel()) {
        toast('🚫 لا يمكنك تعديل هذا المستخدم — رتبته مساوية أو أعلى من رتبتك');
        return;
      }
      const updated = {
        ...existing,
        name, user: uname,
        roleId:      _uSelectedRole,
        role:        role.name,
        active,
        allowedCats,
        customPerms,
        addPerms:  addPerms.length  ? addPerms  : null,
        denyPerms: denyPerms.length ? denyPerms : null,
      };
      try { await saveMember(existing.uid, updated); }
      catch(e) { toast(authMessage(e)); return; }
      logActivity('edit', `تعديل بيانات العضو: ${name}`);
      toast('✅ تم تحديث بيانات العضو');
    }
  } else {
    if (users.find(u => u.user === uname)) { toast('⚠️ اسم المستخدم محجوز مسبقاً'); return; }
    const obj = {
      id:         Date.now(),
      name, user: uname, email,
      roleId:     _uSelectedRole,
      role:       role.name,
      active,
      allowedCats,
      customPerms,
      addPerms:  addPerms.length  ? addPerms  : null,
      denyPerms: denyPerms.length ? denyPerms : null,
      articles:   0,
      color:      colors[Math.floor(Math.random() * colors.length)],
      createdAt:  new Date().toISOString(),
      canAddNews: true,
    };
    const btn = document.querySelector('#user-modal [onclick="saveUser()"]');
    if (btn) btn.disabled = true;
    try {
      const uid = await createSignIn(email, pass || randomPassword());
      await saveMember(uid, obj);
      // No password typed: the member picks their own from the emailed link
      if (!pass) await sendReset(email);
    } catch(e) { toast(authMessage(e)); return; }
    finally { if (btn) btn.disabled = false; }
    logActivity('create', `إنشاء حساب جديد: ${name} — دور: ${role.name}`);
    toast(pass ? '✅ تم إنشاء الحساب' : '✅ تم إنشاء الحساب وإرسال رابط كلمة المرور بالبريد');
  }

  closeUserModal();
  window.parent.postMessage({ type:'rbac:users_updated' }, location.origin);
}
window.saveUser = saveUser;

// ─── USER ACTIONS ─────────────────────────────────────────────
window.toggleUserActive = async function(id) {
  const u = users.find(x => x.id === id); if (!u) return;
  if (u.uid === curUser?.uid) { toast('🚫 لا يمكنك إيقاف حسابك'); return; }
  const active = u.active === false;
  try { await updateDoc(doc(_db, MEMBERS, u.uid), { active }); }
  catch(e) { toast(authMessage(e)); return; }
  u.active = active;
  logActivity('suspend', `${u.active ? 'تفعيل' : 'تعليق'} حساب: ${u.name}`);
  toast(u.active ? '✅ تم تفعيل الحساب' : '⏸ تم تعليق الحساب');
  renderUsers(); renderStats();
};

window.deleteUser = async function(id) {
  const u = users.find(x => x.id === id); if (!u) return;
  if (!confirm(`هل أنت متأكد من حذف "${u.name}"؟ لا يمكن التراجع.`)) return;
  try { await deleteDoc(doc(_db, MEMBERS, u.uid)); }
  catch(e) { toast(authMessage(e)); return; }
  logActivity('delete', `حذف حساب: ${u.name}`);
  toast('🗑 تم الحذف');
  renderUsers(); renderStats();
  window.parent.postMessage({ type:'rbac:users_updated' }, location.origin);
};

// ─── ROLE MODAL ───────────────────────────────────────────────
window.openRoleModal = function() {
  document.getElementById('r-edit-id').value = '';
  document.getElementById('r-name').value    = '';
  document.getElementById('r-level').value   = '50';
  document.getElementById('r-icon').value    = '🔰';
  document.getElementById('r-color').value   = '#4A9EFF';
  document.getElementById('r-desc').value    = '';
  buildRolePermsGrid([]);
  document.getElementById('role-modal-title').textContent = 'إضافة دور جديد';
  document.getElementById('role-modal').classList.add('open');
};

window.editRole = function(roleId) {
  const r = rbacRoles.find(x => x.id === roleId); if (!r) return;
  // Security: can only edit roles strictly below own level (unless manager)
  if (!_canEditRole(r)) {
    toast('🚫 لا يمكنك تعديل هذا الدور — يساويك أو يفوقك في الصلاحيات');
    return;
  }
  document.getElementById('r-edit-id').value = roleId;
  document.getElementById('r-name').value    = r.name;
  document.getElementById('r-level').value   = r.level;
  document.getElementById('r-icon').value    = r.icon;
  document.getElementById('r-color').value   = r.color;
  document.getElementById('r-desc').value    = r.desc;
  buildRolePermsGrid(r.perms.includes('*') ? PERMISSIONS.map(p => p.id) : r.perms);
  document.getElementById('role-modal-title').textContent = 'تعديل الدور';
  document.getElementById('role-modal').classList.add('open');
};

function buildRolePermsGrid(selected) {
  const set  = new Set(selected);
  const grps = [...new Set(PERMISSIONS.map(p => p.group))];
  let html = '';
  grps.forEach(g => {
    html += `<div class="section-label" style="grid-column:1/-1">${escHtml(g)}</div>`;
    PERMISSIONS.filter(p => p.group === g).forEach(p => {
      // manage_roles: only manager can grant; others see it locked
      const isProtectedPerm = p.id === 'manage_roles' && !_isManager();
      html += `<label class="check-row" ${isProtectedPerm ? 'title="فقط المدير العام يمكنه منح هذه الصلاحية"' : ''} style="${escHtml(isProtectedPerm ? 'opacity:0.45;cursor:not-allowed' : '')}">
        <input type="checkbox" value="${escHtml(p.id)}" ${escHtml(set.has(p.id) ? 'checked' : '')} ${escHtml(isProtectedPerm ? 'disabled' : '')} style="accent-color:var(--gold)">
        <span>${escHtml(p.icon)} ${escHtml(p.label)}${escHtml(isProtectedPerm ? ' 🔒' : '')}</span>
      </label>`;
    });
  });
  document.getElementById('r-perms-grid').innerHTML = html;
}

window.saveRole = async function() {
  const eid   = document.getElementById('r-edit-id').value;
  const name  = document.getElementById('r-name').value.trim();
  let   level = parseInt(document.getElementById('r-level').value) || 50;
  const icon  = document.getElementById('r-icon').value.trim() || '🔰';
  const color = document.getElementById('r-color').value;
  const desc  = document.getElementById('r-desc').value.trim();
  let   perms = Array.from(document.querySelectorAll('#r-perms-grid input:checked')).map(c => c.value);
  if (!name) { toast('⚠️ أدخل اسم الدور'); return; }

  // Security: strip manage_roles if editor is not manager
  perms = _sanitizePerms(perms);

  // Security: non-manager cannot create/set a role at or above their own level
  if (!_isManager()) {
    const cap = _myLevel() - 1;
    if (level >= _myLevel()) {
      level = cap;
      toast('⚠️ تم تعديل المستوى — لا يمكنك إنشاء دور بمستوى مساوٍ أو أعلى من مستواك');
    }
  }

  if (eid) {
    const r = rbacRoles.find(x => x.id === eid);
    // Security: can only save roles strictly below own level
    if (!_canEditRole(r)) { toast('🚫 لا يمكنك تعديل هذا الدور'); return; }
    const idx = rbacRoles.findIndex(x => x.id === eid);
    if (idx !== -1) { rbacRoles[idx] = { ...rbacRoles[idx], name, level, icon, color, desc, perms }; }
    logActivity('perm', `تعديل الدور: ${name}`);
    toast('✅ تم تحديث الدور');
  } else {
    const newId = name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now();
    rbacRoles.push({ id:newId, name, level, icon, color, desc, perms, protected:false });
    logActivity('create', `إنشاء دور جديد: ${name}`);
    toast('✅ تم إنشاء الدور');
  }

  await saveRoles();
  closeModal('role-modal');
  renderRoles(); renderMatrix();
  window.parent.postMessage({ type:'rbac:roles_updated', roles: rbacRoles }, location.origin);
};

// ─── MATRIX ───────────────────────────────────────────────────
window.toggleMatrixEdit = function() {
  matrixEditing  = !matrixEditing;
  matrixDraft    = matrixEditing ? {} : null;
  const editBtn  = document.getElementById('matrix-edit-btn');
  const saveBtn  = document.getElementById('matrix-save-btn');
  const hint     = document.getElementById('matrix-edit-hint');
  editBtn.textContent = matrixEditing ? '✕ إلغاء' : '✏️ تعديل';
  saveBtn.style.display = matrixEditing ? '' : 'none';
  hint.textContent = matrixEditing ? '⚠️ وضع التعديل نشط' : '';
  renderMatrix();
};

window.toggleMatrixCell = function(roleId, permId) {
  const targetRole = rbacRoles.find(r => r.id === roleId);
  // Security: must be able to edit the target role
  if (!_canEditRole(targetRole)) {
    toast('🚫 لا يمكنك تعديل صلاحيات هذا الدور');
    return;
  }
  // Security: only manager can grant/revoke manage_roles
  if (permId === 'manage_roles' && !_isManager()) {
    toast('🚫 فقط المدير العام يمكنه منح صلاحية إدارة الأدوار');
    return;
  }
  if (!matrixDraft) matrixDraft = {};
  if (!matrixDraft[roleId]) matrixDraft[roleId] = [...(targetRole?.perms || [])].filter(p => p !== '*');
  const idx = matrixDraft[roleId].indexOf(permId);
  if (idx === -1) matrixDraft[roleId].push(permId);
  else            matrixDraft[roleId].splice(idx, 1);
  renderMatrix();
};

window.saveMatrix = async function() {
  if (!matrixDraft) return;
  Object.entries(matrixDraft).forEach(([roleId, perms]) => {
    const r = rbacRoles.find(x => x.id === roleId);
    // Only save changes to roles the user is allowed to edit
    if (r && _canEditRole(r)) {
      // Strip manage_roles if the editor is not the manager
      r.perms = _sanitizePerms(perms);
    }
  });
  await saveRoles();
  matrixEditing = false; matrixDraft = null;
  document.getElementById('matrix-edit-btn').textContent = '✏️ تعديل';
  document.getElementById('matrix-save-btn').style.display = 'none';
  document.getElementById('matrix-edit-hint').textContent = '';
  renderMatrix();
  logActivity('perm', 'تعديل مصفوفة الصلاحيات');
  toast('✅ تم حفظ التغييرات');
};

// ─── FILTERS ──────────────────────────────────────────────────
window.filterUsers = renderUsers;
window.filterLog   = renderLog;

// ─── LOG ACTIONS ──────────────────────────────────────────────
window.clearLog = async function() {
  if (!confirm('هل تريد مسح سجل النشاط بالكامل؟')) return;
  activityLog = [];
  await setDoc(doc(_db, DB.SETTINGS, 'activity_log'), { entries: [] });
  renderLog(); toast('🗑 تم مسح السجل');
};

// ─── TAB SWITCH ───────────────────────────────────────────────
window.switchTab = function(id, btn) {
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('tab-' + id)?.classList.add('active');
  btn?.classList.add('active');
  if (id === 'matrix')   renderMatrix();
  if (id === 'log')      renderLog();
  if (id === 'password') {
    const sec = document.getElementById('admin-pw-section');
    if (curUser?.roleId === 'manager' && sec) { sec.style.display = ''; _buildAdminPwUserList(); }
  }
};

// ─── MODAL HELPERS ────────────────────────────────────────────
window.closeModal = function(id) {
  document.getElementById(id)?.classList.remove('open');
};

// ─── TOAST ────────────────────────────────────────────────────
function toast(msg) {
  const el = document.getElementById('rbac-toast');
  el.textContent = msg; el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3000);
}
// ─── CHANGE PASSWORD ──────────────────────────────────────────
function rbacCheckPwStrength(pw) {
  const fill = document.getElementById('rbac-pw-fill'); if (!fill) return;
  const s = [/.{8,}/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter(r => r.test(pw)).length;
  fill.style.width = (s * 25) + '%';
  fill.style.background = ['#FF5252','#FF9A3C','#C9A84C','#3DDC84'][s - 1] || '#FF5252';
}
window.rbacCheckPwStrength = rbacCheckPwStrength;

async function changeRbacPassword() {
  const errEl = document.getElementById('pw-rbac-error');
  const okEl  = document.getElementById('pw-rbac-success');
  [errEl, okEl].forEach(el => { if(el) el.style.display = 'none'; });
  const show = (el, msg) => { if(el) { el.textContent = msg; el.style.display = 'block'; } };
  if (!curUser) { show(errEl, '⚠️ لست مسجلاً'); return; }
  const cur   = (document.getElementById('rbac-pw-current')?.value || '').trim();
  const newPw = (document.getElementById('rbac-pw-new')?.value     || '').trim();
  const conf  = (document.getElementById('rbac-pw-confirm')?.value  || '').trim();
  if (!cur)             { show(errEl, '⚠️ أدخل كلمة المرور الحالية'); return; }
  if (newPw.length < MIN_PASSWORD) { show(errEl, `⚠️ كلمة المرور الجديدة ${MIN_PASSWORD} أحرف على الأقل`); return; }
  if (newPw !== conf)   { show(errEl, '❌ كلمة المرور الجديدة غير متطابقة'); return; }
  try {
    await changeOwnPassword(cur, newPw);
    ['rbac-pw-current','rbac-pw-new','rbac-pw-confirm'].forEach(id => {
      const el = document.getElementById(id); if(el) el.value = '';
    });
    const f = document.getElementById('rbac-pw-fill'); if(f) f.style.width = '0';
    logActivity('edit', 'تغيير كلمة مرور الحساب الشخصي');
    show(okEl, '✅ تم تحديث كلمة المرور بنجاح!');
    toast('✅ تم تحديث كلمة المرور');
  } catch(e) { show(errEl, isBadCredentials(e) ? '❌ كلمة المرور الحالية غير صحيحة' : authMessage(e)); }
}
window.changeRbacPassword = changeRbacPassword;

function _buildAdminPwUserList() {
  const sel = document.getElementById('admin-pw-user'); if (!sel) return;
  sel.innerHTML = users.map(u => `<option value="${escHtml(u.uid)}">${escHtml(u.name)} (${escHtml(u.email)})</option>`).join('');
}

// Browsers cannot set someone else's Firebase password; email them a link.
async function adminSendReset() {
  const msgEl = document.getElementById('admin-pw-msg');
  const say = (msg, ok) => { if (msgEl) { msgEl.textContent = msg; msgEl.style.color = ok ? 'var(--green)' : 'var(--red)'; } };
  const u = users.find(x => x.uid === document.getElementById('admin-pw-user')?.value);
  if (!u?.email) { say('⚠️ اختر عضواً'); return; }
  try {
    await sendReset(u.email);
    logActivity('edit', `إرسال رابط كلمة المرور إلى: ${u.name}`);
    say('✅ تم إرسال الرابط إلى ' + u.email, true);
  } catch(e) { say(authMessage(e)); }
}
window.adminSendReset = adminSendReset;

window._rbacToast = toast;

// ─── THEME TOGGLE ─────────────────────────────────────────────
function toggleRbacTheme() {
  const isLight = document.body.classList.toggle('light');
  const btn = document.getElementById('rbac-theme-btn');
  if (btn) btn.textContent = isLight ? '🌙 داكن' : '🌙 فاتح';
  try { localStorage.setItem('atq_rbac_theme', isLight ? 'light' : 'dark'); } catch(_) {}
}
window.toggleRbacTheme = toggleRbacTheme;

// ─── STANDALONE LOGOUT ────────────────────────────────────────
async function doRbacLogout() {
  if (_isInIframe) { window.parent.postMessage('rbac:back', location.origin); return; }
  localStorage.removeItem('atq_rbac_user');
  try { await signOutMember(); } catch(_) {}
  location.reload();
}
window.doRbacLogout = doRbacLogout;

// ─── STANDALONE LOGIN HANDLER ─────────────────────────────────
async function rbacStandaloneLogin() {
  const email = (document.getElementById('rl-user').value || '').trim();
  const p     =  document.getElementById('rl-pass').value || '';
  const btn   = document.getElementById('rl-btn');
  const err   = document.getElementById('login-error-msg');
  err.textContent = '';
  err.classList.remove('ok');
  if (!email || !p) { err.textContent = '⚠️ أدخل البريد الإلكتروني وكلمة المرور'; return; }
  btn.textContent = '...'; btn.disabled = true;
  try {
    const member = await signInMember(email, p);
    if (!await _enterPanel(member, null, 'تسجيل دخول مباشر — RBAC')) {
      err.textContent = '🚫 صلاحياتك لا تسمح بالوصول إلى هذه الصفحة';
    }
  } catch(e) {
    err.textContent = authMessage(e);
  } finally {
    document.getElementById('rl-pass').value = '';
    btn.textContent = 'دخول ←'; btn.disabled = false;
  }
}
window.rbacStandaloneLogin = rbacStandaloneLogin;

window.rbacForgotPassword = async function() {
  const btn = document.getElementById('rl-forgot');
  const msg = document.getElementById('login-error-msg');
  btn.disabled = true;
  const { ok, message } = await requestReset((document.getElementById('rl-user').value || '').trim());
  msg.textContent = message;
  msg.classList.toggle('ok', ok);
  btn.disabled = false;
};

/** Load roles, check access and open the page. False when not allowed. */
async function _enterPanel(member, previousSession, logText) {
  const rs = await getDoc(doc(_db, DB.SETTINGS, 'rbac'));
  if (rs.exists() && rs.data().roles?.length) rbacRoles = rs.data().roles;
  localStorage.setItem('atq_rbac_roles', JSON.stringify(rbacRoles));
  const session = buildSession(member, previousSession);
  localStorage.setItem('atq_rbac_user', JSON.stringify(session));
  if (!canAccessRbacPanel(session, rbacRoles)) return false;
  curUser = session;
  document.getElementById('standalone-login').style.display = 'none';
  _showTopbarUser();
  await loadData();
  renderStats(); renderRoles(); renderMatrix();
  watchMembership(() => { localStorage.removeItem('atq_rbac_user'); signOutMember().finally(() => location.reload()); });
  logActivity('login', logText);
  return true;
}

function _showTopbarUser() {
  if (!curUser) return;
  const role     = rbacRoles.find(r => r.id === curUser.roleId);
  const initials = (curUser.name || '?').split(' ').slice(0,2).map(w=>w[0]).join('');
  document.getElementById('cur-user-display').style.display = 'flex';
  document.getElementById('topbar-avatar').textContent      = initials;
  document.getElementById('topbar-avatar').style.background = (role?.color || '#C9A84C') + '22';
  document.getElementById('topbar-avatar').style.color      = role?.color || '#C9A84C';
  document.getElementById('topbar-name').textContent        = curUser.name;
  document.getElementById('topbar-role').textContent        = role?.name || '—';
  // Show logout button (only in standalone tab, not iframe)
  if (!_isInIframe) {
    const logoutBtn = document.getElementById('rbac-logout-btn');
    if (logoutBtn) logoutBtn.style.display = '';
  }
}

// ─── INIT ─────────────────────────────────────────────────────
const _isInIframe = (() => { try { return window.self !== window.top; } catch(_) { return true; } })();

// Apply saved theme immediately
(function() {
  try {
    // Change 7: default to light theme unless user explicitly chose dark
    const t = localStorage.getItem('atq_rbac_theme');
    if (t !== 'dark') {
      document.body.classList.add('light');
      const btn = document.getElementById('rbac-theme-btn');
      if (btn) btn.textContent = '🌙 داكن';
      if (!t) try { localStorage.setItem('atq_rbac_theme', 'light'); } catch(_) {}
    }
  } catch(_) {}
})();

async function init() {
  let session = null;
  try { session = JSON.parse(localStorage.getItem('atq_rbac_user') || 'null'); } catch(_) {}
  let member = null;
  try { member = await currentMember(); } catch(e) { console.warn('[RBAC] session:', e); }

  if (!_isInIframe) {
    // Same 30-minute idle limit as admin.html
    const idle  = Date.now() - (session?.lastActivity || session?.loginAt || 0);
    const valid = member && session?.uid === member.uid && idle < 30 * 60 * 1000;
    try { if (valid && await _enterPanel(member, session, 'استعادة جلسة تلقائية — RBAC')) return; }
    catch(e) { console.warn('[RBAC] restore:', e); }
    document.getElementById('standalone-login').style.display = 'flex';
    return;
  }

  // Inside admin.html, which has already signed this member in
  try { if (member && await _enterPanel(member, session, 'فتح لوحة إدارة الأعضاء')) return; }
  catch(e) { console.warn('[RBAC] open:', e); }
  document.getElementById('access-denied').style.display = 'flex';
  document.getElementById('tab-bar').style.display = 'none';
  document.getElementById('rbac-main').querySelector('.tab-pane.active')?.classList.remove('active');
}

init();
