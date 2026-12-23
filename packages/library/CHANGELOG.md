# @maple/library

## 0.16.0

### Minor Changes

- 32f6dc1: feat: Search email and Get new email, a new `mail` library. Each reads one of your own connected Gmail mailboxes (with `read:mail@self`) and gives only how many emails matched and their ids, never what they say. Get new email finds what arrived since the automation last ran without a problem. The builder has a Mailbox setting (`SETTING_FORMATS.mailbox`) that lists your own mailboxes, a search with unclosed brackets or quotes is refused when it is saved, and the API refuses a mailbox that isn't yours and connected

### Patch Changes

- 32f6dc1: fix: a search made only of spaces is refused, and a search is saved without its surrounding spaces
- 32f6dc1: fix: saving an automation whose step settings can't be read as JSON Schema now fails instead of skipping the mailbox ownership check. The mail actions check what the household returns with `MailIdsSchema`, and a `searchEmail` step may ask for at most `MAX_SEARCH_RESULTS` (100), the most the household's `searchMail` accepts
- 157e2cc: fix: a search with Gmail's curly-brace "either of" is refused with "Use OR rather than curly braces in a search." instead of being told it can't use earlier steps' results, and the search description says so. `fieldsWithFormat` keeps the underlying error as its `cause`
- 32f6dc1: fix: a mail search that holds a result from an earlier step (`{{…}}`) is refused with "A search can't use results from earlier steps." rather than a message about brackets
- 32f6dc1: refactor: Get new email's cap is `MAX_MAIL_IDS` from `@maple/schema`, the most email ids one search returns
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

### Minor Changes

- e6edb90: feat: "Wait until" pauses an automation until a time of day on the days you choose, such as Tuesday or Thursday at 5:00 PM

### Patch Changes

- @maple/schema@0.13.0

## 0.12.0

### Minor Changes

- 2676934: Automations can post cards in chat, using earlier steps' results. A step has a name, and any text setting can hold `{{name.field}}` and `{{#each list}}…{{/each}}`. An automation is a chat author with its own name, and the new "Post a message" and "Get the day's appointments" actions use these to send a morning summary.

  Reload any Maple tab left open during the update: one still on the previous version stops loading chat, once an automation joins a room it can read, until it is reloaded.

- 80a2e9e: The automation runner fills a step's settings with earlier steps' results, and lets an action post in chat and read the household's calendar. The "Post a message" and "Get the day's appointments" actions are written but can't be picked yet.

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
  - @maple/schema@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [544605e]
  - @maple/schema@0.11.0

## 0.10.0

### Minor Changes

- bbec6ea: Describe the `Calendar.Appointment.Confirmed` trigger in a `calendar` library. It is not installed yet: it joins `libraries` when something first emits the event.

### Patch Changes

- 6bddfdb: The shape of an appointment: wall-clock times in a time zone, all-day, timed or time-to-be-decided, and when each one happens. The schedule trigger's time zone check now comes from `@maple/schema`.
- Updated dependencies [6bddfdb]
- Updated dependencies [8c3f2e9]
- Updated dependencies [74ae031]
  - @maple/schema@0.10.0

## 0.9.0

### Minor Changes

- 4413a27: Every trigger and action has a label, what people see instead of its type.

### Patch Changes

- 8e21269: A wait is shown in words, such as "1 minute", and entered as a number with a unit.
- Updated dependencies [4413a27]
  - @maple/schema@0.9.0

## 0.8.0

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

### Minor Changes

- d1bef01: Automations can be built, switched on, run and read in the app. Triggers and actions come in libraries: the first are `core` (a schedule, and a wait) and `weather` (today's forecast for a place). Each run writes a log as it goes, kept as Parquet files and read with DuckDB. Every event is now a CloudEvent.

### Patch Changes

- Updated dependencies [d1bef01]
  - @maple/schema@0.5.0
