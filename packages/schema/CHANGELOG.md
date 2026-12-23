# @maple/schema

## 0.16.0

### Minor Changes

- 32f6dc1: feat: Search email and Get new email, a new `mail` library. Each reads one of your own connected Gmail mailboxes (with `read:mail@self`) and gives only how many emails matched and their ids, never what they say. Get new email finds what arrived since the automation last ran without a problem. The builder has a Mailbox setting (`SETTING_FORMATS.mailbox`) that lists your own mailboxes, a search with unclosed brackets or quotes is refused when it is saved, and the API refuses a mailbox that isn't yours and connected
- 1d7ebbe: feat: two mail permissions. `read:mail@self` lets a person connect their own mailbox and use it in automations; parents have it and kids do not. `read:mail@owner` is for agents, to read their owner's connected mailboxes, and no starter role holds it

  feat: `isSafeSearch` checks that a mail search is safe to wrap in a group of our own: parentheses balance, every quoted phrase closes, and there are no curly braces. Brackets inside a quoted phrase must balance within the phrase, so `subject:"(no subject)"` is accepted and `"(" a) OR (b ")"` is refused

  feat: no agent gets mail yet. `permissionsForNewAgent` drops `read:mail@self` and `read:mail@owner` instead of widening or copying them, so `canCreateWith` refuses mail on create, and `canGrant` refuses mail too. `read:mail@owner` stays in the catalog, to be granted explicitly once the one-owner check exists

- 8232fd3: feat: the mailbox API. `GET /v1/mailboxes` lists your own mailboxes, `POST /v1/mailboxes/gmail/start` and `/finish` connect a Gmail account (with `read:mail@self`), and `DELETE /v1/mailboxes/:id` disconnects one, revoking maple's access at Google only when nobody else has the address connected. Removing a person disconnects their mailboxes. The request and response shapes are in `@maple/schema` (`api/mailboxes.ts`)
- 6bfd050: feat: an automation run can read mail. `HouseholdAccess` gains `searchMail` and `newMail`, which return message IDs from a mailbox of whoever saved the automation's version, only while they are still in the household, hold `read:mail@self` and have it connected. "New" means since the start of the automation's last successful run, or the past day on its first. A token Google refuses, or one that is missing, marks the mailbox "Needs reconnecting". Runs started from the local API use its mailbox tokens and dev Google client

### Patch Changes

- 32f6dc1: fix: saving an automation whose step settings can't be read as JSON Schema now fails instead of skipping the mailbox ownership check. The mail actions check what the household returns with `MailIdsSchema`, and a `searchEmail` step may ask for at most `MAX_SEARCH_RESULTS` (100), the most the household's `searchMail` accepts
- 32f6dc1: fix: `fieldsWithFormat` throws when the format it is asked for sits anywhere but on a top-level field (a nullable field under `anyOf`, a union of params, a list or a nested object), so the mailbox ownership check can't pass a mailbox it never saw
- 8232fd3: fix: disconnecting a mailbox deletes its token only after Google accepts the revoke (or when none is needed because another connected mailbox has the address). If the revoke fails, the mailbox stays disconnected, the token is kept and the API answers with an error, so trying again revokes with the kept token; a crash before the delete is repeated the same way. Removing a person logs a failed revoke and leaves that token stored. The start request's `origin` is capped at 2048 characters and the start response's `url` must be a URL.
- 6bfd050: fix: `MailIds` comes from a Zod schema, `MailIdsSchema`, which refuses more than `MAX_MAIL_IDS` (500) ids, the most one search returns. The most `searchMail` accepts is a shared constant, `MAX_SEARCH_RESULTS` (100)
- 157e2cc: fix: a search with Gmail's curly-brace "either of" is refused with "Use OR rather than curly braces in a search." instead of being told it can't use earlier steps' results, and the search description says so. `fieldsWithFormat` keeps the underlying error as its `cause`
- 32f6dc1: refactor: `fieldsWithFormat` finds the fields of a given setting format; a mailbox id that isn't a UUID is refused as not your mailbox

## 0.15.0

### Patch Changes

- 82010b1: fix: a redirect address is refused when its host or port isn't written the way a URL parser keeps it (`https://A.example`, `http://127.1`, a default port, a leading zero), because an app's request would then never match it

## 0.14.0

### Minor Changes

- 4e8c404: feat: the shapes and permissions for connected apps (`APP_SCOPES`, `read:app`, `create:app` and `remove:app` for parents), and an appointment names who saved it

## 0.13.2

No changes in this release.

## 0.13.1

### Patch Changes

- 9dde570: `AppointmentListReadSchema`: a client reads each listed appointment on its own and flags the ones it can't

## 0.13.0

No changes in this release.

## 0.12.0

### Minor Changes

- 153041d: The builder's logic names each step, lists the earlier results a setting may use and puts them in a text, checks placeholders, and writes a card block by block. The builder saves a step's name; the screens for the rest come next.
- 392fca6: An automation is a chat author of its own, beside people and agents, and a chat message may carry a card. Each automation gets its chat identity when it is created; none is in a room or posts yet.
- c073a66: The schema for using earlier steps' results in an automation: a step may have a name, and a text setting may hold `{{name.field}}` and `{{#each list}}…{{/each}}`, which the save check reads. Nothing fills them yet.
- 80a2e9e: The automation runner fills a step's settings with earlier steps' results, and lets an action post in chat and read the household's calendar. The "Post a message" and "Get the day's appointments" actions are written but can't be picked yet.

## 0.11.0

### Minor Changes

- 544605e: A household settings permission (`update:household@household`), kids see the calendar, and the calendar and household API shapes

## 0.10.0

### Minor Changes

- 6bddfdb: The shape of an appointment: wall-clock times in a time zone, all-day, timed or time-to-be-decided, and when each one happens. The schedule trigger's time zone check now comes from `@maple/schema`.
- 8c3f2e9: The `Calendar.Appointment.Confirmed` event, which names an appointment and its version and nothing else, and two permissions: `read:calendar@household` and `update:calendar@household`. New households' parents get both.
- 74ae031: Appointments are stored as versions: save one, find it, and list a household's by date, sorted by when each starts. A household has a time zone; one from before this has none until someone sets it, and holds no appointments until then. `add-member --new-household` now needs `--time-zone`. Existing parents get the two calendar permissions.

## 0.9.0

### Minor Changes

- 4413a27: Every trigger and action has a label, what people see instead of its type.

## 0.8.0

### Minor Changes

- 041d8c6: Chat lasts: rooms, threads, reactions, unread and Seen by.

  Chat now has rooms, and a Family room is made for each household. You can reply in a thread, react to a message, see what is new since you last looked, and see who has seen a message. Messages are kept, so they are still there when you come back, and what you wrote on one device shows on another. Agents answer a message in the room where it was asked, and the answer is kept too. Agents answer only where the agent runner runs, which is not the deployed app yet. The old chat, which forgot everything when the page closed, is gone.

## 0.7.0

No changes in this release.

## 0.6.1

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

### Minor Changes

- d1bef01: Automations can be built, switched on, run and read in the app. Triggers and actions come in libraries: the first are `core` (a schedule, and a wait) and `weather` (today's forecast for a place). Each run writes a log as it goes, kept as Parquet files and read with DuckDB. Every event is now a CloudEvent.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- 2b79972: feat: roles as database rows a person can hold several of, and the team API behind Cognito
- 442eb04: feat: the Team screen, where parents add people, set up their sign-in, change their roles, reset passwords, and remove or restore them

## 0.2.0

### Minor Changes

- be36a5a: feat: agents as stored definitions, run by Strands in the family chat

## 0.1.1

No changes in this release.

## 0.1.0

No changes in this release.
