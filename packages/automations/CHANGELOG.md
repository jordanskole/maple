# @maple/automations

## 0.16.0

### Minor Changes

- 32f6dc1: feat: Search email and Get new email, a new `mail` library. Each reads one of your own connected Gmail mailboxes (with `read:mail@self`) and gives only how many emails matched and their ids, never what they say. Get new email finds what arrived since the automation last ran without a problem. The builder has a Mailbox setting (`SETTING_FORMATS.mailbox`) that lists your own mailboxes, a search with unclosed brackets or quotes is refused when it is saved, and the API refuses a mailbox that isn't yours and connected

### Patch Changes

- 32f6dc1: refactor: `fieldsWithFormat` finds the fields of a given setting format; a mailbox id that isn't a UUID is refused as not your mailbox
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

## 0.15.0

### Patch Changes

- Updated dependencies [82010b1]
  - @maple/schema@0.15.0
  - @maple/library@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [4e8c404]
  - @maple/schema@0.14.0
  - @maple/library@0.14.0

## 0.13.2

### Patch Changes

- @maple/library@0.13.2
  - @maple/schema@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [9dde570]
  - @maple/schema@0.13.1
  - @maple/library@0.13.1

## 0.13.0

### Minor Changes

- e6edb90: feat: "Wait until" pauses an automation until a time of day on the days you choose, such as Tuesday or Thursday at 5:00 PM

### Patch Changes

- Updated dependencies [e6edb90]
  - @maple/library@0.13.0
  - @maple/schema@0.13.0

## 0.12.0

### Minor Changes

- 153041d: The builder's logic names each step, lists the earlier results a setting may use and puts them in a text, checks placeholders, and writes a card block by block. The builder saves a step's name; the screens for the rest come next.
- 2676934: Automations can post cards in chat, using earlier steps' results. A step has a name, and any text setting can hold `{{name.field}}` and `{{#each list}}…{{/each}}`. An automation is a chat author with its own name, and the new "Post a message" and "Get the day's appointments" actions use these to send a morning summary.

  Reload any Maple tab left open during the update: one still on the previous version stops loading chat, once an automation joins a room it can read, until it is reloaded.

- ff971fc: Automations get their own package, `@maple/automations`, like team and calendar: the hooks and the logic for showing and building an automation, ready for a kiosk or mobile screen.

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [2676934]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
  - @maple/schema@0.12.0
  - @maple/library@0.12.0
