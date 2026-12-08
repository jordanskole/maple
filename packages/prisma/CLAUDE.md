# @maple/prisma

Config and operational state on standard Postgres, through Prisma 7.

- **What lives here:** households, members, identity links, automation definitions and their immutable versions. Empirical data (events, run history, chat messages) goes to Parquet on S3 later, not here. There is no message table on purpose.
- **The host is a connection string** (`DATABASE_URL` in the repo-root `.env`). Locally that is the Docker Postgres from `docker-compose.yml`; in phase 1 it will be Neon. Use only standard Postgres features, never anything specific to one host.
- **Ids** are database-generated UUID v7 (`@default(uuid(7)) @db.Uuid`). The seed inserts the placeholder household from `@maple/schema` with its fixed ids, so the dev sign-in and the database agree.
- **Commands** (from the repo root): `npm run db:up`, `npm run db:migrate` (pass `-- --name <change>` for a new migration), `npm run db:seed`.
- The generated client in `src/generated/` is gitignored; `build` and `typecheck` regenerate it.
