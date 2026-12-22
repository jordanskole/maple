# @maple/prisma

## 0.16.0

### Minor Changes

- cfae6cf: feat: `Mailbox` and `MailboxConnectAttempt` tables, and `mailboxes.ts` to connect, list, disconnect and look up a person's mail accounts. Existing roles named `parent` gain `read:mail@self`. The migration only adds, so the previous release keeps working

### Patch Changes

- Updated dependencies [32f6dc1]
- Updated dependencies [1d7ebbe]
- Updated dependencies [8232fd3]
- Updated dependencies [6bfd050]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
- Updated dependencies [8232fd3]
- Updated dependencies [6bfd050]
- Updated dependencies [157e2cc]
- Updated dependencies [32f6dc1]
  - @maple/schema@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies [82010b1]
  - @maple/schema@0.15.0

## 0.14.0

### Minor Changes

- bd12e7a: feat: store connected apps and who allowed them (`App` and `AppGrant`, `apps.ts`), and the app an appointment version was saved through

### Patch Changes

- Updated dependencies [4e8c404]
  - @maple/schema@0.14.0

## 0.13.2

### Patch Changes

- @maple/schema@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [9dde570]
  - @maple/schema@0.13.1

## 0.13.0

### Patch Changes

- f1cf7fd: test: suites that use the database take turns, so they can't abort each other's transactions
- f1f6e05: fix: wait between retries when two changes conflict, instead of giving up with an error while the first is still saving
- @maple/schema@0.13.0

## 0.12.0

### Minor Changes

- 2676934: Automations can post cards in chat, using earlier steps' results. A step has a name, and any text setting can hold `{{name.field}}` and `{{#each list}}…{{/each}}`. An automation is a chat author with its own name, and the new "Post a message" and "Get the day's appointments" actions use these to send a morning summary.

  Reload any Maple tab left open during the update: one still on the previous version stops loading chat, once an automation joins a room it can read, until it is reloaded.

- 392fca6: An automation is a chat author of its own, beside people and agents, and a chat message may carry a card. Each automation gets its chat identity when it is created; none is in a room or posts yet.

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
  - @maple/schema@0.12.0

## 0.11.0

### Minor Changes

- 42c08da: Parents settle the household's zone and kids read the calendar; named save refusals, removed people kept off new appointments, stored extensions kept on change; read and set the household's zone and name calendar members

### Patch Changes

- Updated dependencies [544605e]
  - @maple/schema@0.11.0

## 0.10.0

### Minor Changes

- 74ae031: Appointments are stored as versions: save one, find it, and list a household's by date, sorted by when each starts. A household has a time zone; one from before this has none until someone sets it, and holds no appointments until then. `add-member --new-household` now needs `--time-zone`. Existing parents get the two calendar permissions.

### Patch Changes

- Updated dependencies [6bddfdb]
- Updated dependencies [8c3f2e9]
- Updated dependencies [74ae031]
  - @maple/schema@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [4413a27]
  - @maple/schema@0.9.0

## 0.8.0

### Minor Changes

- 041d8c6: Chat lasts: rooms, threads, reactions, unread and Seen by.

  Chat now has rooms, and a Family room is made for each household. You can reply in a thread, react to a message, see what is new since you last looked, and see who has seen a message. Messages are kept, so they are still there when you come back, and what you wrote on one device shows on another. Agents answer a message in the room where it was asked, and the answer is kept too. Agents answer only where the agent runner runs, which is not the deployed app yet. The old chat, which forgot everything when the page closed, is gone.

### Patch Changes

- Updated dependencies [041d8c6]
  - @maple/schema@0.8.0

## 0.7.0

### Patch Changes

- @maple/schema@0.7.0

## 0.6.1

### Patch Changes

- @maple/schema@0.6.1

## 0.6.0

### Patch Changes

- @maple/schema@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [d1bef01]
  - @maple/schema@0.5.0

## 0.4.0

### Patch Changes

- @maple/schema@0.4.0

## 0.3.0

### Minor Changes

- 2b79972: feat: roles as database rows a person can hold several of, and the team API behind Cognito

### Patch Changes

- Updated dependencies [2b79972]
- Updated dependencies [442eb04]
  - @maple/schema@0.3.0

## 0.2.0

### Minor Changes

- be36a5a: feat: agents as stored definitions, run by Strands in the family chat

### Patch Changes

- Updated dependencies [be36a5a]
  - @maple/schema@0.2.0

## 0.1.1

### Patch Changes

- @maple/schema@0.1.1

## 0.1.0

### Patch Changes

- @maple/schema@0.1.0
