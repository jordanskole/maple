---
"@maple/schema": minor
"@maple/library": minor
"@maple/automations": minor
"@maple/functions": minor
"@maple/web": minor
---

feat: Search email and Get new email, a new `mail` library. Each reads one of your own connected Gmail mailboxes (with `read:mail@self`) and gives only how many emails matched and their ids, never what they say. Get new email finds what arrived since the automation last ran without a problem. The builder has a Mailbox setting (`SETTING_FORMATS.mailbox`) that lists your own mailboxes, a search with unclosed brackets or quotes is refused when it is saved, and the API refuses a mailbox that isn't yours and connected
