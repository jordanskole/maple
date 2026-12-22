---
"@maple/schema": minor
---

feat: two mail permissions. `read:mail@self` lets a person connect their own mailbox and use it in automations; parents have it and kids do not. `read:mail@owner` is for agents, to read their owner's connected mailboxes, and no starter role holds it

feat: `isSafeSearch` checks that a mail search is safe to wrap in a group of our own: parentheses balance, every quoted phrase closes, and there are no curly braces. Brackets inside a quoted phrase must balance within the phrase, so `subject:"(no subject)"` is accepted and `"(" a) OR (b ")"` is refused

feat: a new agent never gets mail from the copy rule. `permissionsForNewAgent` drops the creator's `read:mail@self` instead of widening it to `read:mail@owner`, so `canCreateWith` refuses mail on create. `read:mail@owner` stays in the catalog, to be granted explicitly once the one-owner check exists
