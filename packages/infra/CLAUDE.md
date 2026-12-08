# @maple/infra

CDK in TypeScript for the AWS side. One stack today, `MapleRunner` (`lib/runner-stack.ts`): the automation runner from `apps/durable-functions`.

- **Region** is the project's selected Region, `us-east-2`, set in `bin/app.ts`. The account comes from the active AWS profile (`CDK_DEFAULT_ACCOUNT`); never write an account id in this package.
- **The EventBridge timer is created disabled.** `npm run deploy --workspace=@maple/infra -- -c timer=on` enables it; deploy again without the flag to turn it off. It keeps Neon awake while on.
- **Test entries are off by default.** The runner's test event and stub actions (`Maple.Test.Triggered`, `logNote`, `failAlways`) are accepted only when deployed with `-c testEntries=on`, which the deploy tests and `test:cloud` need.
- **Secrets are not in the template.** The functions read the Neon connection string from the SecureString parameter `/maple/runner/database-url`, written by `npm run deploy:secrets --workspace=@maple/durable-functions`.
- **Every function is invoked through its `live` alias**, so a durable run stays on the version it started on.
- **Kept on delete:** the events bucket (the event store of record; no expiry) and every old reactor and dispatcher version (a waiting run needs its version). `cdk destroy` leaves both behind. Nothing yet deletes old versions once their runs finish: remove them by hand for now.
- Deleting a durable function waits for its running executions (CloudFormation gives up after an hour): stop long waits before `cdk destroy`.
- **Use the npm scripts** (`npm run synth|diff|deploy --workspace=@maple/infra -- <cdk args>`), not bare `cdk`: they build `@maple/prisma` and the other workspaces the bundle needs first, so a fresh clone or a schema change never ships a stale Prisma client.
- `npm test --workspace=@maple/infra` synthesizes and checks the template; it creates nothing. `cdk synth` also creates nothing. `cdk bootstrap` and `cdk deploy` create resources: ask Jordan first.
