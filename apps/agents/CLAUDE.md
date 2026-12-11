# @maple/agents

The generic agent runner: it loads any stored agent (definition plus latest version, from `@maple/prisma`) and runs it with Strands. Agents are data, so adding one is a seed row (`upsertAgent`), not code.

- Run: `AWS_PROFILE=skole-family AWS_REGION=us-east-2 npm run dev -w @maple/agents`
- Port: 3100
- Local only: hosting and auth come later.
- `src/load.ts` loads and lists agents; `src/build.ts` turns a loaded agent into a Strands agent.
- Tests: `npm run test -w @maple/agents` (the `*.int.test.ts` files need the local Postgres and are skipped without `DATABASE_URL`). Never invoke the model in tests.

## Before tools/auth

- The transcript (`src/transcript.ts`) is hardened: history goes to the model as a JSON array whose `from`/`kind` come from the stored author, so a message body cannot forge a speaker. Still open until auth: the client asserts each message's `authorId`.
