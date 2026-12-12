# @maple/schema

The single source of truth for the whole stack. Start here.

| Folder | What it defines | What derives from it |
| --- | --- | --- |
| `src/identity/` | Scopes, the permission grammar and catalog, the starter-role template, the rules for managing people, member and session shapes, the placeholder household | UI gating, the API's checks, the dev sign-in, the database seed |
| `src/automations/` | Event and action registries, the automation config schema and validation, the XState machine factory | The automation builder's pickers and Save check, future runner |
| `src/api/` | The HTTP API's contract: request and response shapes for the team routes (`/v1/me` and the team), the error codes and error body | The API's validation (`apps/functions`), the browser's API client and session store |
| `src/chat/` | The chat message shape | The chat screen |

## Rules

- Pure TypeScript and Zod. Never import React, Prisma, or any AWS SDK here.
- Every shape that crosses a boundary (UI, API, database, runtime) is a Zod schema here, and its TypeScript type is inferred from it.
- Build with `npm run build --workspace=@maple/schema` after changing exports, so other workspaces see the new types.
- Tests live beside the code (`*.test.ts`) and run with `npm test --workspace=@maple/schema`.
