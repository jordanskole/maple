# @maple/durable-functions

## 0.15.0

### Patch Changes

- Updated dependencies [82010b1]
  - @maple/schema@0.15.0
  - @maple/chat@0.15.0
  - @maple/datasets@0.15.0
  - @maple/library@0.15.0
  - @maple/prisma@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [bd12e7a]
- Updated dependencies [4e8c404]
  - @maple/prisma@0.14.0
  - @maple/schema@0.14.0
  - @maple/chat@0.14.0
  - @maple/datasets@0.14.0
  - @maple/library@0.14.0

## 0.13.2

### Patch Changes

- @maple/chat@0.13.2
  - @maple/datasets@0.13.2
  - @maple/library@0.13.2
  - @maple/prisma@0.13.2
  - @maple/schema@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [9dde570]
  - @maple/schema@0.13.1
  - @maple/chat@0.13.1
  - @maple/datasets@0.13.1
  - @maple/library@0.13.1
  - @maple/prisma@0.13.1

## 0.13.0

### Minor Changes

- e6edb90: feat: "Wait until" pauses an automation until a time of day on the days you choose, such as Tuesday or Thursday at 5:00 PM

### Patch Changes

- f1cf7fd: test: suites that use the database take turns, so they can't abort each other's transactions
- 12cdb5f: fix: stop a run that is waiting when its automation is switched off
- Updated dependencies [e6edb90]
- Updated dependencies [f1cf7fd]
- Updated dependencies [f1f6e05]
  - @maple/library@0.13.0
  - @maple/prisma@0.13.0
  - @maple/chat@0.13.0
  - @maple/datasets@0.13.0
  - @maple/schema@0.13.0

## 0.12.0

### Minor Changes

- 2676934: Automations can post cards in chat, using earlier steps' results. A step has a name, and any text setting can hold `{{name.field}}` and `{{#each list}}…{{/each}}`. An automation is a chat author with its own name, and the new "Post a message" and "Get the day's appointments" actions use these to send a morning summary.

  Reload any Maple tab left open during the update: one still on the previous version stops loading chat, once an automation joins a room it can read, until it is reloaded.

- 392fca6: An automation is a chat author of its own, beside people and agents, and a chat message may carry a card. Each automation gets its chat identity when it is created; none is in a room or posts yet.
- 80a2e9e: The automation runner fills a step's settings with earlier steps' results, and lets an action post in chat and read the household's calendar. The "Post a message" and "Get the day's appointments" actions are written but can't be picked yet.

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [2676934]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
  - @maple/schema@0.12.0
  - @maple/prisma@0.12.0
  - @maple/library@0.12.0
  - @maple/chat@0.12.0
  - @maple/datasets@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [544605e]
- Updated dependencies [42c08da]
  - @maple/schema@0.11.0
  - @maple/prisma@0.11.0
  - @maple/datasets@0.11.0
  - @maple/library@0.11.0

## 0.10.0

### Patch Changes

- 74ae031: Appointments are stored as versions: save one, find it, and list a household's by date, sorted by when each starts. A household has a time zone; one from before this has none until someone sets it, and holds no appointments until then. `add-member --new-household` now needs `--time-zone`. Existing parents get the two calendar permissions.
- Updated dependencies [6bddfdb]
- Updated dependencies [8c3f2e9]
- Updated dependencies [74ae031]
- Updated dependencies [bbec6ea]
  - @maple/schema@0.10.0
  - @maple/library@0.10.0
  - @maple/prisma@0.10.0
  - @maple/datasets@0.10.0

## 0.9.0

### Patch Changes

- 4413a27: Every trigger and action has a label, what people see instead of its type.
- Updated dependencies [8e21269]
- Updated dependencies [4413a27]
  - @maple/library@0.9.0
  - @maple/schema@0.9.0
  - @maple/datasets@0.9.0
  - @maple/prisma@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [041d8c6]
  - @maple/schema@0.8.0
  - @maple/prisma@0.8.0
  - @maple/datasets@0.8.0
  - @maple/library@0.8.0

## 0.7.0

### Patch Changes

- 477e330: Database tests no longer delete every row when their setup fails.
- @maple/datasets@0.7.0
  - @maple/library@0.7.0
  - @maple/prisma@0.7.0
  - @maple/schema@0.7.0

## 0.6.1

### Patch Changes

- @maple/datasets@0.6.1
  - @maple/library@0.6.1
  - @maple/prisma@0.6.1
  - @maple/schema@0.6.1

## 0.6.0

### Patch Changes

- @maple/datasets@0.6.0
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
  - @maple/prisma@0.5.0

## 0.4.0

### Patch Changes

- @maple/prisma@0.4.0
  - @maple/schema@0.4.0

## 0.3.0

### Minor Changes

- 2b79972: feat: roles as database rows a person can hold several of, and the team API behind Cognito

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
