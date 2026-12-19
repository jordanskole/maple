---
"@maple/infra": patch
---

fix: the redirect from `www` to the main domain keeps the query, so an app's request (`/connect?client_id=…`) arrives whole
