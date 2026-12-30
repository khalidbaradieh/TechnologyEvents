// ================================================================
// assets/js/admin-copy.js — The stories the panel read last, kept in
// this browser. Every story read costs one of the 50,000 free database
// reads a day, so opening the panel reads them all only when something
// changed since (settings/rev, see modules/rev.js).
// Whenever it is not certain that the copy is right, it is not used.
// ================================================================

const NAME = 'atq-panel', AT = '/panel-stories', KEEP_MS = 3 * 3600e3;

/** One at a time across all open tabs, in order. */
const _turn = job => navigator.locks.request(NAME, job);
const _open = () => caches.open(NAME);
const _read = async () => (await (await _open()).match(AT))?.json();
/** Plain values only: a database date would not come back from JSON as it was. */
const _json = v => JSON.stringify(v, function (k, x) {
  if (typeof this[k]?.toMillis === 'function') throw new Error('not plain');
  return x;
});
const _save = async copy => (await _open()).put(AT, new Response(_json(copy)));
const _drop = async () => { try { await (await _open()).delete(AT); } catch (_) { /* nothing kept */ } };

async function _change(edit) {
  try {
    await _turn(async () => {
      try {
        const copy = await _read();
        if (copy && edit(copy) !== false) await _save(copy);
      } catch (e) { console.warn('[Copy]', e); await _drop(); }
    });
  } catch (_) { /* this browser keeps no copy */ }
}

/** The stories as [record name, story], if nothing changed since `rev`; otherwise null.
 *  Only for the member who read them (`uid`): their own drafts are among them. */
export async function storiesAt(rev, uid) {
  try {
    const copy = rev ? await _turn(_read) : null;
    return copy?.rev === rev && copy.uid === uid && Date.now() - copy.at < KEEP_MS ? copy.docs : null;
  } catch (_) { return null; }
}

/** `rev` must have been read before the stories, so a change in between is noticed. */
export async function keepStories(rev, uid, docs) {
  try { await _turn(async () => { try { await _drop(); if (rev) await _save({ rev, uid, at: Date.now(), docs }); } catch (e) { console.warn('[Copy]', e); await _drop(); } }); }
  catch (_) { /* this browser keeps no copy */ }
}

/** This panel saved a story, or deleted it (null). */
export const storySaved = (name, story) => _change(copy => {
  const i = copy.docs.findIndex(([n]) => n === name);
  if (i >= 0) copy.docs.splice(i, 1);
  if (story) copy.docs.push([name, story]);
});

/** The change was this panel's own: the copy already has it, unless another came first. */
export const copyFollows = (before, now) => _change(copy => {
  if (!now || copy.rev !== before) return false;
  copy.rev = now;
});
