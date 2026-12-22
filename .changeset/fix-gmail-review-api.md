---
"@maple/functions": patch
"@maple/schema": patch
---

fix: disconnecting a mailbox deletes its token only after Google accepts the revoke (or when none is needed because another connected mailbox has the address). If the revoke fails, the mailbox stays disconnected, the token is kept and the API answers with an error, so trying again revokes with the kept token; a crash before the delete is repeated the same way. Removing a person logs a failed revoke and leaves that token stored. The start request's `origin` is capped at 2048 characters and the start response's `url` must be a URL.
