// ================================================================
// modules/auth.js — Firebase Authentication for the control panel
//
// Passwords live only in Firebase Authentication. A person can use the
// panel when BOTH are true:
//   1. they can sign in with email + password, and
//   2. an active document exists at members/{their auth uid}.
// firestore.rules enforces the same thing on the server; the checks in
// the pages only decide what to show.
// ================================================================

import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, initializeAuth, inMemoryPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updatePassword, reauthenticateWithCredential, EmailAuthProvider,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { doc, getDoc, getDocs, collection, onSnapshot }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { FIREBASE_CONFIG } from '/config.js';
import { app, db } from '/modules/firebase.js';

export const auth = getAuth(app);
export const MEMBERS = 'members';
export const MIN_PASSWORD = 8;

// ── Remove passwords that older versions left in this browser ─────
(function _purgeLegacyPasswords() {
  try {
    localStorage.removeItem('atq_user_passwords');
    const eds = JSON.parse(localStorage.getItem('atq_editors') || 'null');
    if (Array.isArray(eds)) {
      localStorage.setItem('atq_editors', JSON.stringify(eds.map(({ pass, ...rest }) => rest)));
    }
  } catch (_) { localStorage.removeItem('atq_editors'); }
})();

// Inline onclick handlers need a numeric id; use the stored one, or derive
// a stable one for members created by hand in the Firebase console.
function _numericId(data, uid) {
  if (Number.isFinite(data.id)) return data.id;
  let h = 7;
  for (const ch of uid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function memberFromSnap(snap) {
  const { pass, ...data } = snap.data();
  return { ...data, uid: snap.id, id: _numericId(data, snap.id), user: data.user || data.email || snap.id };
}

/** Load a member; null when missing or suspended. */
export async function loadMember(uid) {
  const snap = await getDoc(doc(db, MEMBERS, uid));
  if (!snap.exists() || snap.data().active !== true || !snap.data().roleId) return null;
  return memberFromSnap(snap);
}

export async function listMembers() {
  const snap = await getDocs(collection(db, MEMBERS));
  return snap.docs.map(memberFromSnap);
}

/** Session object used by the RBAC engine. Holds no secrets. */
export function buildSession(m, previous) {
  return {
    id: m.id, uid: m.uid, username: m.user, name: m.name || m.user, roleId: m.roleId,
    customPerms: m.customPerms || null, addPerms: m.addPerms || null,
    denyPerms: m.denyPerms || null, allowedCats: m.allowedCats || null,
    loginAt: previous?.loginAt || Date.now(), lastActivity: Date.now(),
  };
}

/** Sign in and return the member. Throws { code } on any failure. */
export async function signInMember(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  let member = null;
  try { member = await loadMember(cred.user.uid); }
  catch (e) { await signOut(auth); throw e; }
  if (!member) {
    await signOut(auth);
    throw Object.assign(new Error('not a member'), { code: 'atq/not-a-member' });
  }
  return member;
}

/** Member for an already signed-in browser, or null. */
export async function currentMember() {
  await auth.authStateReady();
  return auth.currentUser ? loadMember(auth.currentUser.uid) : null;
}

/** Calls back once if this member is removed or suspended while signed in. */
export function watchMembership(onRevoked, onChange = () => {}) {
  const uid = auth.currentUser?.uid;
  if (!uid) return () => {};
  let done = false;
  const stop = onSnapshot(doc(db, MEMBERS, uid), snap => {
    if (done) return;
    if (snap.exists() && snap.data().active === true) { onChange(memberFromSnap(snap)); return; }
    done = true; stop?.(); onRevoked();
  }, () => {});
  return stop;
}

export const signOutMember = async () => { await signOut(auth); _exit.postMessage('signed-out'); };

/**
 * Create a sign-in account without replacing the current user's session.
 * Uses a throwaway app instance because the SDK signs in whoever it creates.
 */
export async function createSignIn(email, password) {
  const temp = initializeApp(FIREBASE_CONFIG, 'create-member-' + Date.now());
  try {
    const tempAuth = initializeAuth(temp, { persistence: inMemoryPersistence });
    const cred = await createUserWithEmailAndPassword(tempAuth, email, password);
    return cred.user.uid;
  } finally { await deleteApp(temp); }
}

export function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)) + 'aA1!';
}

export const sendReset = email => sendPasswordResetEmail(auth, email);

/**
 * "Forgot password" from a login page. Resolves to { ok, message } and never
 * reveals whether the email has an account.
 */
export async function requestReset(email) {
  const sent = { ok: true, message: 'إن كان لهذا البريد حساب، فسيصلك رابط لاختيار كلمة مرور جديدة. تحقق أيضاً من البريد غير المرغوب فيه' };
  if (!email) return { ok: false, message: 'اكتب بريدك الإلكتروني في الحقل أعلاه أولاً' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: authMessage({ code: 'auth/invalid-email' }) };
  try { await sendReset(email); return sent; }
  catch (e) { return e?.code === 'auth/user-not-found' ? sent : { ok: false, message: authMessage(e) }; }
}

export async function changeOwnPassword(current, next) {
  const user = auth.currentUser;
  if (!user) throw Object.assign(new Error('signed out'), { code: 'auth/user-token-expired' });
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
  await updatePassword(user, next);
}

const _MESSAGES = {
  'auth/invalid-credential':     'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  'auth/wrong-password':         'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  'auth/user-not-found':         'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  'auth/invalid-email':          'أدخل بريداً إلكترونياً صحيحاً',
  'auth/user-disabled':          'هذا الحساب موقوف',
  'auth/too-many-requests':      '⏳ محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً',
  'auth/network-request-failed': 'تعذّر الاتصال. تحقق من الإنترنت',
  'auth/operation-not-allowed':  'تسجيل الدخول بالبريد غير مفعّل في Firebase',
  'auth/configuration-not-found':'خدمة Authentication غير مفعّلة في Firebase',
  'auth/email-already-in-use':   'يوجد حساب بهذا البريد. احذفه من Firebase Authentication أولاً إن أردت إعادة إنشائه',
  'auth/weak-password':          'كلمة المرور ضعيفة',
  'auth/user-token-expired':     'انتهت الجلسة. سجّل الدخول مجدداً',
  'atq/not-a-member':            'هذا الحساب ليس عضواً نشطاً في لوحة التحكم',
  'permission-denied':           'ليس لديك صلاحية لهذا الإجراء',
};
export const isBadCredentials = e =>
  ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(e?.code);
export const authMessage = e => _MESSAGES[e?.code] || 'خطأ: ' + (e?.message || e);

// ── One sign-in for the panel and the members page ──────────────
// Leaving either page, here or in another tab, leaves both.
const _exit = new BroadcastChannel('atq-exit');
export function watchSignOut(onSignedOut) {
  let here = !!auth.currentUser, done = false;
  const leave = () => {
    if (done || !here) return;
    done = true;
    try { localStorage.removeItem('atq_rbac_user'); } catch (_) { /* private mode */ }
    onSignedOut();
  };
  _exit.addEventListener('message', leave);
  onAuthStateChanged(auth, user => { if (user) here = true; else if (here) leave(); });
}
