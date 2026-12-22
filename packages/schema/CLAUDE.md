# @maple/schema

The single source of truth for the whole stack. Start here.

| Folder | What it defines | What derives from it |
| --- | --- | --- |
| `src/identity/` | Scopes, the permission grammar and catalog (including the household settings permission, `update:household@household`), the starter-role template (kids read the calendar), the app permissions and `APP_SCOPES` (what a connected app may be given), the rules for managing people, member and session shapes, the placeholder household | UI gating, the API's checks, the dev sign-in, the database seed |
| `src/automations/` | The library format (triggers and actions), the automation config schema and validation, the placeholders that use earlier steps' results and what each step offers them, `HouseholdAccess` (what an action may do in its household), the XState machine factory | `@maple/library`, the automation builder, the API's check, the runner |
| `src/events/` | The one event format, CloudEvents 1.0 (`createEvent`), the UUID v7 event ids (`eventIdAt`, `timeOfEventId`), and the run log's records (`createRunEvent`) | The events bucket, the runner, `@maple/datasets` |
| `src/api/` | The HTTP API's contract: request and response shapes for the team routes (`/v1/me` and the team) and the automations routes, the chat routes (sync, post, react, mark read), the household (`/v1/household`: its zone) and the calendar routes (list, read, add, change, the people to choose from) and who saved each appointment, the connected-apps shapes (`api/apps.ts`: registering an app and its redirect URLs, the lists of apps), the mailbox shapes (`api/mailboxes.ts`: listing, connecting Gmail, a mailbox's status), the error codes and error body | The API's validation (`apps/functions`), the browser's API client and session store |
| `src/calendar/` | Appointments: wall-clock times in a zone, the three kinds of timing, versions, and turning times into instants | The schedule trigger's time and zone checks (`@maple/library`); the household's zone (`identity/member.ts`), which `@maple/prisma` reads with `storedTimeZone` to save and list appointments; the calendar API shapes (`api/calendar.ts`) |
| `src/chat/` | Rooms and who may read them, the chat events and the fold of them into messages, the limited Markdown, the cards a message may carry, the run stream | The chat API (`apps/functions`), the chat screen, the agent runner |

## Rules

- Pure TypeScript and Zod. Never import React, Prisma, or any AWS SDK here.
- Every shape that crosses a boundary (UI, API, database, runtime) is a Zod schema here, and its TypeScript type is inferred from it.
- Build with `npm run build --workspace=@maple/schema` after changing exports, so other workspaces see the new types.
- Tests live beside the code (`*.test.ts`) and run with `npm test --workspace=@maple/schema`.
