# @maple/functions

## 0.16.0

### Minor Changes

- 32f6dc1: feat: Search email and Get new email, a new `mail` library. Each reads one of your own connected Gmail mailboxes (with `read:mail@self`) and gives only how many emails matched and their ids, never what they say. Get new email finds what arrived since the automation last ran without a problem. The builder has a Mailbox setting (`SETTING_FORMATS.mailbox`) that lists your own mailboxes, a search with unclosed brackets or quotes is refused when it is saved, and the API refuses a mailbox that isn't yours and connected
- 8232fd3: feat: the mailbox API. `GET /v1/mailboxes` lists your own mailboxes, `POST /v1/mailboxes/gmail/start` and `/finish` connect a Gmail account (with `read:mail@self`), and `DELETE /v1/mailboxes/:id` disconnects one, revoking maple's access at Google only when nobody else has the address connected. Removing a person disconnects their mailboxes. The request and response shapes are in `@maple/schema` (`api/mailboxes.ts`)

### Patch Changes

- 6bfd050: feat: an automation run can read mail. `HouseholdAccess` gains `searchMail` and `newMail`, which return message IDs from a mailbox of whoever saved the automation's version, only while they are still in the household, hold `read:mail@self` and have it connected. "New" means since the start of the automation's last successful run, or the past day on its first. A token Google refuses, or one that is missing, marks the mailbox "Needs reconnecting". Runs started from the local API use its mailbox tokens and dev Google client
- d2836fb: fix: `GET /v1/mailboxes` reads the Google client only for someone with `read:mail@self`, and a failed read counts as Gmail not being available instead of failing the list. The client is kept for the container once read
- 8232fd3: fix: disconnecting a mailbox deletes its token only after Google accepts the revoke (or when none is needed because another connected mailbox has the address). If the revoke fails, the mailbox stays disconnected, the token is kept and the API answers with an error, so trying again revokes with the kept token; a crash before the delete is repeated the same way. Removing a person logs a failed revoke and leaves that token stored. The start request's `origin` is capped at 2048 characters and the start response's `url` must be a URL.
- 32f6dc1: refactor: `fieldsWithFormat` finds the fields of a given setting format; a mailbox id that isn't a UUID is refused as not your mailbox
- Updated dependencies [32f6dc1]
- Updated dependencies [1d7ebbe]
- Updated dependencies [8232fd3]
- Updated dependencies [cfae6cf]
- Updated dependencies [736f58e]
- Updated dependencies [6bfd050]
- Updated dependencies [14c5567]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
- Updated dependencies [8232fd3]
- Updated dependencies [c9e162f]
- Updated dependencies [6bfd050]
- Updated dependencies [157e2cc]
- Updated dependencies [32f6dc1]
- Updated dependencies [6bfd050]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
  - @maple/schema@0.16.0
  - @maple/library@0.16.0
  - @maple/prisma@0.16.0
  - @maple/gmail@0.16.0
  - @maple/durable-functions@0.16.0
  - @maple/chat@0.16.0
  - @maple/datasets@0.16.0
  - @maple/identity@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies [6e63e8b]
- Updated dependencies [82010b1]
  - @maple/identity@0.15.0
  - @maple/schema@0.15.0
  - @maple/durable-functions@0.15.0
  - @maple/chat@0.15.0
  - @maple/datasets@0.15.0
  - @maple/library@0.15.0
  - @maple/prisma@0.15.0

## 0.14.0

### Minor Changes

- b5dc576: feat: check tokens in the API's own Lambdas, and let a connected app act for a person who allowed it, limited to its scopes and to what that person holds now

  feat: resetting a person's password, or removing them, disconnects their apps, and restoring them does not bring the apps back

  feat: appointments say which connected app saved them

  feat: routes to register, list and remove a household's connected apps, and for each person to allow, list and disconnect their own

### Patch Changes

- 4e8c404: feat: the shapes and permissions for connected apps (`APP_SCOPES`, `read:app`, `create:app` and `remove:app` for parents), and an appointment names who saved it
- Updated dependencies [bd12e7a]
- Updated dependencies [4e8c404]
- Updated dependencies [0523d82]
  - @maple/prisma@0.14.0
  - @maple/schema@0.14.0
  - @maple/identity@0.14.0
  - @maple/durable-functions@0.14.0
  - @maple/chat@0.14.0
  - @maple/datasets@0.14.0
  - @maple/library@0.14.0

## 0.13.2

### Patch Changes

- @maple/durable-functions@0.13.2
  - @maple/chat@0.13.2
  - @maple/datasets@0.13.2
  - @maple/identity@0.13.2
  - @maple/library@0.13.2
  - @maple/prisma@0.13.2
  - @maple/schema@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [9dde570]
  - @maple/schema@0.13.1
  - @maple/durable-functions@0.13.1
  - @maple/chat@0.13.1
  - @maple/datasets@0.13.1
  - @maple/identity@0.13.1
  - @maple/library@0.13.1
  - @maple/prisma@0.13.1

## 0.13.0

### Patch Changes

- f1cf7fd: test: suites that use the database take turns, so they can't abort each other's transactions
- Updated dependencies [e6edb90]
- Updated dependencies [f1cf7fd]
- Updated dependencies [12cdb5f]
- Updated dependencies [f1f6e05]
  - @maple/library@0.13.0
  - @maple/durable-functions@0.13.0
  - @maple/prisma@0.13.0
  - @maple/chat@0.13.0
  - @maple/identity@0.13.0
  - @maple/datasets@0.13.0
  - @maple/schema@0.13.0

## 0.12.0

### Minor Changes

- 2676934: Automations can post cards in chat, using earlier steps' results. A step has a name, and any text setting can hold `{{name.field}}` and `{{#each list}}…{{/each}}`. An automation is a chat author with its own name, and the new "Post a message" and "Get the day's appointments" actions use these to send a morning summary.

  Reload any Maple tab left open during the update: one still on the previous version stops loading chat, once an automation joins a room it can read, until it is reloaded.

- 392fca6: An automation is a chat author of its own, beside people and agents, and a chat message may carry a card. Each automation gets its chat identity when it is created; none is in a room or posts yet.
- c073a66: The schema for using earlier steps' results in an automation: a step may have a name, and a text setting may hold `{{name.field}}` and `{{#each list}}…{{/each}}`, which the save check reads. Nothing fills them yet.

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [2676934]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
  - @maple/schema@0.12.0
  - @maple/prisma@0.12.0
  - @maple/library@0.12.0
  - @maple/durable-functions@0.12.0
  - @maple/chat@0.12.0
  - @maple/datasets@0.12.0
  - @maple/identity@0.12.0

## 0.11.0

### Minor Changes

- 51624b3: The household routes (read it, set its time zone) and the calendar API: list by the household's days, read, add, change and cancel appointments, and the people to choose from

### Patch Changes

- Updated dependencies [544605e]
- Updated dependencies [42c08da]
  - @maple/schema@0.11.0
  - @maple/prisma@0.11.0
  - @maple/durable-functions@0.11.0
  - @maple/chat@0.11.0
  - @maple/datasets@0.11.0
  - @maple/identity@0.11.0
  - @maple/library@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [6bddfdb]
- Updated dependencies [8c3f2e9]
- Updated dependencies [74ae031]
- Updated dependencies [bbec6ea]
  - @maple/schema@0.10.0
  - @maple/library@0.10.0
  - @maple/prisma@0.10.0
  - @maple/identity@0.10.0
  - @maple/durable-functions@0.10.0
  - @maple/chat@0.10.0
  - @maple/datasets@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [8e21269]
- Updated dependencies [4413a27]
  - @maple/library@0.9.0
  - @maple/schema@0.9.0
  - @maple/durable-functions@0.9.0
  - @maple/chat@0.9.0
  - @maple/datasets@0.9.0
  - @maple/identity@0.9.0
  - @maple/prisma@0.9.0

## 0.8.0

### Minor Changes

- 041d8c6: Chat lasts: rooms, threads, reactions, unread and Seen by.

  Chat now has rooms, and a Family room is made for each household. You can reply in a thread, react to a message, see what is new since you last looked, and see who has seen a message. Messages are kept, so they are still there when you come back, and what you wrote on one device shows on another. Agents answer a message in the room where it was asked, and the answer is kept too. Agents answer only where the agent runner runs, which is not the deployed app yet. The old chat, which forgot everything when the page closed, is gone.

### Patch Changes

- Updated dependencies [041d8c6]
  - @maple/schema@0.8.0
  - @maple/prisma@0.8.0
  - @maple/datasets@0.8.0
  - @maple/chat@0.8.0
  - @maple/identity@0.8.0
  - @maple/durable-functions@0.8.0
  - @maple/library@0.8.0

## 0.7.0

### Patch Changes

- 477e330: Database tests no longer delete every row when their setup fails.
- Updated dependencies [477e330]
  - @maple/durable-functions@0.7.0
  - @maple/identity@0.7.0
  - @maple/datasets@0.7.0
  - @maple/library@0.7.0
  - @maple/prisma@0.7.0
  - @maple/schema@0.7.0

## 0.6.1

### Patch Changes

- 34f1b69: A test checks that the run log's Lambda is never shipped with the dev sign-in.
- @maple/durable-functions@0.6.1
  - @maple/datasets@0.6.1
  - @maple/identity@0.6.1
  - @maple/library@0.6.1
  - @maple/prisma@0.6.1
  - @maple/schema@0.6.1

## 0.6.0

### Patch Changes

- 9743a60: A run is shown as finished only once its results are in the log. A page opened just as a run ended could show "done" without them, and never look again.
- @maple/durable-functions@0.6.0
  - @maple/datasets@0.6.0
  - @maple/identity@0.6.0
  - @maple/library@0.6.0
  - @maple/prisma@0.6.0
  - @maple/schema@0.6.0

## 0.5.0

### Minor Changes

- d1bef01: Automations can be built, switched on, run and read in the app. Triggers and actions come in libraries: the first are `core` (a schedule, and a wait) and `weather` (today's forecast for a place). Each run writes a log as it goes, kept as Parquet files and read with DuckDB. Every event is now a CloudEvent.

### Patch Changes

- Updated dependencies [d1bef01]
  - @maple/schema@0.5.0
  - @maple/library@0.5.0
  - @maple/datasets@0.5.0
  - @maple/durable-functions@0.5.0
  - @maple/identity@0.5.0
  - @maple/prisma@0.5.0

## 0.4.0

### Patch Changes

- @maple/identity@0.4.0
  - @maple/prisma@0.4.0
  - @maple/schema@0.4.0

## 0.3.0

### Minor Changes

- 2b79972: feat: roles as database rows a person can hold several of, and the team API behind Cognito
- 442eb04: feat: the Team screen, where parents add people, set up their sign-in, change their roles, reset passwords, and remove or restore them

### Patch Changes

- Updated dependencies [2b79972]
- Updated dependencies [442eb04]
  - @maple/identity@0.3.0
  - @maple/prisma@0.3.0
  - @maple/schema@0.3.0
