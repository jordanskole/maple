---
"@maple/functions": patch
---

fix: `GET /v1/mailboxes` reads the Google client only for someone with `read:mail@self`, and a failed read counts as Gmail not being available instead of failing the list. The client is kept for the container once read
