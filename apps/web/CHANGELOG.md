# @maple/web

## 0.16.0

### Minor Changes

- 32f6dc1: feat: Search email and Get new email, a new `mail` library. Each reads one of your own connected Gmail mailboxes (with `read:mail@self`) and gives only how many emails matched and their ids, never what they say. Get new email finds what arrived since the automation last ran without a problem. The builder has a Mailbox setting (`SETTING_FORMATS.mailbox`) that lists your own mailboxes, a search with unclosed brackets or quotes is refused when it is saved, and the API refuses a mailbox that isn't yours and connected
- 8390f34: feat: a Connections page where people connect their Gmail account, reconnect one that stopped working and disconnect it. It is in the sidebar for people who may connect mail or still have a mailbox.

### Patch Changes

- d2836fb: fix: Connect Gmail and Reconnect show only to someone with `read:mail@self`; anyone can still disconnect a mailbox they have
- cc376fa: fix: the Connections page only goes to Google's own sign-in address and shows an error otherwise, and the Gmail return page keeps the router's history state when it clears the address
- 32f6dc1: fix: the builder's Mailbox setting says "(needs reconnecting)" after a mailbox that needs it
- Updated dependencies [32f6dc1]
- Updated dependencies [1d7ebbe]
- Updated dependencies [8232fd3]
- Updated dependencies [6bfd050]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
- Updated dependencies [8232fd3]
- Updated dependencies [6bfd050]
- Updated dependencies [157e2cc]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
- Updated dependencies [32f6dc1]
  - @maple/schema@0.16.0
  - @maple/library@0.16.0
  - @maple/automations@0.16.0
  - @maple/calendar@0.16.0
  - @maple/connected-apps@0.16.0
  - @maple/identity@0.16.0
  - @maple/team@0.16.0

## 0.15.0

### Minor Changes

- a59c379: feat: an Allow page (`/connect`) that asks a person before a connected app may act for them
- ae595dd: feat: an Apps screen (`/apps`), where people see and disconnect the apps they allowed, and parents register and remove the household's apps
- 6d7740d: feat: an appointment says who saved it, and through which app; resetting a password or removing someone says their connected apps will be disconnected

### Patch Changes

- Updated dependencies [d88209f]
- Updated dependencies [6e63e8b]
- Updated dependencies [82010b1]
  - @maple/connected-apps@0.15.0
  - @maple/identity@0.15.0
  - @maple/schema@0.15.0
  - @maple/automations@0.15.0
  - @maple/calendar@0.15.0
  - @maple/library@0.15.0
  - @maple/team@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [4e8c404]
- Updated dependencies [0523d82]
  - @maple/schema@0.14.0
  - @maple/identity@0.14.0
  - @maple/automations@0.14.0
  - @maple/calendar@0.14.0
  - @maple/library@0.14.0
  - @maple/team@0.14.0

## 0.13.2

### Patch Changes

- c00a147: The calendar says when this device doesn't know the household's time zone, instead of breaking
- Updated dependencies [2d3b301]
  - @maple/calendar@0.13.2
  - @maple/automations@0.13.2
  - @maple/identity@0.13.2
  - @maple/library@0.13.2
  - @maple/schema@0.13.2
  - @maple/team@0.13.2

## 0.13.1

### Patch Changes

- e2e8743: The agenda says when some appointments can't be shown on this device
- Updated dependencies [203e35f]
- Updated dependencies [9dde570]
  - @maple/calendar@0.13.1
  - @maple/schema@0.13.1
  - @maple/automations@0.13.1
  - @maple/identity@0.13.1
  - @maple/library@0.13.1
  - @maple/team@0.13.1

## 0.13.0

### Patch Changes

- e6edb90: feat: "Wait until" pauses an automation until a time of day on the days you choose, such as Tuesday or Thursday at 5:00 PM
- Updated dependencies [e6edb90]
- Updated dependencies [f1cf7fd]
  - @maple/library@0.13.0
  - @maple/automations@0.13.0
  - @maple/identity@0.13.0
  - @maple/calendar@0.13.0
  - @maple/schema@0.13.0
  - @maple/team@0.13.0

## 0.12.0

### Minor Changes

- 153041d: The builder's logic names each step, lists the earlier results a setting may use and puts them in a text, checks placeholders, and writes a card block by block. The builder saves a step's name; the screens for the rest come next.
- f6debed: Chat shows a message's card in place of its text, and marks an automation's messages with its icon and an "Automation" tag.
- 2676934: Automations can post cards in chat, using earlier steps' results. A step has a name, and any text setting can hold `{{name.field}}` and `{{#each list}}…{{/each}}`. An automation is a chat author with its own name, and the new "Post a message" and "Get the day's appointments" actions use these to send a morning summary.

  Reload any Maple tab left open during the update: one still on the previous version stops loading chat, once an automation joins a room it can read, until it is reloaded.

- 392fca6: An automation is a chat author of its own, beside people and agents, and a chat message may carry a card. Each automation gets its chat identity when it is created; none is in a room or posts yet.
- ff971fc: Automations get their own package, `@maple/automations`, like team and calendar: the hooks and the logic for showing and building an automation, ready for a kiosk or mobile screen.

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [2676934]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
- Updated dependencies [ff971fc]
  - @maple/automations@0.12.0
  - @maple/schema@0.12.0
  - @maple/library@0.12.0
  - @maple/calendar@0.12.0
  - @maple/identity@0.12.0
  - @maple/team@0.12.0

## 0.11.0

### Minor Changes

- 127bff4: `@maple/calendar`: React hooks for the calendar API and the household's zone, and `agendaDays` to group appointments into the household's days
- 038d3c8: The Calendar screen's agenda: the household's appointments by day, a panel to set the household's time zone, and a Calendar link in the sidebar.
- e392b31: The appointment form's state: a draft from an appointment or a blank one, turning it into content to save, and placing an issue on its field.
- 7745bb1: The calendar screen's form: add, change and cancel appointments from the agenda

### Patch Changes

- Updated dependencies [544605e]
- Updated dependencies [127bff4]
  - @maple/schema@0.11.0
  - @maple/calendar@0.11.0
  - @maple/identity@0.11.0
  - @maple/library@0.11.0
  - @maple/team@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [6bddfdb]
- Updated dependencies [8c3f2e9]
- Updated dependencies [74ae031]
- Updated dependencies [bbec6ea]
  - @maple/schema@0.10.0
  - @maple/library@0.10.0
  - @maple/identity@0.10.0
  - @maple/team@0.10.0

## 0.9.0

### Minor Changes

- 8e21269: A wait is shown in words, such as "1 minute", and entered as a number with a unit.
- fb57d39: The app shows triggers and actions by their labels, such as "Get the forecast", instead of their code names.

### Patch Changes

- Updated dependencies [8e21269]
- Updated dependencies [4413a27]
  - @maple/library@0.9.0
  - @maple/schema@0.9.0
  - @maple/identity@0.9.0
  - @maple/team@0.9.0

## 0.8.0

### Minor Changes

- 041d8c6: Chat lasts: rooms, threads, reactions, unread and Seen by.

  Chat now has rooms, and a Family room is made for each household. You can reply in a thread, react to a message, see what is new since you last looked, and see who has seen a message. Messages are kept, so they are still there when you come back, and what you wrote on one device shows on another. Agents answer a message in the room where it was asked, and the answer is kept too. Agents answer only where the agent runner runs, which is not the deployed app yet. The old chat, which forgot everything when the page closed, is gone.

### Patch Changes

- Updated dependencies [041d8c6]
  - @maple/schema@0.8.0
  - @maple/identity@0.8.0
  - @maple/library@0.8.0
  - @maple/team@0.8.0

## 0.7.0

### Patch Changes

- 78fe351: The builder warns when an automation may have been saved despite an error, and its Save button shows when it is saving.
- Updated dependencies [477e330]
  - @maple/identity@0.7.0
  - @maple/library@0.7.0
  - @maple/schema@0.7.0
  - @maple/team@0.7.0

## 0.6.1

### Patch Changes

- @maple/identity@0.6.1
  - @maple/library@0.6.1
  - @maple/schema@0.6.1
  - @maple/team@0.6.1

## 0.6.0

### Minor Changes

- bea41ae: An automation's run opens to a timeline: what started it, then each action with its result.

### Patch Changes

- @maple/identity@0.6.0
  - @maple/library@0.6.0
  - @maple/schema@0.6.0
  - @maple/team@0.6.0

## 0.5.0

### Minor Changes

- d1bef01: Automations can be built, switched on, run and read in the app. Triggers and actions come in libraries: the first are `core` (a schedule, and a wait) and `weather` (today's forecast for a place). Each run writes a log as it goes, kept as Parquet files and read with DuckDB. Every event is now a CloudEvent.

### Patch Changes

- Updated dependencies [d1bef01]
  - @maple/schema@0.5.0
  - @maple/library@0.5.0
  - @maple/identity@0.5.0
  - @maple/team@0.5.0

## 0.4.0

### Patch Changes

- @maple/identity@0.4.0
  - @maple/schema@0.4.0
  - @maple/team@0.4.0

## 0.3.0

### Minor Changes

- 2b79972: feat: roles as database rows a person can hold several of, and the team API behind Cognito
- 442eb04: feat: the Team screen, where parents add people, set up their sign-in, change their roles, reset passwords, and remove or restore them

### Patch Changes

- Updated dependencies [2b79972]
- Updated dependencies [442eb04]
  - @maple/identity@0.3.0
  - @maple/schema@0.3.0
  - @maple/team@0.3.0

## 0.2.0

### Minor Changes

- be36a5a: feat: agents as stored definitions, run by Strands in the family chat

### Patch Changes

- Updated dependencies [be36a5a]
  - @maple/identity@0.2.0
  - @maple/schema@0.2.0

## 0.1.1

### Patch Changes

- @maple/identity@0.1.1
  - @maple/schema@0.1.1

## 0.1.0

### Patch Changes

- @maple/identity@0.1.0
  - @maple/schema@0.1.0
