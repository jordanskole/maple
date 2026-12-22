# @maple/gmail

## 0.16.0

### Minor Changes

- 736f58e: feat: new `@maple/gmail` package with the Google OAuth, profile and message-list calls, the search wrapper and the SSM and file secret stores

### Patch Changes

- c9e162f: fix: `revoke` counts a token Google already holds invalid (`invalid_token`) as revoked, so disconnecting a mailbox whose access was removed at Google can finish
