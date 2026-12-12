---
"@maple/schema": minor
"@maple/library": minor
"@maple/datasets": minor
"@maple/durable-functions": minor
"@maple/functions": minor
"@maple/infra": minor
"@maple/web": minor
---

Automations can be built, switched on, run and read in the app. Triggers and actions come in libraries: the first are `core` (a schedule, and a wait) and `weather` (today's forecast for a place). Each run writes a log as it goes, kept as Parquet files and read with DuckDB. Every event is now a CloudEvent.
