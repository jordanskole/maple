---
"@maple/infra": minor
"@maple/durable-functions": minor
---

feat: Gmail's secrets in Parameter Store. The API's main Lambda may read, write and delete members' mailbox tokens and read the Google client, and gets `WEB_URLS`; the reactor may read both. `deploy:secrets` also uploads the live Google client (`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) when both are set, and never the dev one
