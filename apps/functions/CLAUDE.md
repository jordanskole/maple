# @maple/functions

The household app's HTTP API: a small Hono app, served on AWS Lambda behind an API Gateway that verifies tokens (the `MapleApi` stack in `@maple/infra`), and locally as a Node server.

- Run locally: `npm run dev -w @maple/functions`. It listens on `127.0.0.1:3200` (`PORT`, `FUNCTIONS_HOST`, loopback only); the web dev server proxies `/v1` there. Accounts are an in-memory fake, so nothing touches AWS and usernames reset on restart.
- Layout: `src/shared/` (the caller, the permission guard, error mapping), `src/team/` (`app.ts` routes, `members.ts` logic, `lambda.ts` AWS entry, `local.ts` dev entry).
- On AWS the member id comes only from the claims API Gateway verified (`memberIdFromClaims` in `lambda.ts`), never from a header, the body or a token decoded here. The web app sends the ID token; an access token has no member id and gets a 401.
- `lambda.ts` reads `USER_POOL_ID` and `DATABASE_URL_PARAMETER` (or `DATABASE_URL`) and starts the app once per container. A failed start is a logged 500, and the next request tries again.
- Only route and middleware files import `hono`. Logic files such as `members.ts` do not.
- Every route is a row of `TEAM_ROUTES` in `src/team/app.ts` and names its guard: the permissions it needs, or `"signed-in"`. A test fails if the app has a route that is not in the table.
- The caller is loaded from Postgres on every request, so permissions are never read from a token and a role change applies at once. Check access with `hasPermission` on a permission, never on a role name.
- Errors leave in one shape (`ApiErrorBody` in `@maple/schema`). Throw an `ApiError`, or let an `AccountError` or Prisma unique violation through; `toErrorResponse` maps them. Read a request body with `readBody(c, schema)` (`src/shared/body.ts`): it is the only place bad JSON or a failed validation becomes a 400, so a `SyntaxError` or `ZodError` thrown anywhere else is a server fault. Unknown errors are logged with the method and path and answered as a plain 500; to give a server fault its own message, throw an `INTERNAL_ERROR` `ApiError` with the original as `cause`, which is logged and never sent.
- **Adding a person can half finish.** Once they exist, a sign-in failure answers "They were added, but sign-in isn't set up yet." (409 with the reason, or 500), and `POST /v1/members/:id/account` finishes the job.
- `x-maple-dev-member` is accepted only by `src/team/local.ts`. Nothing else imports that file, and a test checks that the Lambda bundle has neither.
- **Removing a person** sets `removedAt` first, which locks them out of the API at once, then disables their Cognito account and signs them out everywhere. Their automations keep running. **A password reset is not instant:** API Gateway does not check for revoked tokens, so a session already open can use the API for up to an hour, until its token expires. Cognito's sign-in page may also remember a browser and let it in again without the new password; this is not yet confirmed. Remove is the sure way to cut someone off at once.
- **Known limit:** one throttle for everyone, 10 requests a second with a burst of 20 (set in `@maple/infra`), not per person.
- Never log, cache or put a password in a URL, and never put a provider's user id (a Cognito `sub` or username) in a response.
- Tests: `npm test -w @maple/functions`. `*.int.test.ts` files need the local Postgres and skip without `DATABASE_URL`.
