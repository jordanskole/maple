---
"@maple/durable-functions": patch
---

fix: when Parameter Store won't give a mailbox's token or the Google client (access denied, throttling), the step fails with "The mailbox's token couldn't be read." or "Gmail's settings couldn't be read." instead of the store's own message, which names ARNs, so the household's run log never shows it
