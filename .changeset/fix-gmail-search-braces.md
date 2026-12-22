---
"@maple/library": patch
"@maple/schema": patch
---

fix: a search with Gmail's curly-brace "either of" is refused with "Use OR rather than curly braces in a search." instead of being told it can't use earlier steps' results, and the search description says so. `fieldsWithFormat` keeps the underlying error as its `cause`
