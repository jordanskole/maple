---
"@maple/schema": patch
---

fix: a redirect address on the person's own machine is checked as it was typed, so `http://127.1/cb`, `http://LOCALHOST/cb` and other spellings the URL parser rewrites are refused
