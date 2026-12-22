# @maple/calendar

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

- 2d3b301: `useHousehold` says when this device doesn't know the household's time zone (`timeZoneUnknown`)
- @maple/schema@0.13.2

## 0.13.1

### Patch Changes

- 203e35f: `useAppointments` leaves out an appointment this device can't read and sets `unreadable`
- Updated dependencies [9dde570]
  - @maple/schema@0.13.1

## 0.13.0

### Patch Changes

- @maple/schema@0.13.0

## 0.12.0

### Minor Changes

- c073a66: The schema for using earlier steps' results in an automation: a step may have a name, and a text setting may hold `{{name.field}}` and `{{#each list}}…{{/each}}`, which the save check reads. Nothing fills them yet.

### Patch Changes

- Updated dependencies [153041d]
- Updated dependencies [392fca6]
- Updated dependencies [c073a66]
- Updated dependencies [80a2e9e]
  - @maple/schema@0.12.0

## 0.11.0

### Minor Changes

- 127bff4: `@maple/calendar`: React hooks for the calendar API and the household's zone, and `agendaDays` to group appointments into the household's days

### Patch Changes

- Updated dependencies [544605e]
  - @maple/schema@0.11.0
