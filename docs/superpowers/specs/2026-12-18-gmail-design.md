# Gmail: connected mailboxes and two email actions

- **Date:** 2026-12-18
- **Status:** approved by Jordan (2026-12-21)
- **Builds on:** ADR 0003 (`read:mail@self`), ADR 0004 (member vaults), `2026-12-11-agents-design.md` (owners), `2026-12-12-automation-library-design.md`

*My call* marks a choice made while writing this that Jordan has not made himself.

## Why

School email is the weekly job worth taking off the parents first (decisions, 2026-12-07). The plan was to read Proton mail through Proton Bridge, which needs a machine at home. The household now has a Gmail account just for school email, so maple can use the Gmail API and leave Proton out for now.

## Goals

- A person connects a Gmail account to maple with a button, and can disconnect it.
- A connected mailbox belongs to **that person**, not the household.
- Two automation actions: **Search email** and **Get new email**.
- Email stays in Gmail. Maple keeps message IDs, and whatever needs an email's text fetches it when it runs.

## Non-goals

- A "new email" trigger through Google Pub/Sub. It is the planned next step.
- Understanding an email: dates, summaries or any model call.
- An action that returns an email's subject or text. See "What the actions return".
- Sending, labelling, archiving or marking as read.
- Agents reading mail. The permission is defined now; no agent has tools yet.
- Proton, Outlook or plain IMAP.

## Anti-goals

- One person's mail reaching another person through a run log, an error message or a shared agent.
- A Google token in the database, a log, an API response or the browser.

## Approaches

**Where the sign-in comes from**

- **A "Connect Gmail" button (Jordan's choice).** Each person connects their own account. It needs a screen, API routes and a token per mailbox.
- A script run once, with one token for the household. Less to build, but the mailbox belongs to nobody and changing it needs a terminal.

**How "Get new email" knows what is new**

- **Since this automation's last successful run (proposed to Jordan; no objection).** Maple already records runs, so nothing new is stored. Weekends and failed runs are covered.
- A fixed window, such as 24 hours. Misses or repeats mail when the schedule doesn't match it.
- Gmail's history marker. Pub/Sub will need it, but it is state to keep and it expires.

**Where tokens live**

- **Parameter Store, one encrypted parameter per mailbox (my call).** It is what ADR 0004 recommends, costs nothing, and keeps tokens out of Neon and its backups.
- Encrypted columns in Postgres. One store instead of two, but maple would manage the encryption.

## Design

### 1. Who may read what

Two permissions join the catalog:

| Permission | Meaning | Who holds it |
| --- | --- | --- |
| `read:mail@self` | Connect your own mailbox, and use it in automations. | The `parent` starter role and, by migration, existing roles named `parent`. Not `kid`. |
| `read:mail@owner` | For an agent: read its owner's connected mailboxes. | Agents only. Never in a starter role. |

- There is no `read:mail@household`. One parent does not get the other's mail.
- `STARTER_ROLES.parent` is every permission in the catalog today. It becomes every permission except `@owner` ones, which are only for agents.
- **Shared agents.** `packages/schema/src/agents/CLAUDE.md` says mail is never given through `@owner`, because an agent owned by both parents would carry one's mail to the other. Jordan wants mail to use the normal `@owner` shape. *My call, to satisfy both:* `read:mail@owner` works only for an agent with exactly **one** owner, and that owner must be a member. An agent with several gets no mail through it. This design changes that rule's text; the check is written when agents get mail tools.
- **An automation reads mail for whoever saved its version**, the person `postMessage` already checks. It isn't an agent and holds no permission of its own.
- A connected app can never be given a mail permission. That work (`docs/connected-apps-design` branch) isn't on `main`, and this design doesn't wait for it: whichever lands second adds the test.

**The shared school account.** Each parent who wants it in their automations connects it themselves, and each gets their own mailbox record for the same address.

### 2. What a person sees

A **Connections** page in the sidebar, shown to people who hold `read:mail@self` or still have a mailbox:

```
Connections

Gmail                                          [Connect Gmail]
  school@example.com     Connected Dec 18        [Disconnect]
  parent@example.com     Needs reconnecting      [Reconnect] [Disconnect]

Only you can use these. Maple can read this mail but can't send,
change or delete it.
```

- Connecting goes to Google and comes back to this page. Cancelling there, or leaving the read box unticked, shows a short message and connects nothing.
- A person may connect several accounts. *My call:* a shared school account and a personal one is the expected case.
- If the deployment has no Google client set up, the page says so and has no button.
- Disconnecting says that automations using the mailbox will fail until the same account is connected again. It does not change them. A disconnected mailbox leaves this list.

In the builder, both actions have a **Mailbox** setting that lists only your own mailboxes. A disconnected one of your own shows its address and "Disconnected". In an automation someone else saved, it reads "Someone else's mailbox", with no address.

### 3. Connecting

1. `POST /v1/mailboxes/gmail/start` saves an attempt and returns Google's address to go to. An attempt holds a hash of a random `state`, the member, the PKCE verifier, the return address and an expiry 10 minutes away.
2. Google sends the browser back to the **web app**, at `/connections/gmail`, because the API accepts only requests with maple's token and a redirect from Google has none.
3. That page removes the code from the address bar and sends `code` and `state` to `POST /v1/mailboxes/gmail/finish`.
4. The API uses up the attempt. It must exist, be in date and belong to the caller; otherwise nothing is connected. It then exchanges the code, checks that `gmail.readonly` was granted, reads the address from Gmail's profile call, stores the refresh token and saves the mailbox.

| Route | Guard |
| --- | --- |
| `GET /v1/mailboxes` (your own) | signed in |
| `POST /v1/mailboxes/gmail/start`, `POST /v1/mailboxes/gmail/finish` | `read:mail@self` |
| `DELETE /v1/mailboxes/:id` (your own; anyone else's is a 404) | signed in, so someone who lost the permission can still disconnect |

- The only Google scope is `gmail.readonly`. `gmail.metadata` can't search.
- The request asks for offline access and always shows Google's consent page, so a refresh token comes back every time.
- **The return address** is the calling page's origin plus `/connections/gmail`. The API accepts only an origin in the stack's `webUrls`, the list CORS already uses, which it now gets as a setting. So the live site and a local web app both work. It is saved with the attempt, because Google wants the same address again when the code is exchanged.
- **The sign-in code needs a change first.** On every page load, `CognitoIdentityProvider.finishRedirect` takes any address with `code` (or `error`) and `state` as the return from maple's own sign-in, and removes them before a page is shown. It must do so only at Cognito's own redirect path. Otherwise connecting works with the dev sign-in and fails on the live site.
- Connecting an address you already have replaces its token and keeps the mailbox's id, so automations keep working. That is also how Reconnect works.

**Disconnecting** deletes the token and marks the row disconnected. The row stays, with its address, so connecting the same account again brings back the same id and its automations work again. *My call:* automations can't be edited yet, so a new id would mean rebuilding them. It also revokes maple's access at Google, unless another connected mailbox has the same address: revoking may cut off every token maple holds for that Google account, including the other parent's. A failed revoke is logged and does not stop the disconnect.

**Removing a person** disconnects their mailboxes. *My call:* after being restored, they connect them again themselves.

### 4. Data

```prisma
// A mail account one person has connected. Its token is in Parameter Store, never here.
model Mailbox {
  id             String    @id @default(dbgenerated("uuidv7()")) @db.Uuid
  memberId       String    @db.Uuid
  provider       String    // "gmail"
  address        String    // lower case
  connectedAt    DateTime  @default(now())
  // Set when Google refuses the token; cleared by reconnecting.
  needsReconnect Boolean   @default(false)
  // Set by disconnecting, when the token is deleted; cleared by connecting the same account again.
  disconnectedAt DateTime?

  @@unique([memberId, provider, address])
}

// One trip to Google and back. Deleted when used; expired ones are deleted at the next start.
model MailboxConnectAttempt {
  stateHash    String   @id
  memberId     String   @db.Uuid
  codeVerifier String
  returnUrl    String
  expiresAt    DateTime
}
```

(Relations are left out.) The migration only adds tables and the parent permission, so the previous release keeps working.

**Tokens:** one SecureString per mailbox, at `/maple/members/<memberId>/gmail/<mailboxId>`. Access tokens last about an hour, are fetched when needed and are never stored.

**Google client:** its ID and secret are in one SecureString, `/maple/google/oauth-client`, written by `deploy:secrets` from `.env`.

| Function | Member tokens | Google client |
| --- | --- | --- |
| The API's main Lambda | read, write, delete | read |
| The reactor | read | read |
| Everything else | none | none |

Locally, tokens go in a gitignored file under `.data/` that the API and its in-process runner share. Tests use a fake Gmail.

### 5. The two actions

Both are in a new `mail` library and need `read:mail@self`.

| | Search email | Get new email |
| --- | --- | --- |
| Type | `searchEmail` | `getNewEmail` |
| Settings | Mailbox; Search (required); Most to return (25 by default, at most 100) | Mailbox; Search (optional) |
| Finds | What the search matches | What arrived since the last successful run and matches the search, if there is one |

"Search" takes what a person would type in Gmail, such as `from:school.example has:attachment`. The form links to Google's list of operators and mentions two differences: the API doesn't match account aliases or search across a whole thread, and plain dates mean midnight Pacific time.

**What the actions return**

```
{ count: 3, hasMore: false, mailboxId, emails: [{ messageId }, …] }
```

- **IDs only: no sender, subject, date or text.** Every result is written to the run log, which is kept for good and can be read by anyone who can see the household's automations. The mail belongs to one person, so it must not be there. A step that needs an email, such as a later AI step, fetches it by ID while it runs and returns only what it was asked to extract.
- The cost: until such a step exists, a chat post can say "3 new school emails" but not what they are.
- This is the safe direction. Fields can be added to a result later but never removed.
- The run log leaves out any result over 32 KB. `mailboxId` appears once so that the largest result, 500 emails, stays under it.
- The **search text** is part of the automation, so people who can see the automation can read it. The setting says so.

**What "new" means**

- From the start of this automation's last run that finished successfully, up to the start of this run. A run's start is its `AutomationInstance.createdAt`, so a retried step asks for the same period.
- With no successful run yet, it looks back one day.
- "Run now" counts as a run. Editing an automation, once that exists, does not reset it.
- Sent mail, drafts, spam and trash are left out.
- It returns up to 500. If there are more, `hasMore` is true, and the rest won't appear in the next run.
- At the edges of the period, repeating an email is better than missing one.
- *Known limit:* a run that is still waiting hasn't finished, so a second run that starts meanwhile gets the same emails again.

**Checks**

- **At save:** the mailbox must belong to the person saving. Someone else's gets the same refusal as one that doesn't exist.
- **At every run:** whoever saved the version must still be in the household, still hold `read:mail@self`, and still own the mailbox and have it connected. If not, the step fails with a reason.
- Another parent may switch the automation on or off or run it, as today. It still reads the saver's mailbox, and shows them only IDs and a count.

**When Gmail refuses**

- The token no longer works (revoked, password changed, unused for six months): the mailbox is marked "Needs reconnecting" and the step fails with "This mailbox needs reconnecting in Connections".
- Too many requests or a Google fault: the step fails in a way the runner retries.
- No error message contains an address, a search, a token or Google's raw reply.

### 6. Google setup, once per deployment

Maple is open source, so each household that runs it makes its own Google Cloud project. The README gets the steps: enable the Gmail API, set up the consent screen, and make a web client with its redirect address.

**Use a second Google project for local development** (*my call*). Revoking acts on a whole project, so with one project, pressing Disconnect locally could cut off the live mailbox. `.env` holds the two clients under separate names, and `deploy:secrets` uploads only the live one. Running the web app locally against the live API also needs the localhost address on the live client.

- **Audience: External, published to production, unverified.** In Testing, sign-ins expire after 7 days. Google's docs describe that limit only for Testing, so production should not have it; the live check confirms it. "Personal" allows only the project creator's own account, which doesn't fit people connecting their own.
- People see an "unverified app" warning and click through it. The project can have 100 users over its lifetime.
- Google exempts apps used by a few people known personally to the developer. Its pages don't mention Gmail by name. Offering maple to the public as a hosted service would need verification and probably a yearly security assessment.

### 7. Records to update

- `docs/strategy/decisions.md`: school mail comes from Gmail; Proton Bridge is deferred, not cancelled; mail belongs to the person who connected it.
- `docs/strategy/open-questions/proton-bridge-host.md`: deferred, pointing at that decision.
- `packages/schema/src/agents/CLAUDE.md`: the one-owner rule for `read:mail@owner`.

## Order

Four stacked pull requests:

1. Permissions, the migration and the decision records.
2. The Gmail client, the token store, the API routes and their AWS permissions.
3. The sign-in change, then the Connections page.
4. The two actions, the Mailbox setting and the runner's checks.

## Later

- **A "new email" trigger.** Pub/Sub calls a public webhook, which publishes an event that carries IDs only. It needs a watch per mailbox, renewed at least every 7 days, and the history marker.
- A step that reads emails with a model and extracts dates.

## Left to the builder

- Where the Gmail client lives (a small package the API and the runner share is likely), and calling Gmail with `fetch` rather than Google's large SDK.
- How a person's search is combined with the time limits so that an `OR` in it can't escape them.
- File names, wording, and the page's look, using the existing Chakra components.

## Verification

- Unit tests with a fake Gmail: the connect flow (a wrong, expired, reused or someone else's `state`; the scope not granted), the period for "new", paging and `hasMore`, and each refusal.
- A test that puts a marked address, subject, search and token through both actions, succeeding and failing, and checks that none is in the results or errors.
- A test with the Cognito provider that `/connections/gmail` keeps its `code`, `error` and `state`, and that maple's own sign-in still completes.
- Database tests for mailbox ownership, the migration, disconnecting and connecting again, and removing a person.
- Infra tests that only the two functions can read member tokens.
- **Live, with Jordan's OK:** make the Google project, connect the school account, run both actions, check the edges of the "new" period, and check after 8 days that the sign-in still works.
