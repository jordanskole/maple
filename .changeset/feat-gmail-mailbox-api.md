---
"@maple/functions": minor
"@maple/schema": minor
---

feat: the mailbox API. `GET /v1/mailboxes` lists your own mailboxes, `POST /v1/mailboxes/gmail/start` and `/finish` connect a Gmail account (with `read:mail@self`), and `DELETE /v1/mailboxes/:id` disconnects one, revoking maple's access at Google only when nobody else has the address connected. Removing a person disconnects their mailboxes. The request and response shapes are in `@maple/schema` (`api/mailboxes.ts`)
