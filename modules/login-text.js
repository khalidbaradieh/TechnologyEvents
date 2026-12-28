// ================================================================
// modules/login-text.js — Wording of the sign-in page.
// Edited in the panel (إعدادات النظام), shown by login.html.
// ================================================================
export const LOGIN_DEFAULTS = {
  brand:      'العلوم والتقنية',
  title:      'تسجيل الدخول إلى لوحة التحكم',
  userLabel:  'البريد الإلكتروني',
  passLabel:  'كلمة المرور',
  button:     'دخول إلى لوحة التحكم',
  error:      'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  hint:       '',
};

// Wording saved before sign-in moved to email. Swapped for the new defaults,
// and any saved hint that shows a login is dropped.
const OLD = {
  userLabel: 'اسم المستخدم',
  error:     'اسم المستخدم أو كلمة المرور غير صحيحة',
};
export function cleanLoginText(saved) {
  const s = { ...(saved || {}) };
  if (s.userLabel === OLD.userLabel)          s.userLabel = LOGIN_DEFAULTS.userLabel;
  if (s.error === OLD.error)                  s.error     = LOGIN_DEFAULTS.error;
  if (/admin\s*\/\s*\S+/i.test(s.hint || '')) s.hint      = '';
  return s;
}
