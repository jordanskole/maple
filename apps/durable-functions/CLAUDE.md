# @maple/durable-functions

The automation runner: Prior Art's three layers (timer client → per-household dispatcher → per-run reactor), ported to AWS Lambda durable functions. Design: `docs/superpowers/specs/2026-12-08-durable-functions-design.md`.

## Rules

- **The seam.** The reactor and dispatcher are plain functions over `RunContext` (`src/run/types.ts`). Only `src/adapters/aws-durable/**` (and the local-runner and cloud test folders) may import `@aws/durable-execution-sdk-js*`; ESLint enforces it.
- **Determinism.** Outside `ctx.step`, no I/O, no clock reads, no random ids. Step names must be stable across replays.
- **XState runs only in `runMachine`** (`src/machine/run-machine.ts`), as an ephemeral actor. The snapshot is saved to `AutomationInstance` after every machine step.
- **Execution names** are limited by Lambda to 1–64 characters of `[A-Za-z0-9_-]`. Reactor runs are `reactor-` plus a SHA-256 prefix of `{versionId}:{eventId}`; dispatcher runs are `dispatch-{householdId}-{epochSeconds}`.

## Tests

- `npm test --workspace=@maple/durable-functions`: unit tests, the in-memory and local-runner scenarios, and the Prisma store against the local Docker Postgres (`npm run db:up`; skipped when `DATABASE_URL` is unset).
