# @maple/agents

The generic agent runner: it loads any stored agent (definition plus latest version, from `@maple/prisma`) and runs it with Strands. Agents are data, so adding one is a seed row (`upsertAgent`), not code.

- Run: `AWS_PROFILE=skole-family AWS_REGION=us-east-2 npm run dev -w @maple/agents`
- Port: 3100 (`PORT`). Host: `127.0.0.1` (`AGENTS_HOST`); the routes have no auth, so the server logs a warning when `AGENTS_HOST` is not a loopback address. The web dev proxy targets `127.0.0.1:3100`.
- At most 4 unfinished runs at once (`AGENTS_MAX_RUNS`, or `RunRegistry`'s `maxOpenRuns` in tests). Past the cap `POST /api/runs` answers 429 `{ "error": "too_many_runs" }` without calling the model; finished runs kept for replay don't count.
- Each run is cancelled after 120 s of wall-clock time (`AGENTS_RUN_TIMEOUT_MS`, or `RunRegistry`'s `runTimeoutMs` in tests), even with a subscriber connected. It ends with one `final` from the usual cancel path (`cancelled` when the stream reports it, otherwise `error`); if the stream ignores the cancel for 5 s more, the run stops waiting, sends an `error` final and frees its slot.
- Local only: hosting and auth come later.
- `src/load.ts` loads and lists agents; `src/build.ts` turns a loaded agent into a Strands agent.
- Tests: `npm run test -w @maple/agents` (the `*.int.test.ts` files need the local Postgres and are skipped without `DATABASE_URL`). Never invoke the model in tests.

## Before tools/auth

- The transcript (`src/transcript.ts`) is hardened: history goes to the model as a JSON array whose `from`/`kind` come from the stored author, so a message body cannot forge a speaker. Still open until auth: the client asserts each message's `authorId`.
- That guarantee (`from`/`kind` set by the system, never by message text) holds only once the server, not the client, supplies message authors. When auth lands, take each author from the caller's session, and scope `principalNames` to the agent's household (today it resolves ids across every household).
