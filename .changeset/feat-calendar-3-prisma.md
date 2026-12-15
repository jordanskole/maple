---
"@maple/prisma": minor
"@maple/schema": minor
"@maple/identity": minor
"@maple/durable-functions": patch
---

Appointments are stored as versions: save one, find it, and list a household's by date, sorted by when each starts. A household has a time zone; one from before this has none until someone sets it, and holds no appointments until then. `add-member --new-household` now needs `--time-zone`. Existing parents get the two calendar permissions.
