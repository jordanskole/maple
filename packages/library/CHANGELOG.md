# @maple/library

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
