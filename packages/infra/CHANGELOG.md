# @maple/infra

## 0.7.0

### Minor Changes

- 4906edb: A role that lets pull request reviews call one model on Bedrock.

## 0.6.1

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

### Minor Changes

- d1bef01: Automations can be built, switched on, run and read in the app. Triggers and actions come in libraries: the first are `core` (a schedule, and a wait) and `weather` (today's forecast for a place). Each run writes a log as it goes, kept as Parquet files and read with DuckDB. Every event is now a CloudEvent.

## 0.4.0

### Minor Changes

- a9be239: Host the web app: the `MapleWeb` stack (S3 and CloudFront, on a custom domain), built and deployed on `v*` tags when `WEB_DOMAIN` is set. The API can have its own address too, with `API_DOMAIN`.

## 0.3.0

### Minor Changes

- 2b79972: feat: roles as database rows a person can hold several of, and the team API behind Cognito

## 0.2.0

No changes in this release.

## 0.1.1

### Patch Changes

- ec84825: MapleGitHubDeploy trusts the repo's OIDC subject prefix (GitHub's immutable subjects), set with `-c githubSubject`.

## 0.1.0

### Minor Changes

- f781408: Versioned releases with changesets; deploy on v tags.
