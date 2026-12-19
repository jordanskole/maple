---
"@maple/identity": minor
---

feat: check Cognito tokens in code (`cognitoTokenVerifier`): the web app's ID token, or an app's access token, for the API to use in place of the gateway's check

feat: create and delete a Cognito app client for each connected app (`AppClientStore`, `cognitoAppClientStore`, `memoryAppClientStore`)
