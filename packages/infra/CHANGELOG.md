# @maple/infra

## 0.16.0

### Minor Changes

- 14c5567: feat: Gmail's secrets in Parameter Store. The API's main Lambda may read, write and delete members' mailbox tokens and read the Google client, and gets `WEB_URLS`; the reactor may read both. `deploy:secrets` also uploads the live Google client (`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) when both are set, and never the dev one

## 0.15.0

### Minor Changes

- a6817bd: feat: the API's gateway no longer checks tokens, so connected apps' tokens reach the Lambdas, which check every token themselves

### Patch Changes

- e5b6307: fix: the redirect from `www` to the main domain keeps the query, so an app's request (`/connect?client_id=…`) arrives whole

## 0.14.0

### Minor Changes

- 19b5fd0: feat: the user pool gets a `maple/api` scope and runs the token trigger on event version 2, and the API's Lambdas get the pool and web client ids and may create and delete app clients

## 0.13.2

No changes in this release.

## 0.13.1

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.0

### Minor Changes

- 80a2e9e: The automation runner fills a step's settings with earlier steps' results, and lets an action post in chat and read the household's calendar. The "Post a message" and "Get the day's appointments" actions are written but can't be picked yet.

## 0.11.0

No changes in this release.

## 0.10.0

No changes in this release.

## 0.9.0

No changes in this release.

## 0.8.0

### Minor Changes

- 041d8c6: Chat lasts: rooms, threads, reactions, unread and Seen by.

  Chat now has rooms, and a Family room is made for each household. You can reply in a thread, react to a message, see what is new since you last looked, and see who has seen a message. Messages are kept, so they are still there when you come back, and what you wrote on one device shows on another. Agents answer a message in the room where it was asked, and the answer is kept too. Agents answer only where the agent runner runs, which is not the deployed app yet. The old chat, which forgot everything when the page closed, is gone.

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
