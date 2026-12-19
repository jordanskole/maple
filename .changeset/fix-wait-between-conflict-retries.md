---
"@maple/prisma": patch
---

fix: wait between retries when two changes conflict, instead of giving up with an error while the first is still saving
