---
"@maple/schema": minor
---

feat: two mail permissions. `read:mail@self` lets a person connect their own mailbox and use it in automations; parents have it and kids do not. `read:mail@owner` is for agents, to read their owner's connected mailboxes, and no starter role holds it

feat: `isSafeSearch` checks that a mail search is safe to wrap in a group of our own: parentheses balance, every quoted phrase closes, and there are no curly braces. Brackets inside a quoted phrase must balance within the phrase, so `subject:"(no subject)"` is accepted and `"(" a) OR (b ")"` is refused

feat: no agent gets mail yet. `permissionsForNewAgent` drops `read:mail@self` and `read:mail@owner` instead of widening or copying them, so `canCreateWith` refuses mail on create, and `canGrant` refuses mail too. `read:mail@owner` stays in the catalog, to be granted explicitly once the one-owner check exists
