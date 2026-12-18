---
"@maple/prisma": minor
"@maple/library": minor
"@maple/automations": minor
"@maple/functions": minor
"@maple/durable-functions": minor
"@maple/web": minor
---

Automations can post cards in chat, using earlier steps' results. A step has a name, and any text setting can hold `{{name.field}}` and `{{#each list}}…{{/each}}`. An automation is a chat author with its own name, and the new "Post a message" and "Get the day's appointments" actions use these to send a morning summary.

Reload any Maple tab left open during the update: one still on the previous version stops loading chat, once an automation joins a room it can read, until it is reloaded.
