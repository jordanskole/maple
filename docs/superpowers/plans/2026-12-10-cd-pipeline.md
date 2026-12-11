# CD on `v` Tags Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Version the repo with changesets and deploy `MapleRunner` and `MapleIdentity` from GitHub Actions whenever a `v*` tag is pushed.

**Architecture:** Changesets keeps a Version Packages PR open on `main`; pr-shepherd tags its merge commit `vX.Y.Z`; a tag-triggered workflow signs in to AWS through GitHub OIDC (role from a hand-deployed `MapleGitHubDeploy` stack), migrates Neon with the direct URL from SSM, and runs `cdk deploy`.

**Tech Stack:** `@changesets/cli`, `changesets/action`, `aws-actions/configure-aws-credentials`, AWS CDK (TypeScript), vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-cd-pipeline-design.md`

## Global Constraints

- Region `us-east-2` only. No account id in the repo; the GitHub repo name comes from context `githubRepo`.
- Deploy role trust: `token.actions.githubusercontent.com:sub` `StringLike` `repo:<githubRepo>:ref:refs/tags/v*`, `aud` `StringEquals` `sts.amazonaws.com`.
- Parameters: functions read `/maple/runner/database-url` (pooled); migrations read `/maple/deploy/migrate-database-url` (direct). Both SecureString, written only by `deploy:secrets`.
- Actions pinned by full commit SHA with a `# vX.Y.Z` comment, as in `ci.yml`. `persist-credentials: false` on checkout except where the job pushes.
- CD deploys exactly `MapleRunner MapleIdentity`, never `MapleGitHubDeploy`.
- No npm publish; all workspaces stay `private`.
- Creating `MapleGitHubDeploy`, writing the new parameter, and setting repo variables need Jordan's yes first.

## Review Focus

- **No `githubRepo` context:** `cdk synth` of the existing stacks must still work, with no `MapleGitHubDeploy`. Test in Task 2.
- **A non-tag ref** (branch push, PR, `workflow_dispatch` run on `main`) must not be able to assume the role. Pinned by the trust-condition test in Task 2.
- **Migrating with the pooled URL** fails on Neon. The workflow must read only the migrate parameter. Checked by grep in Task 4.
- **A release tag that already exists** (shepherd tick runs twice) must be a no-op, not an error and never a move. Written into Task 5.
- **Two tags pushed close together** must deploy in order, not cancel. `concurrency` with `cancel-in-progress: false` in Task 4.

---

### Task 1: Changesets

**Files:**
- Modify: `package.json` (devDependency, scripts)
- Create: `.changeset/config.json`, `.changeset/README.md`
- Create: `.github/workflows/release.yml`

**Interfaces:**
- Produces: root scripts `changeset` (`changeset`) and `release:version` (`changeset version && npm install --package-lock-only`); Version PR branch `changeset-release/main`; version readable at `packages/schema/package.json`.

- [ ] **Step 1:** `npm install -D @changesets/cli` at the root, then `npx changeset init`.
- [ ] **Step 2:** Set `.changeset/config.json`: `"baseBranch": "main"`, `"access": "restricted"`, `"fixed": [["@maple/*"]]`, `"privatePackages": { "version": true, "tag": false }`, `"changelog": "@changesets/cli/changelog"`, `"commit": false`.
- [ ] **Step 3: Verify.** Write a throwaway `minor` changeset for `@maple/schema`, run `npm run release:version`, check that **all six** workspaces moved to `0.1.0`, that one changelog entry was written and that `package-lock.json` still passes `npm ci`. Then `git checkout -- . && git clean -fd packages apps .changeset` to throw it away (keep config and README).
- [ ] **Step 4:** Write `release.yml`: on `push: branches: [main]`; `permissions: contents: write, pull-requests: write`; `concurrency: release-${{ github.ref }}`; checkout (fetch-depth 0), setup-node from `.nvmrc` with npm cache, the packageManager npm install step from `ci.yml`, `npm ci`, then `changesets/action` pinned by SHA with `version-script: npm run release:version`, `title: "chore: release"`, `commit: "chore: release"`, no `publish`. Header comment: what it does, and that merging the PR is the release (pr-shepherd tags it).
- [ ] **Step 5:** `npx --yes actionlint .github/workflows/release.yml` (or `gh` YAML check if unavailable). Expected: no errors.
- [ ] **Step 6:** Add the real changeset for this branch, `.changeset/cd-pipeline.md`: `minor` for `@maple/infra`, summary "Versioned releases with changesets; deploy on v tags." Merging this PR then opens the first Version Packages PR (`0.1.0`).
- [ ] **Step 7: Commit** `feat: changesets with one fixed version for every workspace`.

### Task 2: `MapleGitHubDeploy` stack

**Files:**
- Create: `packages/infra/lib/github-deploy-stack.ts`
- Modify: `packages/infra/bin/app.ts`, `packages/infra/lib/node-function.ts`
- Test: `packages/infra/test/github-deploy-stack.test.ts`

**Interfaces:**
- Consumes: `readDatabaseUrlStatements` pattern from `lib/node-function.ts`.
- Produces: `export const MIGRATE_DATABASE_URL_PARAMETER = "/maple/deploy/migrate-database-url"` in `lib/node-function.ts`; generalise to `readParameterStatements(stack: Stack, name: string): iam.PolicyStatement[]` and keep `readDatabaseUrlStatements(stack)` as a call to it. `class GitHubDeployStack extends Stack`, props `StackProps & { githubRepo: string }`; `CfnOutput` `DeployRoleArn`.

- [ ] **Step 1: Write failing tests** in `github-deploy-stack.test.ts` (synth with `githubRepo: "example/maple"`, env as in `identity-stack.test.ts`):
  - `creates the GitHub OIDC provider for sts.amazonaws.com`: one OIDC provider resource (`Custom::AWSCDKOpenIdConnectProvider` or `AWS::IAM::OIDCProvider`, whichever `iam.OpenIdConnectProvider` emits) with URL `https://token.actions.githubusercontent.com` and client id `sts.amazonaws.com`.
  - `trusts only v tags of the named repo`: the role's `AssumeRolePolicyDocument` has `StringLike` `token.actions.githubusercontent.com:sub` equal to exactly `"repo:example/maple:ref:refs/tags/v*"` (a string, not an array) and `StringEquals` `aud` `sts.amazonaws.com`.
  - `may only assume the CDK bootstrap roles and read the migrate URL`: the policy's actions are exactly `sts:AssumeRole` (resource ARN matching `cdk-hnb659fds-*`), `ssm:GetParameter` on a resource containing `parameter/maple/deploy/migrate-database-url`, and `kms:Decrypt` with `kms:ViaService` `ssm.us-east-2.amazonaws.com`. Nothing on `/maple/runner/database-url`.
  - `outputs the role ARN`: `template.hasOutput("DeployRoleArn", {})`.
  - In `bin` behaviour: a test that builds the app the way `bin/app.ts` does is not possible without refactoring; instead export `addStacks(app: App)` from a new `lib/app.ts`, have `bin/app.ts` call it, and test `app without githubRepo context has no MapleGitHubDeploy` and `app with -c githubRepo has it` via `app.node.tryFindChild("MapleGitHubDeploy")`. Set `CDK_DEFAULT_ACCOUNT` to `000000000000` in the test.
- [ ] **Step 2:** `npm test --workspace=@maple/infra -- github-deploy`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement. Role name left to CDK; `maxSessionDuration` 1 hour. Bootstrap role ARN: `arn:${partition}:iam::${account}:role/cdk-hnb659fds-*-${account}-${region}`. Move the stack wiring from `bin/app.ts` into `lib/app.ts` `addStacks(app)`, adding `MapleGitHubDeploy` only when `tryGetContext("githubRepo")` is a non-empty string matching `^[\w.-]+/[\w.-]+$` (throw on anything else non-empty).
- [ ] **Step 4:** `npm test --workspace=@maple/infra` and `npm run typecheck --workspace=@maple/infra` and `npm run lint --workspace=@maple/infra`. Expected: all pass, existing stack tests unchanged.
- [ ] **Step 5:** Update `packages/infra/CLAUDE.md`: a bullet for `MapleGitHubDeploy` (hand-deployed once with `-c githubRepo=owner/name`, never by CD, what it trusts and can do).
- [ ] **Step 6: Commit** `feat(infra): MapleGitHubDeploy stack with a tag-only GitHub OIDC deploy role`.

### Task 3: Write the migrate URL in `deploy:secrets`

**Files:**
- Modify: `apps/durable-functions/scripts/put-secrets.ts`, `.env.example` (comment only, if it lists the Neon vars)

**Interfaces:**
- Consumes: `MIGRATE_DATABASE_URL_PARAMETER` value `/maple/deploy/migrate-database-url` (repeat the literal; the script must not import from infra).

- [ ] **Step 1:** Extend the script to also write `NEON_DATABASE_URL` to `/maple/deploy/migrate-database-url` (SecureString, Standard, Overwrite). Fail before writing anything if either variable is unset. Print only the parameter names.
- [ ] **Step 2:** `npm run typecheck --workspace=@maple/durable-functions` and lint. Expected: pass. (Do **not** run the script; that writes to AWS.)
- [ ] **Step 3: Commit** `feat(durable-functions): deploy:secrets also stores the direct Neon URL for migrations`.

### Task 4: `deploy.yml`

**Files:**
- Create: `.github/workflows/deploy.yml`

**Interfaces:**
- Consumes: repo variables `AWS_DEPLOY_ROLE_ARN` (required) and `WEB_URLS` (optional); parameter `/maple/deploy/migrate-database-url`.

- [ ] **Step 1:** Write the workflow:
  - `on: push: tags: ['v*']` and `workflow_dispatch`.
  - `permissions: id-token: write, contents: read`. `concurrency: { group: deploy, cancel-in-progress: false }`. One job `deploy`, `environment: production` is **not** used (trust is on the tag ref). `timeout-minutes: 60`.
  - First step fails the job unless `github.ref` starts with `refs/tags/v` (message: run it from a v tag).
  - checkout (`persist-credentials: false`), setup-node from `.nvmrc` with npm cache, packageManager npm step, `npm ci`, `cp .env.example .env`.
  - `aws-actions/configure-aws-credentials` pinned by SHA: `role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}`, `aws-region: us-east-2`.
  - Migrate: read the parameter with `aws ssm get-parameter --with-decryption --query Parameter.Value --output text`, `echo "::add-mask::$url"` before any other use, then `DATABASE_URL="$url" npx --workspace=@maple/prisma prisma migrate deploy` in the same step (never written to `$GITHUB_ENV`).
  - Deploy: `npm run deploy --workspace=@maple/infra -- MapleRunner MapleIdentity --require-approval never` plus `-c webUrls="$WEB_URLS"` only when the variable is non-empty (pass it via `env:`, never interpolated into the script).
- [ ] **Step 2:** `npx --yes actionlint .github/workflows/deploy.yml`. Expected: no errors. Then `grep -n 'runner/database-url' .github/workflows/deploy.yml`. Expected: no output.
- [ ] **Step 3:** Add a short "Releasing and deploying" section to the root `README.md` (or `CLAUDE.md` if the README has no ops section): add a changeset per PR, merge the Version Packages PR, pr-shepherd tags `vX.Y.Z`, the tag deploys; manual fallback `git tag vX.Y.Z <merge sha> && git push origin vX.Y.Z`; one-time setup (deploy `MapleGitHubDeploy`, `deploy:secrets`, set `AWS_DEPLOY_ROLE_ARN`).
- [ ] **Step 4: Commit** `feat(ci): deploy MapleRunner and MapleIdentity on v tags`.

### Task 5: pr-shepherd changeset and tag duties

**Files:**
- Modify: `/Users/jordan/.claude/skills/pr-shepherd/SKILL.md` (outside the repo; not committed)

- [ ] **Step 1:** Add to the hard limits: "Never move, delete or force-push a tag." Allow pushing exactly one new `v*` tag, per step 1b below.
- [ ] **Step 2:** In tick step 1, before stopping on `MERGED`: if `headRefName` is `changeset-release/main`, fetch `mergeCommit.oid` (add it to the `gh pr view` fields), read `version` from `packages/schema/package.json` at that commit (`git show <oid>:packages/schema/package.json`), and if `git ls-remote --tags origin v<version>` is empty, `git tag -a v<version> <oid> -m "v<version>"` and `git push origin v<version>`. If the tag exists, report it and do nothing. Report the tag and that the deploy workflow started.
- [ ] **Step 3:** New tick step 2b after "Describe once": if the PR is not `changeset-release/main`, changes files under `apps/` or `packages/`, and adds no `.changeset/*.md` (`gh pr diff <n> --name-only`), write `.changeset/<branch>.md` naming every `@maple/*` workspace it touched with `minor` if any commit subject starts `feat`, else `patch`, summary = PR title; run nothing heavier than lint on it; commit `chore: add changeset` and push. Record `changeset: true` in state so it is done once.
- [ ] **Step 4:** Reread the whole skill once for contradictions with the new steps (especially "never touch the main checkout": tagging uses `git` against `origin` from the PR's worktree or any worktree, never checks anything out).

### Task 6: One-time setup and first release (needs Jordan's yes at each step)

- [ ] **Step 1:** Ask Jordan, naming what gets created: an IAM OIDC provider and one IAM role in `skole-family` (no cost), and one SSM SecureString parameter (standard tier, no cost).
- [ ] **Step 2 (after yes):** `AWS_PROFILE=skole-family npm run deploy --workspace=@maple/infra -- MapleGitHubDeploy -c githubRepo=jordanskole/maple`; `AWS_PROFILE=skole-family npm run deploy:secrets --workspace=@maple/durable-functions`; `gh variable set AWS_DEPLOY_ROLE_ARN --body <DeployRoleArn output>`.
- [ ] **Step 3:** Check whether the deployed runner has test entries on (`cdk diff MapleRunner` with defaults). Tell Jordan before the first release if it does.
- [ ] **Step 4:** After the PR merges and the first Version Packages PR is merged, confirm the `v0.1.0` deploy run is green and `cdk diff` against the tag shows no changes.
