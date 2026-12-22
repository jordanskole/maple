---
"@maple/schema": patch
---

fix: `fieldsWithFormat` throws when the format it is asked for sits anywhere but on a top-level field (a nullable field under `anyOf`, a union of params, a list or a nested object), so the mailbox ownership check can't pass a mailbox it never saw
