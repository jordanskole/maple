# @maple/identity

## 0.16.0

### Patch Changes

- Updated dependencies [32f6dc1]
- Updated dependencies [1d7ebbe]
- Updated dependencies [8232fd3]
- Updated dependencies [cfae6cf]
- Updated dependencies [6bfd050]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
- Updated dependencies [8232fd3]
- Updated dependencies [6bfd050]
- Updated dependencies [157e2cc]
- Updated dependencies [32f6dc1]
  - @maple/schema@0.16.0
  - @maple/prisma@0.16.0

## 0.15.0

### Minor Changes

- 6e63e8b: feat: signing in from an app's request (`/connect`) comes back to that request, which is kept in that tab only

### Patch Changes

- Updated dependencies [82010b1]
  - @maple/schema@0.15.0
  - @maple/prisma@0.15.0

## 0.14.0

### Minor Changes

- 0523d82: feat: check Cognito tokens in code (`cognitoTokenVerifier`): the web app's ID token, or an app's access token, for the API to use in place of the gateway's check

  feat: create and delete a Cognito app client for each connected app (`AppClientStore`, `cognitoAppClientStore`, `memoryAppClientStore`)

  feat: the pre token generation trigger gives a registered app a token only for a person who has allowed it, and answers event versions 1 and 2. An unexpected failure no longer shows its details to the app signing in

### Patch Changes

- Updated dependencies [bd12e7a]
- Updated dependencies [4e8c404]
  - @maple/prisma@0.14.0
  - @maple/schema@0.14.0

## 0.13.2

### Patch Changes

- @maple/prisma@0.13.2
  - @maple/schema@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [9dde570]
  - @maple/schema@0.13.1
  - @maple/prisma@0.13.1

## 0.13.0

### Patch Changes

- f1cf7fd: test: suites that use the database take turns, so they can't abort each other's transactions
- Updated dependencies [f1cf7fd]
- Updated dependencies [f1f6e05]
  - @maple/prisma@0.13.0
  - @maple/schema@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [2676934]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
  - @maple/schema@0.12.0
  - @maple/prisma@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [544605e]
- Updated dependencies [42c08da]
  - @maple/schema@0.11.0
  - @maple/prisma@0.11.0

## 0.10.0

### Minor Changes

- 74ae031: Appointments are stored as versions: save one, find it, and list a household's by date, sorted by when each starts. A household has a time zone; one from before this has none until someone sets it, and holds no appointments until then. `add-member --new-household` now needs `--time-zone`. Existing parents get the two calendar permissions.

### Patch Changes

- Updated dependencies [6bddfdb]
- Updated dependencies [8c3f2e9]
- Updated dependencies [74ae031]
  - @maple/schema@0.10.0
  - @maple/prisma@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [4413a27]
  - @maple/schema@0.9.0
  - @maple/prisma@0.9.0

## 0.8.0

### Minor Changes

- 041d8c6: Chat lasts: rooms, threads, reactions, unread and Seen by.

  Chat now has rooms, and a Family room is made for each household. You can reply in a thread, react to a message, see what is new since you last looked, and see who has seen a message. Messages are kept, so they are still there when you come back, and what you wrote on one device shows on another. Agents answer a message in the room where it was asked, and the answer is kept too. Agents answer only where the agent runner runs, which is not the deployed app yet. The old chat, which forgot everything when the page closed, is gone.

### Patch Changes

- Updated dependencies [041d8c6]
  - @maple/schema@0.8.0
  - @maple/prisma@0.8.0

## 0.7.0

### Patch Changes

- 477e330: Database tests no longer delete every row when their setup fails.
- @maple/prisma@0.7.0
  - @maple/schema@0.7.0

## 0.6.1

### Patch Changes

- @maple/prisma@0.6.1
  - @maple/schema@0.6.1

## 0.6.0

### Patch Changes

- @maple/prisma@0.6.0
  - @maple/schema@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [d1bef01]
  - @maple/schema@0.5.0
  - @maple/prisma@0.5.0

## 0.4.0

### Patch Changes

- @maple/prisma@0.4.0
  - @maple/schema@0.4.0

## 0.3.0

### Minor Changes

- 2b79972: feat: roles as database rows a person can hold several of, and the team API behind Cognito
- 442eb04: feat: the Team screen, where parents add people, set up their sign-in, change their roles, reset passwords, and remove or restore them

### Patch Changes

- Updated dependencies [2b79972]
- Updated dependencies [442eb04]
  - @maple/prisma@0.3.0
  - @maple/schema@0.3.0

## 0.2.0

### Minor Changes

- be36a5a: feat: agents as stored definitions, run by Strands in the family chat

### Patch Changes

- Updated dependencies [be36a5a]
  - @maple/prisma@0.2.0
  - @maple/schema@0.2.0

## 0.1.1

### Patch Changes

- @maple/prisma@0.1.1
  - @maple/schema@0.1.1

## 0.1.0

### Patch Changes

- @maple/prisma@0.1.0
  - @maple/schema@0.1.0
