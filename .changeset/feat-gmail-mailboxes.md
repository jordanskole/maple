---
"@maple/prisma": minor
---

feat: `Mailbox` and `MailboxConnectAttempt` tables, and `mailboxes.ts` to connect, list, disconnect and look up a person's mail accounts. Existing roles named `parent` gain `read:mail@self`. The migration only adds, so the previous release keeps working
