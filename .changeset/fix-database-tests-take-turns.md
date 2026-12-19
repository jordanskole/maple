---
"@maple/prisma": patch
"@maple/chat": patch
"@maple/identity": patch
"@maple/agents": patch
"@maple/functions": patch
"@maple/durable-functions": patch
---

test: suites that use the database take turns, so they can't abort each other's transactions
