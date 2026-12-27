// ================================================================
// assets/js/site-forms.js — Shared by the contact form, the newsletter
// and the comments: messages, the busy button, and robot traps.
// ================================================================

const MIN_MS = 2500; // nobody fills a form faster than this
const _opened = new WeakMap();

export const startClock = form => _opened.set(form, Date.now());
/** Robots fill the hidden field, or send at once. They are told it worked. */
export const isRobot = form => !!form.elements.website?.value || Date.now() - (_opened.get(form) ?? 0) < MIN_MS;

/** Show a message under the form; '' removes it. */
export function tell(form, text, bad = false) {
  const el = form.querySelector('.form-note');
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle('bad', bad);
}

/** Lock the button while sending. Returns the function that unlocks it. */
export function busy(form, label) {
  const btn = form.querySelector('[type=submit]'), old = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  return () => { btn.disabled = false; btn.textContent = old; };
}
