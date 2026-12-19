# Team domain

The Team screen (`/team`): the household's people, and the dialogs that manage them. Needs `read:member@household`. The data comes from `@maple/team`'s hooks; `routes/_layout.tsx` gives `TeamProvider` the session's API client.

- **What is offered:** `hooks/memberActions.ts` is the one place that decides a person's actions, from `MANAGE_PERMISSIONS` and `checkManage` in `@maple/schema`, the same list and rules the API applies. `RoleCheckboxes` disables a role `canAssign` refuses, unless the person already holds it. Never check a role's name.
- **Dialogs** belong to `TeamPage`, not a row, because the list refreshes under them. `FormDialog` (in `~/lib`) is the frame of every form: it can't be closed while a request is pending, since a password may be on its way.
- **Passwords** live only in the mutation's result. `CredentialsDialog` shows it once and closes only with Done, which calls the mutation's `reset()`. `CopyableValue` (in `~/lib`) shows each value with its Copy button. Never copy it into state, a toast, a URL, a log or storage.
- **Errors:** `readError` (in `~/lib`) turns a failure into a message and field errors. It says nothing for a 401 or a changed session, which `SessionProvider` handles.
- **A half-finished add** (the message starts with `ADDED_WITHOUT_SIGN_IN`) replaces the form, so nobody adds the person twice. The list offers Set up sign-in.
- **A failure that may have worked** (`mayHaveWorked`: no usable answer, or a 5xx) says so when adding, setting up sign-in and resetting a password, because the server may have finished. Adding also takes the form away.
- Renaming yourself calls `useSession().refresh()`, so the header and chat show the new name.
- **Focus** goes back to what opened a dialog, or to the page's heading (`hooks/teamHeading.ts`) when that may be gone: after Done, Remove and Restore.
