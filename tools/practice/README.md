# Practice copy

The whole site on this computer with an empty database of its own. Nothing here
reaches the live site.

1. Needs Node, Java 21 and `npm i -g firebase-tools`.
2. `firebase emulators:start --project demo-te --only auth,firestore`
3. In another window: `node tools/practice/server.mjs`
4. Open http://127.0.0.1:5177. The emulator's own page, http://127.0.0.1:4000,
   adds sign-in accounts and records (a manager is a record in `members`, named
   by the account's UID, with `roleId: manager` and `active: true`).

`NO_API=1` tries the site without `/api/data`; `NO_SMALL_PHOTOS=1` without resized photos.
