---
"@maple/schema": patch
---

fix: a redirect address with an empty port or a port with a leading zero (`http://localhost:/cb`, `https://a.example:080/cb`) is refused, because the URL parser rewrites it
