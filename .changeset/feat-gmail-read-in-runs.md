---
"@maple/schema": minor
"@maple/durable-functions": minor
"@maple/functions": patch
---

feat: an automation run can read mail. `HouseholdAccess` gains `searchMail` and `newMail`, which return message IDs from a mailbox of whoever saved the automation's version, only while they are still in the household, hold `read:mail@self` and have it connected. "New" means since the start of the automation's last successful run, or the past day on its first. A token Google refuses, or one that is missing, marks the mailbox "Needs reconnecting". Runs started from the local API use its mailbox tokens and dev Google client
