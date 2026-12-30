// ================================================================
// assets/js/admin-tabs.js — A page of the panel in parts, one shown at a time.
// The tabs are #<name>-tab-<part>, their parts #<name>-part-<part>. A tab whose
// data-perm the member does not hold is hidden (admin.js), and never opened.
// ================================================================
const $ = id => document.getElementById(id);

/** Returns show(part): opens it, or the first part this member may open. */
export function partTabs(name, parts, opened = () => {}) {
  const tab = p => $(`${name}-tab-${p}`), may = () => parts.filter(p => tab(p) && !tab(p).classList.contains('rbac-hidden'));
  let now = parts[0];
  const show = (part = now) => {
    const open = may();
    now = open.includes(part) ? part : open[0];
    for (const p of parts) {
      if (!tab(p)) continue;
      tab(p).setAttribute('aria-selected', p === now);
      tab(p).tabIndex = p === now ? 0 : -1;
      const part = $(`${name}-part-${p}`);
      if (part) part.hidden = p !== now; // tabs may also share one panel, drawn again for each
    }
    if (now) opened(now);
  };
  $(`${name}-tabs`)?.addEventListener('keydown', e => {
    const step = { ArrowLeft: 1, ArrowRight: -1 }[e.key], open = may(), at = open.findIndex(p => tab(p) === e.target); // right to left
    if (!step || at < 0) return;
    e.preventDefault();
    show(open[(at + step + open.length) % open.length]);
    tab(now).focus();
  });
  return show;
}
