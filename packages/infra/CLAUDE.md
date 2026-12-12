# @maple/infra

CDK in TypeScript for the AWS side. Three stacks, plus an optional fourth:

- `MapleRunner` (`lib/runner-stack.ts`): the automation runner from `apps/durable-functions`.
- `MapleIdentity` (`lib/identity-stack.ts`): sign-in. One Cognito user pool (Essentials plan), a prefix domain with managed login, the web app's public PKCE client, and the pre token generation trigger from `@maple/identity` (`src/aws/pre-token-generation.ts`), which puts the linked member into the ID token.
- `MapleApi` (`lib/api-stack.ts`): the household app's API. An API Gateway HTTP API whose JWT authorizer accepts only tokens for the `MapleIdentity` pool's web client, in front of one Lambda, `apps/functions/src/team/lambda.ts`.
- `MapleGitHubDeploy` (`lib/github-deploy-stack.ts`): only when deployed with `-c githubSubject=<sub_claim_prefix>`, the repo's OIDC subject prefix from `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix` (with GitHub's immutable subjects it is `repo:owner@id/name@id`, not `repo:owner/name`). The GitHub Actions OIDC provider and a deploy role that trusts only `v*` tags of that repo, and can only assume the CDK bootstrap roles and read `/maple/deploy/migrate-database-url`. The bootstrap roles can change anything in the account, so pushing a `v*` tag is a deploy: tag creation is restricted to the owner by a GitHub ruleset. Deployed by hand once (ask Jordan first); `.github/workflows/deploy.yml` never deploys it, so CI cannot widen its own trust. Its `DeployRoleArn` output is the repository variable `AWS_DEPLOY_ROLE_ARN`.

The stacks are wired in `lib/app.ts` (`addStacks`); `bin/app.ts` only calls it. Shared function settings and the database-URL grant live in `lib/node-function.ts`.

- **Region** is the project's selected Region, `us-east-2`, set in `bin/app.ts`. The account comes from the active AWS profile (`CDK_DEFAULT_ACCOUNT`); never write an account id in this package.
- **The EventBridge timer is created disabled.** `npm run deploy --workspace=@maple/infra -- -c timer=on` enables it; deploy again without the flag to turn it off. It keeps Neon awake while on.
- **Test entries are off by default.** The runner's test event and stub actions (`Maple.Test.Triggered`, `logNote`, `failAlways`) are accepted only when deployed with `-c testEntries=on`, which the deploy tests and `test:cloud` need.
- **Secrets are not in the template.** The functions read the Neon connection string from the SecureString parameter `/maple/runner/database-url`, written by `npm run deploy:secrets --workspace=@maple/durable-functions`.
- **The runner's reactor and dispatcher are invoked through their `live` alias**, so a durable run stays on the version it started on.
- **Kept on delete:** the events bucket (the event store of record; no expiry) and every old reactor and dispatcher version (a waiting run needs its version). `cdk destroy` leaves both behind. Nothing yet deletes old versions once their runs finish: remove them by hand for now.
- Deleting a durable function waits for its running executions (CloudFormation gives up after an hour): stop long waits before `cdk destroy`.
- **The user pool is retained and never replaced.** Its sign-in settings (aliases `preferred_username` and `email`, case-insensitive) cannot change after creation, and every `IdentityLink` is keyed on its `sub`. A change that would replace it means recreating every account.
- **`MapleApi` imports the pool's id and ARN and the web client's id from `MapleIdentity`** (strong cross-stack references, set in `cdk.json`), so it deploys after it, and CloudFormation refuses to delete or replace the pool while the API uses it. To drop one of these references, deploy `MapleApi` without it first (`--exclusively`), then `MapleIdentity`.
- **`MapleApi` routes name their five methods**, never `ANY` or `$default`: those would catch `OPTIONS` and put preflight requests behind the authorizer. API Gateway answers preflight itself and ignores any CORS header the Lambda sends, so CORS is set only here.
- **The API's Lambda may call seven Cognito actions, on this pool only.** They match the calls in `cognitoAccountStore` (`@maple/identity/aws`); a new call there needs its action in `lib/api-stack.ts`.
- **`MapleApi` has one stage throttle**, 10 requests a second with a burst of 20, shared by everyone. There is no per-person limit yet.
- **Web URLs** (with a trailing slash): `http://localhost:3000/` is always a callback and sign-out URL, and its origin may call the API; add deployed ones with `-c webUrls=https://a/,https://b/`.
- `MapleIdentity`'s outputs (`UserPoolId`, `UserPoolClientId`, `HostedDomainUrl`, `Issuer`) feed `apps/web/.env` and the account scripts in `@maple/identity`. `MapleApi` outputs `ApiUrl`, the API's origin, which is the web app's `VITE_API_URL`.
- **Use the npm scripts** (`npm run synth|diff|deploy --workspace=@maple/infra -- <cdk args>`), not bare `cdk`: they build `@maple/prisma` and the other workspaces the bundle needs first, so a fresh clone or a schema change never ships a stale Prisma client.
- `npm test --workspace=@maple/infra` synthesizes and checks the template; it creates nothing. `cdk synth` also creates nothing. `cdk bootstrap` and `cdk deploy` create resources: ask Jordan first.
