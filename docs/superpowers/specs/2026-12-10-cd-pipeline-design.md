# Continuous deployment on `v` tags, versioned with changesets

Approved by Jordan, 2026-12-10.

## Why

During the ADR 0008 spike, what was deployed in AWS and what was on `main` drifted apart: the stacks reflected whoever last ran `npm run deploy`, from whatever branch. The goal is that what is deployed is always a known release of `main`, and nobody deploys by hand in normal operation.

## Goals

- Every release is one version number for the whole repo, cut from `main`, tagged `vX.Y.Z`.
- Pushing a `v*` tag deploys that commit: Neon migrations, then every CDK stack.
- Versions and changelogs come from changesets.
- No long-lived AWS keys in GitHub.

## Non-goals

- Publishing anything to npm. Every workspace stays private.
- Hosting `apps/web`. There is no web hosting yet; CD deploys what `packages/infra` defines.
- A diff of AWS changes on PRs (approach C below). Can be added later.

## Anti-goals

- CI deploying from a branch, a PR, or a fork.
- A deploy role that can do more than CDK's bootstrap roles and read the database URL.
- Anything account-specific committed to the repo (clone-and-deploy must still work).

## Approaches

- **A. Deploy from CI (picked).** Removes drift instead of reporting it. Jordan then chose a `v` tag, not every push to `main`, as the trigger.
- **B. Drift alarm only.** A read-only `cdk diff` that goes red when deployed ≠ `main`. Lower risk, but drift still has to be fixed by hand.
- **C. A plus a `cdk diff` on PRs.** Useful, more plumbing; deferred.

Who creates the tag: Jordan picked pr-shepherd over the release workflow tagging itself or Jordan tagging by hand.

## Design

1. **Changesets.** `@changesets/cli` at the root. `.changeset/config.json`: `baseBranch: main`, every `@maple/*` workspace in one `fixed` group, `privatePackages: { version: true, tag: false }`, `access: restricted`. Root scripts `changeset` and `release:version`.
2. **`.github/workflows/release.yml`.** On push to `main`: `changesets/action` with `version-script: npm run release:version` and no `publish`, so it keeps one "Version Packages" PR (branch `changeset-release/main`) open with the bump and changelog. Merging that PR is the release decision.
3. **`MapleGitHubDeploy` stack** (`packages/infra`), deployed once by hand with Jordan's yes:
   - The GitHub Actions OIDC provider (`token.actions.githubusercontent.com`).
   - A deploy role trusting only `<sub_claim_prefix>:ref:refs/tags/v*` (*2026-12-11, found on the first deploy:* the repo uses GitHub's immutable subjects, `repo:owner@id/name@id`; the prefix comes from context `githubSubject`, as GitHub's API reports it) with audience `sts.amazonaws.com`. The repo comes from CDK context (`-c githubRepo=owner/name`); the app adds this stack only when that context is set, so a clone that doesn't use GitHub deploys never sees it.
   - Permissions: `sts:AssumeRole` on the CDK bootstrap roles (`cdk-hnb659fds-*`) and `ssm:GetParameter` on `/maple/deploy/migrate-database-url` (plus `kms:Decrypt` through SSM for the SecureString).
   - *(Builder's call, found while planning.)* Migrations need Neon's **direct** connection string; `/maple/runner/database-url` holds the pooled one, which Prisma Migrate can't use. `deploy:secrets` also writes `NEON_DATABASE_URL` from `.env` into the new SecureString `/maple/deploy/migrate-database-url`, readable by the deploy role only.
   - Output: the role ARN, stored as the repository variable `AWS_DEPLOY_ROLE_ARN`.
   - It is **not** part of the CD deploy (`deploy.yml` deploys `MapleRunner` and `MapleIdentity` only), so CI can never widen its own trust.
4. **`.github/workflows/deploy.yml`.** Triggers: `push: tags: ['v*']` and `workflow_dispatch` (a manual fallback; the role still only trusts tag refs, so it must be run from a tag). `concurrency: deploy`, never cancelled. `permissions: id-token: write, contents: read`. Steps: checkout the tag, Node from `.nvmrc`, `npm ci`, `aws-actions/configure-aws-credentials` with the role in `us-east-2`, `cp .env.example .env` (the build's `prisma generate` needs some URL), read `/maple/deploy/migrate-database-url` from SSM into a masked `DATABASE_URL`, `prisma migrate deploy` (the env var wins over `.env`), then `npm run deploy --workspace=@maple/infra -- MapleRunner MapleIdentity --require-approval never`, with `-c webUrls=${{ vars.WEB_URLS }}` when set. Timer and test entries stay off (their defaults).
5. **pr-shepherd** (`~/.claude/skills/pr-shepherd/SKILL.md`):
   - **Changeset:** if the PR changes workspace code and adds no `.changeset/*.md`, add one: `minor` when any commit is `feat`, else `patch`, with a one-line summary from the PR title. Not on the Version Packages PR itself.
   - **Release tag:** when the PR it watches is `MERGED` and its head branch is `changeset-release/main`, read the version from `packages/schema/package.json` at the merge commit, create annotated tag `v<version>` on the merge commit, and push it, before stopping. If the tag exists, do nothing. Never move or delete a tag. This push uses Jordan's credentials, so it starts `deploy.yml` (a tag pushed with `GITHUB_TOKEN` would not).

## Known consequences

- The first CD deploy turns test entries off if they are on now; `test:cloud` then needs a manual `-c testEntries=on` deploy.
- The Version Packages PR is opened with `GITHUB_TOKEN`, so CI does not run on it. Fine while `checks` is not required; revisit when it becomes required.
- If no session is watching the Version Packages PR when it merges, nothing is tagged: push the tag by hand or start `/pr-shepherd <n>` afterwards.
- `main` runs ahead of what's deployed between releases. That is intended.

## Left to the builder

Exact action versions (pinned by SHA, as in `ci.yml`), the infra test for the new stack, and README/CLAUDE.md notes on releasing.
