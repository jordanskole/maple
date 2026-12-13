# @maple/library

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
