// ================================================================
// modules/session.js — The panel's session in this browser.
// Firebase decides who is signed in; what is stored here only tracks
// idle time and tells the pages what to show. It holds no secrets.
// ================================================================
import { currentMember, signOutMember } from '/modules/auth.js';

const KEY = 'atq_rbac_user', IDLE_MS = 30 * 60 * 1000; // 30 minutes

export const LOGIN_PAGE = '/login.html', PANEL_PAGE = '/admin.html';
export const goToLogin = (why = '') => location.replace(LOGIN_PAGE + (why && '#' + why));

export function isSessionValid(session) {
  if (!session || !session.loginAt) return false;
  return Date.now() - (session.lastActivity || session.loginAt) < IDLE_MS;
}

/** { member, session } when signed in and not idle too long. Otherwise signs out and returns null. */
export async function openSession() {
  let session = null;
  try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { /* damaged */ }
  const member = await currentMember();
  if (member && isSessionValid(session) && session.uid === member.uid) return { member, session };
  localStorage.removeItem(KEY);
  await signOutMember();
  return null;
}
