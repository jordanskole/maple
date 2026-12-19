---
"@maple/schema": patch
---

fix: a redirect address is refused when its host or port isn't written the way a URL parser keeps it (`https://A.example`, `http://127.1`, a default port, a leading zero), because an app's request would then never match it
