---
"@maple/gmail": patch
---

fix: `revoke` counts a token Google already holds invalid (`invalid_token`) as revoked, so disconnecting a mailbox whose access was removed at Google can finish
