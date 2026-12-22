---
"@maple/schema": patch
"@maple/durable-functions": patch
---

fix: `MailIds` comes from a Zod schema, `MailIdsSchema`, which refuses more than `MAX_MAIL_IDS` (500) ids, the most one search returns. The most `searchMail` accepts is a shared constant, `MAX_SEARCH_RESULTS` (100)
