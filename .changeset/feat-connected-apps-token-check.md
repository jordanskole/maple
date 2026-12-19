---
"@maple/identity": minor
---

feat: check Cognito tokens in code (`cognitoTokenVerifier`): the web app's ID token, or an app's access token, for the API to use in place of the gateway's check

feat: create and delete a Cognito app client for each connected app (`AppClientStore`, `cognitoAppClientStore`, `memoryAppClientStore`)

feat: the pre token generation trigger gives a registered app a token only for a person who has allowed it, and answers event versions 1 and 2. An unexpected failure no longer shows its details to the app signing in
