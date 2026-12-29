// ================================================================
// assets/js/password-eye.js — the eye button inside a password box.
// The password is hidden by default. It hides again when anything is
// sent, saved, opened or closed, so it never stays visible.
// ================================================================
const icon = extra => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>${extra}</svg>`;
const EYE = icon(''), EYE_OFF = icon('<path d="M4 3l16 18"/>');
const boxes = [...document.querySelectorAll('.pw-box')].map(box => ({ input: box.querySelector('input'), btn: box.appendChild(document.createElement('button')) }));

function set({ input, btn }, shown) {
  input.type = shown ? 'text' : 'password';
  btn.innerHTML = shown ? EYE_OFF : EYE;
  btn.title = shown ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور';
  btn.setAttribute('aria-label', btn.title);
}
const hideAll = () => boxes.forEach(b => { if (b.input.type !== 'password') set(b, false); });

for (const b of boxes) {
  b.btn.type = 'button'; b.btn.className = 'pw-eye';
  b.input.setAttribute('autocapitalize', 'off'); b.input.setAttribute('autocorrect', 'off'); b.input.spellcheck = false;
  set(b, false);
  b.btn.addEventListener('click', () => { set(b, b.input.type === 'password'); b.input.focus(); });
  b.input.addEventListener('keydown', e => { if (e.key === 'Enter') hideAll(); }, true);
}
document.addEventListener('submit', hideAll, true);
document.addEventListener('click', e => { if (e.target.closest?.('button, a') && !e.target.closest('.pw-eye')) hideAll(); }, true);
addEventListener('pagehide', hideAll);
