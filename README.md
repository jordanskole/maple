# Maple

A household assistant platform: a family chat with agents in it, and automations that run when things happen in the house. It is meant to run on an always-on home device plus AWS, and to be clonable by another household. See `docs/strategy/vision.md` for the vision.

This is the project skeleton. The web app runs locally with a chat (nobody replies yet) and an automations screen (no triggers or actions are defined yet).

## Requirements

- Node 24 (see `.nvmrc`) and npm
- Docker, for the local Postgres

## Run it

```bash
npm ci
cp .env.example .env
npm run db:up        # start Postgres in Docker (port 54329)
npm run db:migrate   # apply migrations
npm run db:seed      # add the placeholder household
npm run dev          # http://localhost:3000
```

`npm run dev` also starts the local API (`apps/functions`), which the web app needs even with the dev picker.

Sign in as one of the placeholder members (Parent A, Parent B, Kid 1–3). Parents see Automations; kids don't.

## Workspace commands

Each fans out through Turborepo:

```bash
npm run build
npm run typecheck
npm run lint
npm run test
```

## Layout

| Workspace | Package | What it is |
| --- | --- | --- |
| `apps/web` | `@maple/web` | TanStack Start in SPA mode, Chakra UI v3, domain-driven folders |
| `apps/durable-functions` | `@maple/durable-functions` | The automation runner on AWS Lambda durable functions, behind our own run interfaces |
| `apps/functions` | `@maple/functions` | The household app's HTTP API: Hono on one Lambda behind API Gateway, and a local Node server |
| `packages/schema` | `@maple/schema` | The source of truth: permissions, automations, chat shapes |
| `packages/identity` | `@maple/identity` | The identity-provider interface and a local dev stand-in |
| `packages/prisma` | `@maple/prisma` | Prisma schema, migrations and seed for config tables |
| `packages/infra` | `@maple/infra` | AWS CDK (TypeScript) for the AWS side |

Start with `.claude/rules/start-here.md`.

## Releasing and deploying

Every workspace shares one version, released as a `vX.Y.Z` tag. A tag deploys; nothing else does.

1. Each PR that changes code adds a changeset: `npx changeset`.
2. On `main`, the Release workflow keeps a "chore: release" PR open with the next version and changelog.
3. Merging that PR is the release. pr-shepherd tags the merge commit `vX.Y.Z`; without it, tag by hand: `git tag -a vX.Y.Z <merge sha> -m vX.Y.Z && git push origin vX.Y.Z`.
4. The tag runs the Deploy workflow: it refuses a commit that is not on `main`, builds, runs Neon migrations, then deploys `MapleRunner` and `MapleIdentity` with their defaults (timer and test entries off).

Migrations run before the stacks deploy and are not rolled back, so a failed deploy leaves the previous release running on the new schema. Keep every migration compatible with the previous release (add first; drop or rename in a later release).

The deploy role reaches CDK's bootstrap roles, which can change anything in the account, so anyone who can push a `v*` tag can deploy. Keep tag creation restricted to the owner (below).

One-time setup for a new AWS project (each creates resources; all free at rest):

```bash
# githubSubject is the repo's OIDC subject prefix, e.g. repo:owner@123/name@456 with GitHub's immutable subjects:
#   gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix
npm run deploy --workspace=@maple/infra -- MapleGitHubDeploy -c githubSubject=<sub_claim_prefix>
npm run deploy:secrets --workspace=@maple/durable-functions   # needs NEON_DATABASE_URL and NEON_DATABASE_URL_POOLED in .env
gh variable set AWS_DEPLOY_ROLE_ARN --body <DeployRoleArn output>
gh variable set WEB_URLS --body https://your.app/   # deployed sign-in origins; unset means localhost only
# Let the Release workflow open its pull request (off by default):
gh api -X PUT repos/<owner>/<repo>/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true
# Only the owner may create, move or delete v* tags: a ruleset on refs/tags/v* (Settings > Rules > Rulesets).
```

## License

TBD.
