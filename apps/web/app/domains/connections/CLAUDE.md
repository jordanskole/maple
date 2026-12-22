# Connections domain

The mail accounts a person connected to maple (Gmail for now). The screens are Connections (`/connections`) and the page Google sends the browser back to (`/connections/gmail`). The design is `docs/superpowers/specs/2026-12-18-gmail-design.md`, section 2.

- **Mailboxes are the caller's own.** The API lists only theirs. The sidebar link shows with `read:mail@self` or while `useMailboxes` lists one that isn't disconnected.
- **Disconnected mailboxes are hidden**, but the API still lists them, so a person who disconnected everything may still be sent here.
- **Connect and Reconnect need `read:mail@self`** (`useSession().can`); Disconnect needs only a sign-in, so someone who lost it can still disconnect. For someone with it, **`gmailAvailable: false`** means the deployment has no Google client (or it couldn't be read): the page says so and has no button. The API sends `false` to anyone without it too, and the page doesn't say "isn't set up" to them.
- **Connect and Reconnect are the same call**: `start` with `window.location.origin`, then go to the address it returns.
- **Disconnect asks first, and the mailbox stays until the server confirms.** A failure shows in the dialog, which offers Retry; the row is never removed beforehand.
- **The return page** (`GmailReturnPage`) clears `code`, `state` and `error` from the address bar before it posts, and posts once, even under StrictMode (a ref guards the effect). With an `error`, or without a code, it posts nothing. It then calls `onDone(failed)`; the route sends the person to `/connections`, with `?notice=failed` if it failed.
