# @maple/datasets

## 0.16.0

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

- @maple/schema@0.13.0

## 0.12.0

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

### Minor Changes

- d1bef01: Automations can be built, switched on, run and read in the app. Triggers and actions come in libraries: the first are `core` (a schedule, and a wait) and `weather` (today's forecast for a place). Each run writes a log as it goes, kept as Parquet files and read with DuckDB. Every event is now a CloudEvent.

### Patch Changes

- Updated dependencies [d1bef01]
  - @maple/schema@0.5.0
