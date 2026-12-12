# @maple/datasets

What happened, as Parquet files read with DuckDB (the storage rule in `docs/strategy/decisions.md`, 2026-12-07). Config and live state stay in Postgres (`@maple/prisma`).

- **One dataset so far, `automation-run-events`**: the run log. Each record is a CloudEvent (`createRunEvent` in `@maple/schema`), one row in its own file, because Parquet files can't be appended to. Columns are the event's attributes; `data` is JSON text. Query it with `read_parquet('…/automation-run-events/**/*.parquet')` and `data->>'field'`.
- **The shape is permanent.** Add columns, or fields inside `data`; never rename, retype or delete. Old and new files are read together (`union_by_name`).
- **Keys are fixed by the record and the run's start time**, so a retried write replaces its file. The runner saves that time once and passes it with every record.
- **A run's first record holds the automation's settings and its trigger's `data`**, so a run can be explained later, and it is kept for good. A schedule carries only its time. Each action's result is kept the same way. Before adding a trigger that carries private things, such as mail, or an action that returns them, decide what of it goes in the log and for how long.
- **DuckDB only opens local files.** A `FileStore` fetches and stores them: `s3FileStore` when deployed, `localFileStore` in development (`.data/datasets`, gitignored). So both run the same queries, and DuckDB needs no extension or AWS credentials.
- **DuckDB is a 100 MB native library.** Only the reactor and the runs Lambda bundle it; never import this package from the main API's Lambda.
- **Reading runs lists all of the automation's files**, 1,000 a request. A daily schedule with one action writes about 1,100 a year, so that is one more request a year. Before an automation runs many times a day, list by `date=` from the newest, or build the merge below.
- Not built: merging each day's small files (ADR 0004).
