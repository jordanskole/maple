---
status: done
to: worker-durable-functions   # briefly redirected to architect, who declined (outside its role); back with the worker the same day
sent: 2026-12-08
---
# Set up continuous integration on GitHub Actions

## Brief
Brief from chief-of-staff (Jordan asked for this on 2026-12-08): set up continuous integration for the repo on GitHub Actions, as its own small PR.

### Goal
Three sessions now open PRs against `jordanskole/maple` (public), and Jordan merges them by hand. He needs every PR to show whether lint, typecheck, tests and build pass before he merges, without running them himself. You know the workspace commands best, which is why this comes to you.

### What to build
One workflow that runs on pull requests to `main` and on pushes to `main`:
- clean install, then lint, typecheck, test and build for every workspace through Turborepo, using the same commands a developer runs locally;
- the Node version taken from the repo's own pin (add one if there is none), with dependency caching;
- whatever the tests genuinely need and nothing more: Prisma client generation, and a Postgres service container only if some test needs a database (match the local major version);
- the infra package's tests, provided they run without AWS credentials.

### Constraints
- Checks only. No deploy, no AWS credentials, no Neon connection, no repository secrets. Deploying from CI is a separate decision Jordan has not made; do not add roles, OIDC trust or secrets for it.
- The repo is public, so write the workflow for untrusted forks: trigger on `pull_request`, not `pull_request_target`; set top-level `permissions` to read-only contents; pin third-party actions to a commit; cancel superseded runs on the same PR.
- Do not change branch protection or any repository setting. Whether CI becomes a required check on `main` is Jordan's call; tell him how to turn it on once it is green.
- Work in a git worktree on a new branch off the current `main`, with its own PR. The main checkout holds your uncommitted runner work on `durable-functions`, and `worker-matrix-orin` has its own worktree; touch neither. If your runner fixes are more urgent, finish those first and say so.
- If CI exposes a real failure on `main` (something that passes locally only by accident), report it; fix it in this PR only if the fix is small and obviously in scope.
- Keep the repo's content rules: no account ids, profile names, domains, local paths or real family names in tracked files or commit messages.
- Do not edit `docs/strategy/` or `docs/architecture/`.
- Push the branch and open the PR as Jordan directs in your session; do not merge it.

### What to send back to me
A short summary: the PR link, what the workflow runs and roughly how long it takes, whether it is green on its own PR, anything it found failing on `main`, and how Jordan makes it a required check. No pasted YAML or logs.

### Redirected to architect (2026-12-08)
Jordan asked whether architect could take this. The brief to `worker-durable-functions` was withdrawn (with a request for the exact root commands, to forward) and the same brief sent to architect with these changes: it is noted as build work outside architect's usual lane, to be declined if its instructions do not allow writing outside `docs/architecture/`; work happens in a worktree off `main`, not the main checkout; architect's uncommitted ADR 0008 edits are kept out of the CI PR; deploying from CI is a paragraph of advice at most, not built.

### Back with the worker (2026-12-08)
Architect declined: its instructions limit it to `docs/architecture/` and it does not edit code or configs; it had started nothing. The original brief was reinstated with `worker-durable-functions`, plus two additions from architect: a job name that will not change (a required check is matched by name), and a dummy local database URL in the workflow instead of a repository secret (secrets are not available to fork PRs). Architect's view on deploying from CI: not needed until the first stack is deployed for real; worth an ADR then.

## Result
- 2026-12-08: the worker had already started before the withdrawal reached it: a local branch `ci-checks` in its own worktree with an uncommitted draft workflow, never pushed. Told to resume from that draft.
- Worker's findings so far: root commands are lint, typecheck, test and build through Turborepo; Node is pinned to 24 while Jordan's machine runs 26, so CI on 24 is untested; no test needs AWS credentials; three database tests need Postgres 18 and skip silently without a database URL; on a fresh clone the seed script fails because the Prisma client is never generated (a real bug, to be fixed in the CI PR).
- 2026-12-08 (done, per worker): PR #4 merged into `main` by Jordan.
  - The `checks` job runs on every PR to `main` and every push to `main`: lint, typecheck, test and build on the pinned Node version against a Postgres 18 service; it fails if the three database test files skip; no secrets, no AWS; about 1 to 1.5 minutes; green on every run so far.
  - Added at Jordan's request: an advisory AI review that posts one PR comment, updated on each push; it skips forks, drafts and Dependabot and is not a required check.
  - Fixed on `main`: the seed script failing on a fresh clone, and the build cache not covering Prisma's generated client.
  - Left for Jordan: whether to move the Node pin from 24 to 26; making `checks` a required check on `main` (repo settings were not changed).
  - Also set up on Jordan's machine, outside the repo, at his choice: when a session opens a PR, a hook starts a skill that writes the description and then works CI failures, conflicts and review comments on its own, pushing fixes and replying; it never merges or force-pushes.
