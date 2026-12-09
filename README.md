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
| `apps/matrix` | (none) | The Matrix homeserver box: continuwuity in Docker Compose under systemd, config and scripts only |
| `packages/schema` | `@maple/schema` | The source of truth: permissions, automations, chat shapes |
| `packages/identity` | `@maple/identity` | The identity-provider interface and a local dev stand-in |
| `packages/prisma` | `@maple/prisma` | Prisma schema, migrations and seed for config tables |
| `packages/infra` | `@maple/infra` | AWS CDK (TypeScript) for the AWS side |

Start with `.claude/rules/start-here.md`.

## License

TBD.
