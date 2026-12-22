# @maple/gmail

Google's side of the Gmail connection: the OAuth calls (authorize URL, code exchange, refresh, revoke), the profile and message-list calls, PKCE helpers, the `newMailQuery` search wrapper, and the `SecretStore` for refresh tokens (SSM in the cloud, files locally). Used by the API (`apps/functions`) and the automation runner (`apps/durable-functions`).

- Every Google reply goes through a Zod schema where it is received. Every call takes `fetchImpl` last and times out after 10 seconds.
- **Never log, or put in an error, a token, an address, a search or Google's response body.** Errors name the call and the HTTP status only. A test checks it.
- `invalid_grant` on refresh throws `GmailRefused`: the person must reconnect.
- `isSafeSearch` lives in `@maple/schema`; validate with it before calling `newMailQuery`, which only wraps.
- Secret names are `/maple/members/<member>/gmail/<mailbox>`; the Google client is at `/maple/google/oauth-client`.
