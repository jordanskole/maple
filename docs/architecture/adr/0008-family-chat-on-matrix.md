# ADR 0008: Family chat on the Matrix spec

- **Status:** rejected (2026-12-10) after two passes; see "Outcome" at the end. Kept as the record of why. Was: proposed (2026-12-08), with the first pass on the Orin decided by Jordan.
- **Answers:** `docs/strategy/open-questions/chat-interface.md` (the parts owned by architect)
- **Related:** ADR 0001 (runner, approvals), ADR 0002 (box contract), ADR 0003 (identity), ADR 0004 (where chat messages live), ADR 0005 (cost)
- **Replaces:** the chat findings in `docs/architecture/reviews/2026-12-07-family-agent-chat-specs.md`, which were written against a different shape (third-party phone clients and a VPN)

## Context

Jordan's direction (2026-12-08, not yet logged as decided):

- The Matrix spec, run by us. Not matrix.org and not a hosted service.
- The Matrix SDK inside our own client. `apps/web` is the only client for now.
- The family's own domain as the server name. It is household configuration and never appears in tracked files.
- No server-to-server federation yet.
- A preference for an existing spec and protocol over rolling our own.

The household is five people (kids are 10, 8 and 5) plus agents. Parents can read kid conversations. Nothing needs real time except the chat feeling live. The spend ceiling is about $50 a month, and the cost shape so far is $0 fixed.

## Summary of the recommendation

| Question | Recommendation |
| --- | --- |
| Homeserver | **continuwuity**, with Tuwunel as the close alternative and Synapse as the heavy, safe fallback |
| Where it runs | Long term: **one small EC2 instance on AWS**, with the database on its own disk. Not Fargate with network storage, and not the Orin exposed from home. First: the Orin, home network only (decided, see below). |
| Cost | **About $11 a month, fixed.** This is a plain exception to "$0 fixed". |
| Logins | **The homeserver delegates sign-in to our identity provider.** Nobody has a Matrix password. |
| Agents | **One appservice** that owns the agent accounts and turns room events into typed events for the runner |
| History | **Every room event is archived to our own store**, once the appservice and its catch-up after outages exist. From then the homeserver is the live copy and the archive is the record. The first pass on the Orin archives nothing. |
| Server name | The family domain itself, with the server reached at a subdomain. **Permanent once chosen.** |

Two spikes gate it (listed below). Neither creates anything permanent.

## First pass on the Orin (decided by Jordan, 2026-12-08)

Jordan chose to run the homeserver on the Orin first, so there is something real to build the client against while the open points below are settled. The work is the `apps/matrix/` box.

- **What it is.** The same pinned continuwuity image in Docker Compose under systemd, reachable on the home network only. Registration, federation and end-to-end encryption are off. Accounts have passwords for now.
- **How it fits this ADR.** Section 2 rejects "the Orin, exposed from home". This first pass is not exposed, so the reason for that rejection (an open port or a tunnel at home) does not apply yet. The cost is that chat works only at home.
- **What it does not settle.** Where the server runs once chat must work away from home, the server name, the form of account names, and delegated sign-in. The recommendation for the long-term home is unchanged: the small EC2 instance.
- **What to keep throwaway.** The server name and account names are permanent for a given database. Treat the first-pass database as disposable, or choose the real server name before anyone's real history goes in. Moving the same database to AWS later is a backup and restore only if the server name is the same.
- **No archive yet.** The first pass has no appservice, so nothing is archived and "the archive is the record" does not hold for it. Its history exists only on the homeserver and is disposable. Archiving starts when the appservice exists, and that must be before real family conversations begin.
- **What it has shown.** The worker reports, from the hardware: the ARM64 image runs and returns after a reboot; an appservice registers from the startup command list with no admin-room step, and re-registering replaces it; two accounts exchange messages from `apps/web`; an online backup restores with history intact; about 94 MiB of memory at idle. I have not repeated these checks myself.

## 1. Which homeserver

### What I found

| | continuwuity | Tuwunel | Synapse | Dendrite |
| --- | --- | --- | --- | --- |
| Who is behind it | Community volunteers; three named maintainers; own code host | One lead developer with full-time staff; README says it is primarily sponsored by the Swiss government | Element, the company behind most of Matrix | Element; **maintenance mode, security fixes only** |
| Activity | Release v26.11.0 in late 2026, regular releases through the year | Version 2.x in 2026 | Continuous | Stalled |
| Licence | Apache 2.0 (inherited from its parent project; not re-checked) | Apache 2.0 | AGPL, or a paid licence | Not relevant |
| Storage | Embedded RocksDB, media on local disk | Embedded RocksDB | PostgreSQL in practice | PostgreSQL |
| Memory | Light. Runs in a few hundred MB (project's claim and my memory; not measured) | Light | Vendor guides suggest 2 to 4 GB with its database for a small server | Moderate |
| ARM64 image | Yes | Not confirmed | Yes (from memory) | Yes (from memory) |
| Appservices | Yes. Registered by an admin command, which can run at startup from config | Yes. Mechanism not confirmed | Yes. Registration files listed in config: the cleanest for infrastructure-as-code | Yes |
| Sign-in through our own provider | Yes. Delegated OpenID Connect sign-in, with the account name taken from a claim and the account created on first sign-in | Yes as of 2.0: OpenID Connect, signed tokens (JWT), and Matrix's own auth service (from a package changelog, not its docs) | Yes: OpenID Connect and JWT, the longest-proven | Limited |
| Moving data in or out | Reads its parent project's database. No tool to move to or from Synapse that I could find. | Reads the parent project's and its forks' databases in place. Does not name continuwuity. Synapse import "planned". | The format other tools target | Not relevant |

### Options

| Option | Verdict | Deciding tradeoff |
| --- | --- | --- |
| **continuwuity** | **Recommend** | Fits a small instance, and the three things this design needs are in its own current docs: startup admin commands, delegated sign-in with a claim-mapped account name, and online database backups. Run by volunteers, so no company stands behind it. |
| Tuwunel | Close second | Funded and staffed, which is a real point in its favour. It rests on one lead developer, and I could not confirm its appservice registration or sign-in setup from its own docs. |
| Synapse | Fallback | The reference server and the least likely to surprise. It needs PostgreSQL beside it and three to four times the memory, which roughly doubles the monthly cost. It cannot use Neon: it holds connections open, which would keep Neon awake all month. |
| Dendrite | No | In maintenance mode. |

**Why not Synapse first, given that this is hard to reverse?** Because the design below removes most of what makes it hard to reverse. Our client and our appservice speak only the published spec, sign-in lives in our identity provider, and every event is archived by us. With those three in place, the homeserver holds nothing we cannot rebuild, and the cheaper server is a reasonable bet. If the spikes go badly, Synapse is the answer, and the monthly figure goes up.

### Encryption

**Turn end-to-end encryption off on the server.** Agents have to read rooms, parents have to be able to read kid conversations, and we archive every event. Encrypted rooms would defeat all three. The transport is still encrypted. This can be turned on later for particular rooms; it cannot be undone for rooms that have used it.

## 2. Where it runs and what it costs

A homeserver is an always-on process with its own state. There is no way to make it $0 fixed.

| Option | Verdict | Why |
| --- | --- | --- |
| **A small EC2 instance (ARM, 1 GB), database on its own disk** | **Recommend** | A local disk is what an embedded database expects. It has an IAM role, so it reads its own secrets and is managed through Systems Manager with no SSH port. It runs Docker Compose under systemd, which is exactly how the Orin already runs boxes (ADR 0002). |
| Lightsail | No | A dollar or two cheaper. Weaker support in CDK and no IAM role on the instance, so secrets handling gets worse. |
| ECS on Fargate with EFS | No | **This is the combination chief-of-staff worried about, and I agree.** EFS is network file storage, and embedded databases are not built for it: locking and write guarantees differ and writes are slow. Fargate also has no stable address without a load balancer, which alone costs more than the whole instance. Fargate's block-storage option is thrown away when a task stops, so it cannot hold a database. |
| ECS on an EC2 instance | No | The same instance with an extra agent, to schedule one container. |
| The Orin, exposed from home | No | It costs nothing, but the Orin is the less available side, and exposing it means an open port or a third-party tunnel at home. Chat is also how the family would hear that something at home is down. The same Compose file would run there, so it remains a restore target in an emergency. |

All of EC2, Lightsail, ECS, EFS and load balancing are on this project's supported-services list (checked 2026-12-08).

### Shape

- One instance in `us-east-2`, with a public address. Only port 443 is open.
- A reverse proxy on the instance handles the certificate and forwards to the homeserver.
- **The database and media sit on a separate disk that survives the instance being replaced.**
- No SSH. Access is through Systems Manager.
- The homeserver image is pinned by digest in the repo. An upgrade is a change to that pin and a deploy.
- Operating-system security updates install unattended.

### Monthly cost

| Item | Monthly |
| --- | --- |
| Instance (ARM, 1 GB), on demand | about $6 |
| Public IPv4 address | about $3.65 |
| 20 GB of disk | about $1.60 |
| Backups in S3, data transfer | cents |
| **Total** | **about $11** |

These are from memory; my AWS sign-in had expired, so I did not re-check the price list. The half-size instance would save about $3 and is probably too tight once Docker and the proxy are running. Synapse would need the next size up and its database, about $20 in total.

**With chat, slice one becomes roughly $27 to $36 a month** ($15 to $22 from ADR 0005, about $11 here, $1 to $3 for Neon). That is inside the $50 ceiling.

**The exception, stated plainly:** this is the first fixed cost in the design. It is paid whether or not anyone sends a message.

### Reliability

- One instance in one place. If it fails, chat is down until it restarts. EC2 restarts a failed instance on its own; a bad disk means a restore.
- **I do not know what this project's spend limit does to a running instance.** If it stops instances as the limit nears, chat goes down with everything else. Worth knowing before relying on it.
- **Part of the answer is known, and it affects the archive.** ADR 0002 records that as the spend limit nears, the project's controls deny invoking functions. The appservice and the archive are functions. So near the limit the homeserver may keep running while agents go silent and room events are not archived. The homeserver retries delivery to an appservice, but I have not found how long it keeps trying. The archive therefore needs a catch-up: after any outage, the appservice reads each room's history from the homeserver from the last event it archived. The archive is the record only once that catch-up exists.
- This is a server someone has to keep patched. Everything else in the design is managed for us. It is a real, ongoing cost in attention.

## 3. Configuration as code

### Sign-in: nobody has a Matrix password

continuwuity can hand sign-in to an OpenID Connect provider. Set up that way:

- A member signs in to our identity provider, exactly as for the rest of the app (ADR 0003).
- The homeserver trusts that sign-in. It creates the Matrix account on first use and takes the account name from a claim we control. That claim carries the member's database id (the UUID v7), which we add to the token ourselves. It is never the provider's own user id (`sub`), because nothing may be keyed on that and the account name is permanent.
- Open registration is off. No member account exists that our identity layer did not issue. Agent accounts are the one deliberate exception: they come only from the appservice.
- **A five-year-old never sees a password, because there is none in Matrix to see.** How a small child signs in to the identity provider at all is the open product question from ADR 0003, and the same answer now covers chat.

What this needs from the identity provider: it must speak standard OpenID Connect and let us set the claim used for the account name. Cognito, which ADR 0003 proposes, does both on paper. continuwuity's docs name other providers and not Cognito, so the pairing is a spike item. The provider is still open in ADR 0003; this ADR adds one requirement to that choice and does not make it.

**The account name is permanent.** I recommend it be the member's id from our database, not a first name. Our client shows display names, so nobody sees it. A first name would put a child's name in the id of every event they ever send. Jordan's call; it cannot be changed later.

### Appservice registration

- An appservice is described by a small registration document: its URL, two tokens, and the account names it owns.
- On continuwuity it is registered by an admin command. The server can run admin commands at startup from its config, so the registration can be applied on every boot from a file. Re-registering with the same id replaces the old entry, so this is safe to repeat.
- **In the repo:** the registration is generated at deploy time from the appservice box's manifest. Nothing is typed into an admin room by hand.
- **Tokens:** generated once per household and stored in Parameter Store as SecureStrings under the house path (ADR 0004). The instance's role and the appservice function's role can read them. Nothing else can. They are never in the repo.
- Not confirmed: that the startup command accepts the registration document in the form the docs show for the admin room. If it does not, a one-time bootstrap step sends the command. This is where Synapse is cleaner, since it reads registration files directly.

### Agents as participants

- **One appservice owns every agent account.** It reserves an account-name prefix, and each agent record (ADR 0003) maps to one account under it. The reservation must be exclusive, and no member account may ever fall under the prefix, because the approval card trusts "sender is an agent account". Two things hold that: member account names are UUIDs, so choose a prefix no UUID can start with (one containing a letter outside a to f); and the homeserver should refuse a non-appservice account inside an exclusive namespace, including one created by delegated sign-in. The second is not verified.
- The appservice posts as any of its agents with its own token. Agents have no passwords and no sessions of their own.
- An agent can be in a room only if its owner's grants allow it. The appservice checks before joining.
- The appservice creates the rooms. That lets it set who is in each room, including the parents in rooms that involve a kid, and it means a kid cannot create a room the parents are not in. How visible that is to the kids is a product question.
- **That guarantee needs two homeserver settings; it does not follow from the appservice alone.** By default any Matrix account can create a room, start a direct message or send an invite, and a room the appservice is not in is invisible to the parents and to the archive. So the config must turn off room creation for ordinary accounts (`allow_room_creation = false`; continuwuity's docs say appservices and admins can still create rooms) and block invites from non-admin accounts (`block_non_admin_invites = true`). A direct message is a room, so the first setting covers it. Both settings belong in the first pass on the Orin as well. Whether the invite block also stops the appservice's own agent accounts from inviting members is not verified and is a spike item. As a backstop, a scheduled check lists every room on the server and raises an alert for any the appservice is not in.

### From a room message to a typed event

1. Someone sends a message. The homeserver pushes it to the appservice's URL, with a shared token.
2. The appservice is a function behind an HTTPS URL. It checks the token, drops anything it has seen before, and answers at once.
3. It maps the sender's Matrix account to a member id, and publishes a typed event such as `Chat.Message.Posted`, with the room, the member and the scope.
4. The router (ADR 0001) starts or resumes automations from that event like any other. The house agent answering in a room is one such automation.
5. It also writes the raw event to the archive (section 5).

The homeserver retries if the function fails, so the duplicate check matters. The function costs nothing when idle.

### An approval reply resuming a waiting run

Because the client is ours, an approval does not have to be a thumbs-up.

1. A run reaches an approval step. It writes a pending-approval row (ADR 0004) and the agent posts an approval request to the room as its own event type, carrying the approval's id. The run suspends.
2. Our client shows that event as a card with buttons, and only when the sender is an agent account owned by the appservice. Any room member can send a custom event type, so a request from anyone else is not drawn as a card.
3. A tap sends a decision event that points at the request.
4. The appservice receives it. It checks that the sender is a member whose grants allow this approval, and that the approval id matches a pending row in its own table. Then it marks it decided, exactly once, and completes the run's callback.
5. The run resumes.

The decision is trusted because the homeserver vouches for the sender, and the sender signed in through our identity provider. A message typed by a kid, or text inside an email that an agent quotes, cannot approve anything: only a decision event from a permitted member counts. A forged request card could not approve anything either, because no pending row would match it, but it could mislead a parent into tapping; the sender check in step 2 is what stops that. The callback token never goes into the room. This answers the review's concern that emoji approvals were too weak; a stronger check for money can be added at step 4 later.

## 4. Repo shape

The homeserver is someone else's program. Its box holds no source code.

| Path | What it is | Runtime and placement (ADR 0002) |
| --- | --- | --- |
| `apps/matrix/` | **The homeserver box.** A manifest, a Compose file with the image pinned by digest, a config template with no household values in it, the proxy config, a backup script and a runbook. | `daemon`, on AWS |
| `apps/chat/` (name open) | **Our appservice.** Code. Receives events from the homeserver, publishes typed events, offers actions such as "post a message", "request approval" and "create a room". | `function`, on AWS |
| `apps/web/` | The client. Uses the Matrix SDK. Also serves the two small files at the family domain that tell clients where the server is. Those files must be served with cross-origin (CORS) headers that allow any origin, or browser clients cannot read them; a static site host does not add these by default. | existing |
| `packages/infra/` | A construct for "a small host that runs daemon boxes": the instance, its disk, its role, the open port, and the boot script that renders config from Parameter Store and starts Compose. | existing package |
| `packages/schema/` | The chat event types, the approval event types, and the appservice registration shape. | existing package |

**One change to ADR 0002.** It mapped a `daemon` on AWS to ECS. With this ADR a `daemon` on AWS is a container on the small host, run the same way as on the Orin. That is one pattern in two places, and the host can hold another daemon later at no extra cost.

Household values (the server name, the provider's address, tokens) come from Parameter Store at boot. A clone deploys the stack, sets its own values, and gets its own server.

**Local development:** the same Compose file runs the homeserver on a laptop under a throwaway server name. Never start a test server under the real family name.

## 5. Lock-in and exit

### The server name

- The server name is baked into every account id, room id and event. **It cannot be changed. Changing it means a new server and new accounts.**
- **Recommended:** the family domain itself is the server name, and the server is reached at a subdomain. Two small files served from the family domain point clients (and, later, other servers) at the subdomain. Ids read as name-at-family-domain, and the machine can move without the name changing.
- The cost of that choice: something must serve those two files at the family domain for as long as the chat exists. Here that is the web app's hosting. If the family domain's website is ever going to live somewhere we do not control, use a subdomain as the server name instead and avoid the dependency.
- Federation is off. Choosing the name this way keeps the door open to turning it on.

### Backup and restore

- The homeserver writes an online backup of its database to local disk on a schedule. A nightly job copies that backup and the media to S3, with versioning on.
- **The backup includes the server's signing key.** Losing it does not matter without federation; with federation it would.
- Restore is tested once before the family depends on it: new instance, restored disk, sign in, read history.

### Keeping history ours

**Archiving every room event to our own store is sound, and I recommend it from the first day.**

- The appservice already receives every event in every room it is in, and it creates the rooms, so it is in all of them.
- It writes each event as received to S3, and the nightly job turns them into Parquet (ADR 0004).
- This settles the "chat messages" row in ADR 0004's awkward cases: **the homeserver is the live copy that the screen reads; the archive is the record that agents query and that outlives the homeserver.**
- Edits and deletions arrive as events too, so the archive keeps what was originally said. Whether a deleted message should also be removed from the archive is the "forget that" question in ADR 0004, and for kids' messages it is a product question.
- Media is not in the event stream. It is covered by the backup, not the archive, until we decide otherwise.

### What switching homeserver would actually take

There is no dependable tool for moving a database between homeserver families. With the design above, a switch is:

1. Stand up the new server under the same name.
2. Members sign in; accounts are recreated with the same ids, because the ids come from our database.
3. The appservice recreates the rooms and memberships from our records.
4. Old history is read from the archive by our client, or replayed into the new rooms as far as the new server allows.

That is a weekend of work and a visible seam in the history, not a loss. Without the archive and the delegated sign-in it would be a loss.

## 6. The alternatives, briefly

**XMPP.** A real chat protocol with rooms, history and mature small servers (Prosody, ejabberd) that are as light as continuwuity. We would gain a longer-proven protocol and very stable servers. We would lose the thing Matrix does well for this project: one event model where a message, an approval card and an agent's status are all the same kind of object with history, and a maintained JavaScript SDK built for it. XMPP gets there through a stack of separate extensions, and its browser libraries are thinner. The always-on server and its cost are the same. I see no gain that pays for the weaker client side.

**MQTT.** A transport for small messages between publishers and subscribers, not a chat protocol. It has no rooms, membership, history, read state or accounts in the chat sense. AWS runs it as a managed service that is on this project's supported list and costs nothing when idle, so it would be $0 fixed. But we would be designing the entire chat on top of it, which is rolling our own with a different wire. It could one day be the live-update channel under our own chat; it is not an alternative to Matrix.

**Our own chat on the serverless pieces we have.** Messages in the database, live updates over a managed WebSocket service, agents as plain functions. We would gain $0 fixed, no server to patch, one account system instead of two, and messages living directly in our own store. We would lose a specified protocol, a maintained SDK, any future ready-made phone client, and any bridge to other networks; and we would own rooms, membership, sync, unread state, media and push notifications ourselves, which is the trap of building infrastructure again. **This is the honest competitor.** For five people in one browser client it is less to run and more to build. Matrix is the better choice if phone clients or bridges are wanted later, or if Jordan values standing on a spec, which he has said he does. If neither turns out to matter, this option costs about $11 a month less and removes the only server in the system.

## Spikes

Both are throwaway. The first pass on the Orin has covered step 2 of spike A, part of step 6 (an online backup restored into a clean folder on the same host) and the idle half of step 5. It has not shown a restore onto a new host or the copy to S3, so step 6 still has to be run in full once before the family depends on the server. What is left of A is step 1 (the AWS host), step 3 (events pushed to a function URL and posting back as an agent), step 4 (the custom event type), the burst half of step 5, step 6 in full, step 7 (the discovery files) and step 8 (the room settings). Only step 8 can run on the Orin. The rest needs Jordan's go-ahead because it creates AWS resources for a day.

**A. Homeserver on a small instance (one day).**

1. Deploy the host and the pinned continuwuity image through CDK.
2. Register an appservice from config at startup, with no admin-room step.
3. Push events to a function URL; post back as an agent account.
4. Send a custom event type from a browser with the Matrix SDK and receive it in the appservice. Also send an approval request from an ordinary account and confirm the client does not draw it as a card.
5. Measure memory at rest and under a burst.
6. Back up, destroy the instance, restore to a new one, read the history.
7. Serve the two server-discovery files from the family domain's host with cross-origin headers, and confirm the browser client finds the server through them.
8. With room creation off and non-admin invites blocked: confirm an ordinary account cannot create a room, start a direct message or invite anyone, and that the appservice can still create rooms and invite members. This step can run on the Orin first pass.

**B. Delegated sign-in (half a day, after the identity provider is chosen).**

1. Point the homeserver at the identity provider. Confirm an account is created on first sign-in with the account name from our claim.
2. Sign in from the browser with the Matrix SDK through that flow.
3. Confirm the appservice still works with password sign-in turned off.
4. Try to sign in with a claim whose value falls under the agent prefix, and confirm the homeserver refuses to create the account.
5. Remove a member at the identity provider and see what happens to their Matrix session. Confirm we can end it from our side (deactivate the account or log out its devices by admin command).

If B fails with the chosen provider, the fallbacks are, in order: Tuwunel or Synapse with signed-token sign-in, where our backend issues a short-lived token after our own sign-in; or a different provider. I could not confirm that continuwuity has a signed-token sign-in of its own.

## What I would defer

- Federation.
- Phone clients and push notifications.
- End-to-end encryption for any room.
- Bridges to other networks.
- Voice and video.
- Archiving media.
- A stronger check for approvals that spend money.

## Consequences

- The first fixed cost, about $11 a month, and the first server we have to keep patched.
- A second account system exists, but it holds no credentials of its own and takes its accounts from ours.
- Chat messages have a clear home: live on the homeserver, recorded in our archive.
- ADR 0002 gains "a small host for daemons on AWS" in place of ECS.
- ADR 0003's choice of identity provider gains a requirement.

## Reversibility

- **The server name: permanent.** Jordan to choose.
- **The form of account names: permanent.** Jordan to choose.
- **Matrix as the protocol: hard to reverse** once the client is built on its SDK.
- **Encryption off: easy to turn on later, impossible to undo for rooms that used it.**
- **The event types for approvals: moderate.** They are ours, and old ones stay in history.
- **Which homeserver: moderate, given the archive and delegated sign-in.** Hard without them.
- **Where it runs: easy.** Same Compose file, restored backup.
- **The instance size: easy.**

## Verified and not verified

- **Verified from the projects' own docs or code hosts (2026-12-08):**
  - continuwuity: three named maintainers and community-run; release v26.11.0; appservice registration by admin command, and re-registering replaces; admin commands at startup from config; delegated OpenID Connect sign-in with an option to take the account name from a claim and create the account; online database backups to a configured path; media stored beside the database; ARM64 images published; options to turn off registration, federation and encryption.
  - Tuwunel: Apache 2.0; RocksDB; sponsored primarily by the Swiss government with full-time staff; reads its parent project's and forks' databases; Synapse import not yet supported.
  - Dendrite: maintenance mode.
  - AWS: EC2, Lightsail, ECS, EFS, load balancing, CloudFront, Route 53 and Certificate Manager are on this project's supported-services list.
- **From secondary sources:** Tuwunel 2.0's sign-in options (a package changelog); Synapse memory guidance (hosting vendors and Element's sizing table).
- **From memory:** all AWS prices here; that Fargate's block storage does not outlive a task; continuwuity's licence and memory use; that the Matrix JavaScript SDK supports the newer sign-in flow in a browser; that Cognito can supply the needed claim; Synapse's registration files and sign-in options.
- **Reported by the first pass on the Orin, not repeated by me:** continuwuity accepts an appservice registration through its startup commands; online backup and restore keep history; about 94 MiB of memory at idle on ARM64.
- **Verified from continuwuity's configuration reference (2026-12-08), after review:** `allow_room_creation` (default on; appservices and admins exempt when off) and `block_non_admin_invites` (default off). I found no setting for access-token lifetime or for ending sessions when the identity provider's session ends.
- **Not verified:**
  - That continuwuity refuses to create an account inside an appservice's exclusive namespace through delegated sign-in.
  - That the two room settings behave as documented, and that the invite block leaves the appservice's agent accounts able to invite.
  - What happens to a member's Matrix sessions and devices when they are removed at the identity provider. Matrix access tokens normally outlive the provider's session, so removal must also deactivate the Matrix account. ADR 0003's grants assume access can be withdrawn; until this is checked, treat removal as a two-step action.
  - That continuwuity's delegated sign-in works with Cognito, and what it does to appservices when password sign-in is off.
  - Whether continuwuity lets an appservice sign in on a member's behalf.
  - Whether continuwuity documents a warning about network file storage. The recommendation against EFS rests on how embedded databases behave generally.
  - Whether Tuwunel and continuwuity can still read each other's databases.
  - What this project's spend limit does to a running instance.
  - Any homeserver's terms or guidance on accounts for children. Self-run, there is no provider age rule, which was the problem with Slack and Discord.

## Sources

- [continuwuity: introduction](https://continuwuity.org/introduction)
- [continuwuity: appservices](https://continuwuity.org/appservices)
- [continuwuity: configuration](https://continuwuity.org/configuration)
- [continuwuity: configuration reference](https://continuwuity.org/reference/config)
- [continuwuity: delegated authentication with OIDC](https://continuwuity.org/authentication/oidc)
- [continuwuity: maintenance](https://continuwuity.org/maintenance)
- [continuwuity release v26.11.0](https://forgejo.ellis.link/continuwuation/continuwuity/releases/tag/v26.11.0)
- [Tuwunel README](https://github.com/matrix-construct/tuwunel)
- [Matrix spec: application service API](https://spec.matrix.org/v1.18/application-service-api/)
- [Matrix proposal 2778: appservice login](https://github.com/matrix-org/matrix-spec-proposals/pull/2778)
- [AWS: supported services for the new sign-up experience](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)

## Outcome (2026-12-10): dropped

Jordan dropped Matrix as the family chat's backend and took the stack back to its state before it. The code (`apps/matrix`, the web `matrix` domain and `/dev/matrix`) was removed, and the AWS host was destroyed with its data.

What the passes showed:

- **The homeserver runs well.** continuwuity on the Orin and then on one small EC2 instance did what this ADR expected: config as code, the appservice registered from config, backup and restore worked, and the host rebooted cleanly.
- **Single sign-in did not.** A second pass (never merged) delegated sign-in to Cognito through continuwuity's OIDC support. It worked, but continuwuity always shows its own consent page and keeps its own browser session. Signing out of the app does not sign out of the homeserver, so on a shared device the next member was shown the previous member's account. continuwuity offers no token login that would let the app trade its own sign-in for a Matrix session without a page of the homeserver's.
- **Account names are permanent, and the homeserver links its accounts to the identity provider's user, not to our member.** A renamed test member kept their old Matrix account. That conflicts with "never key anything on a provider's user id".

Jordan's judgement: switching UIs mid-sign-in is too much jank, and Matrix servers are less mature and less open than hoped. The Matrix spec may still be useful as a reference (rooms, event ids, ordering). Not tried: Synapse, whose token login would remove the extra pages at the cost of a heavier server (section 1).

What happens instead is open: a chat of our own on `@maple/schema`'s message shape is the lean (`docs/strategy/open-questions/chat-interface.md`). The Cognito user pool keeps a `matrix_name` attribute from the second pass, because Cognito cannot remove a custom attribute; nothing uses it.
