---
"@maple/schema": minor
---

feat: two mail permissions. `read:mail@self` lets a person connect their own mailbox and use it in automations; parents have it and kids do not. `read:mail@owner` is for agents, to read their owner's connected mailboxes, and no starter role holds it

feat: `isSafeSearch` checks that a mail search has balanced parentheses and quotes and no curly braces
