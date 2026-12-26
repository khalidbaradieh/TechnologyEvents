# Switching the control panel to Firebase sign-in

Do these in order, in the Firebase console, project `techevents-9c954`.
Until step 4 is done the old panel stays live with its public password.

1. **Turn on email sign-in.** Authentication → Sign-in method → Email/Password → Enable.
2. **Create your account.** Authentication → Users → Add user. Use your real
   email and a new password. Copy the **User UID** it shows.
3. **Make yourself the manager.** Firestore → Data → Start collection `members`.
   Document ID: the User UID. Fields:

   | Field    | Type    | Value                        |
   |----------|---------|------------------------------|
   | `name`   | string  | your display name            |
   | `user`   | string  | `admin`                      |
   | `email`  | string  | the email from step 2        |
   | `roleId` | string  | `manager`                    |
   | `active` | boolean | `true`                       |

4. **Publish the rules, then the site, one right after the other.**
   Firestore → Rules: first copy the current rules somewhere safe, then paste
   all of `firestore.rules` and Publish. Then merge this branch into `main` and
   push. The old panel cannot save anything between the two.
5. **Sign in at `/admin.html`, then open `/rbac.html` once.** This saves the role
   lookup the rules need. Until then only the manager has access.
6. **Add your team again** in `/rbac.html`. Leave the password empty to email each
   person a link to choose their own.
7. **Delete the old list.** Firestore → `settings` → delete the `editors`
   document. It holds the old passwords in plain text, so copy any names and
   emails you need for step 6 first.

## Good to know

- Removing a member blocks them at once, but their sign-in account stays in
  Authentication → Users. Delete it there before adding the same email again.
- Only the manager can change roles and the permission matrix.
- Scheduled articles publish while someone allowed to publish has the panel open.
- If you get locked out, fix your `members` document in the console.
- To go back: restore the rules you copied in step 4 and revert the merge.
