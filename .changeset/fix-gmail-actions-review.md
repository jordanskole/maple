---
"@maple/schema": patch
"@maple/library": patch
---

fix: saving an automation whose step settings can't be read as JSON Schema now fails instead of skipping the mailbox ownership check. The mail actions check what the household returns with `MailIdsSchema`, and a `searchEmail` step may ask for at most `MAX_SEARCH_RESULTS` (100), the most the household's `searchMail` accepts
