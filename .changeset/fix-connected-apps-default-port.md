---
"@maple/schema": patch
---

fix: a redirect address with its scheme's default port (`https://a.example:443/cb`, `http://localhost:80/cb`) is refused, because many OAuth libraries drop that port and would then never match it
