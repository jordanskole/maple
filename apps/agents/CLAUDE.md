# @maple/agents

The generic agent runner: it loads any stored agent (definition plus latest version, from `@maple/prisma`) and runs it with Strands. Agents are data, so adding one is a seed row (`upsertAgent`), not code.

- Run: `AWS_PROFILE=<profile> AWS_REGION=us-east-2 npm run dev -w @maple/agents`
- Port: 3100 (`PORT`). Host: `127.0.0.1` (`AGENTS_HOST`); the routes have no auth, so the server logs a warning when `AGENTS_HOST` is not a loopback address. The web dev proxy targets `127.0.0.1:3100`.
- At most 4 unfinished runs at once (`AGENTS_MAX_RUNS`, or `RunRegistry`'s `maxOpenRuns` in tests). Past the cap `POST /api/runs` answers 429 `{ "error": "too_many_runs" }` without calling the model; finished runs kept for replay don't count.
- Each run is cancelled after 120 s of wall-clock time (`AGENTS_RUN_TIMEOUT_MS`, or `RunRegistry`'s `runTimeoutMs` in tests), even with a subscriber connected. It ends with one `final` from the usual cancel path (`cancelled` when the stream reports it, otherwise `error`); if the stream ignores the cancel for 5 s more, the run stops waiting, sends an `error` final and frees its slot.
- **`POST /api/runs` takes `{ agentId, roomId, messageId }`.** The runner reads the room itself through `@maple/chat`, with the agent as the actor and the household of its stored record, never the request. In order: 400 for a bad body, 429 when full, 404 or 500 from loading the agent, 404 for a room the agent can't read or a message that isn't in it, 409 when `agentsToAnswer` doesn't include the agent, 403 without `create:message@self`.
- **The answer is saved as the agent's own message** (`src/answer.ts` decides what), in the thread it was asked in, before `final` is sent, and `final.messageId` names it. A `complete` answer is saved; an `incomplete` one, or one over 16,000 characters, is saved with `cutOff`. Strands throws at the model's token limit instead of returning a result; the runner makes that an `incomplete` final with no text, so what was streamed is kept. Blocked, cancelled, failed and blank answers are not. If saving fails, the log has the error, never the text, and `final` is an `error`.
- **The answer's `clientId` is its run's id.** The browser relies on this to find its answer when the stream drops.
- **A run with a `save` goes on with nobody listening.** The 120 s limit covers the model's stream; a save that has begun is never stopped, and the run holds its slot until it ends. **Give the save a time limit before the runner uses S3**: one that never settled would hold its slot until a restart, which a local folder doesn't risk. Text that a guardrail redacted from the stream is never saved.
- **The earlier shape** (`{ agentId, messages }`, where the browser sends the history) stays until the chat screen stops using it: nothing is saved, and the run is cancelled after 30 s with no listener.
- Rooms' events are in the repo's `.data/datasets`, the folder the local API uses, so run both from the same checkout and against the same database.
- Local only: hosting and auth come later.
- `src/load.ts` loads and lists agents; `src/build.ts` turns a loaded agent into a Strands agent.
- Tests: `npm run test -w @maple/agents` (the `*.int.test.ts` files need the local Postgres and are skipped without `DATABASE_URL`). Never invoke the model in tests: `src/test-model.ts` runs the real Strands agent on a scripted one, so prefer it to made-up Strands events for how a run ends.

## Before tools/auth

- The transcript (`src/transcript.ts`) is hardened: history goes to the model as a JSON array whose `from`/`kind` come from the stored author, so a message body cannot forge a speaker. With `roomId` and `messageId` the authors come from the store and the names from the room's members, so that holds whoever calls.
- **Still open, because the routes have no auth.** Anyone who can reach the port can:
  - list any household's agents, by its id;
  - start a run for any stored message an agent should answer, if they know the ids, and again for the same message: each run costs a model call and posts another answer. They can't choose the words, or make an agent answer where it isn't a member;
  - read a run's stream with its id, which may be an answer in a private room;
  - with the earlier shape, send any history under any `authorId`. `principalNames` then resolves ids across every household. Nothing from it is saved. Both go when that shape does.
- When auth lands, take the caller from the session, and check that they wrote the message they ask about and can read the room whose run they stream.
