# ADR 0003: Identity and permissions

- **Status:** accepted for people (2026-12-09); the rest proposed (2026-12-07)
- **Design:** `docs/superpowers/specs/2026-12-09-cognito-identity-design.md`
- **Answers:** `open-questions/identity.md`
- **Related:** ADR 0002 (box identities), ADR 0004 (vaults and scopes)

## Context

Identity is a core control-plane service (logged 2026-12-07). It covers:

- **Five people:** two parents and three kids aged 10, 8 and 5. Parents can read the kids' conversations and data.
- **Agents:** a house agent, a personal agent per parent, later an agent per kid.
- **Boxes:** services on AWS and on the Orin.

Prior Art used Auth0 with permissions of the form `verb:resource@scope` carried in the token, checked in the front end for convenience and in the back end for security, from one shared list.

## Options considered

### For people

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| **Amazon Cognito user pool** | **Recommend** | On AWS, defined in CDK, so another household gets it by deploying. Free at this size: 10,000 monthly users on the Lite and Essentials tiers. The household is the operator of its own user directory, so no outside vendor is holding accounts for the kids. Rougher developer experience than Auth0. |
| Auth0 | No | Jordan knows it and it is nicer to work with. It is not AWS, it is a second vendor every cloning household must sign up with and configure by hand, and its terms on child end users would need checking. Breaks "built on AWS" and weakens clone-and-deploy. |
| The chat platform as the identity source | Depends on product | Only possible if a hosted platform is chosen. Discord requires users to be 13 or older, which rules it out for all three kids. Slack is a workplace tool; I could not confirm its current minimum age. A self-built or self-hosted chat has no identity of its own to borrow. |

### For agents and boxes

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| **IAM roles for boxes; agents as records in the core store** | **Recommend** | A box's role and policy are generated from its manifest (ADR 0002). An agent is not a login: it is a row with an owner and a list of grants, and it runs inside a box. No tokens to mint. |
| Cognito machine-to-machine clients | No | Charged per token request with no free tier, and adds nothing over IAM here. |

### For authorization

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| **Prior Art's permission strings, checked by a shared library** | **Recommend** | One list in the schemas package drives the API, the chat UI and the action registry. Small and already familiar. |
| Amazon Verified Permissions (Cedar) | Defer | Available in this project and a good fit if rules get complicated. Overkill for five people and four roles. |

## Recommendation

### People

- One Cognito user pool per household. No self sign-up. A parent creates every account.
- **Decided 2026-12-09:** Jordan chose Cognito over Clerk (Clerk fails the same built-on-AWS and clone-and-deploy test as Auth0). People sign in with a changeable username (`preferred_username`) or, for parents, an email; the Cognito username is a generated UUID nobody types. These sign-in settings are fixed when the pool is created.
- **Decided 2026-12-09:** a pre token generation trigger finds the member through `IdentityLink` and puts the member id, household id, role and display name into the ID token. An account with no link cannot sign in. No API is needed for the web app to know who is signed in.
- Each person has a stable **member id** in the core store. The Cognito user maps to it. Nothing else in the system keys on the Cognito id, so the provider can be replaced later.
- Role comes from the member's row in the core store (through the trigger), not from a Cognito group.
- Kids' accounts have no email or phone of their own. How a 5-year-old signs in (a parent signs a family device in for them, a picture PIN, something else) is a product question.

### Permission grammar

`verb:resource@scope`, as on Prior Art, with a family hierarchy in place of Prior Art's institution hierarchy:

```
household   everything in the house
   |
  kids      the kids' data (what a parent has over children)
   |
  self      only your own
```

Higher includes lower. Examples:

| Who | Has | Meaning |
| --- | --- | --- |
| Parent | `read:conversation@household` | Can read every conversation, including the kids' |
| Kid | `read:conversation@self` | Only their own |
| Parent | `approve:action@household` | Can approve what leaves the house |
| Parent | `read:mail@self` | Their own mail; not the other parent's |

Note the last row. One parent does not get the other parent's mail through `@household`. Mail and personal calendars are `@self` only, with sharing by an explicit rule (hearth's sender list is such a rule).

### Agents

- An agent **acts for** one member or for the household.
- Its grants are a declared subset of what its owner holds. It can never hold more.
- Every action call is checked twice: the agent has the grant, and the automation's author had it when the definition was enabled.
- An agent's model is only shown the actions it is allowed to call, as the connectors spec proposed.

**Note 2026-12-11:** the "declared subset of what its owner holds" line above is superseded by "nobody grants what they don't hold", and agents gain a shared principal, several owners and an `owner` scope. See [decisions.md](../../strategy/decisions.md), "Agents are stored definitions run by Strands; no @tanstack/ai".

### Boxes

- AWS: an IAM role per box, generated from the manifest's `needs`.
- Orin: one node role in slice one, scoped to the boxes placed there (ADR 0002).

### What the chat needs from identity

- A signed-in person with a member id and a role on every message and every approval.
- Membership of rooms derived from role and member id (parents room, family room, a kid's room).
- A session that lasts on a phone without frequent sign-in.
- If product picks a hosted chat platform, a mapping from that platform's user to the member id. The member id stays the source of truth.

## What I would defer

- Verified Permissions.
- A stronger confirmation for actions that spend money (`approval-model.md`). The permission exists; the mechanism is product's.
- Giving people AWS identities of their own. People reach AWS only through the app. `CLAUDE.md` also says not to assign roles to team members.
- Guests (grandparents, a sitter).

## Consequences

- Another household gets identity by deploying, with family members listed in their config file.
- Parent-over-kid is one rule in one place, not a per-feature decision.
- Cognito's hosted sign-in pages are plain. A custom sign-in screen in the chat app is likely.

## Reversibility

- **Provider: moderate**, because of the member id. Passwords cannot be exported from Cognito, so a move means five people set new credentials.
- **Permission grammar and scope names: hard to reverse.** They end up in stored automations, agent grants and every box manifest. Jordan to confirm.
- **Member ids: hard to reverse.** Every record carries one.

## Verified and not verified

- **Verified:** Cognito's 10,000-user free tier on Lite and Essentials; no free tier for machine-to-machine token requests; Discord's minimum age of 13; Prior Art's permission format and scope hierarchy, from its wiki.
- **Not verified:** Slack's current minimum age; Auth0's terms on child end users; whether AWS's own terms say anything about a family directory that includes children; the terms for under-18 users of Ergo on Bedrock, which the kid-agent decision depends on.
- **From memory:** Cognito passkey support on the Essentials tier; that Cognito cannot export password hashes.

## Sources

- [Amazon Cognito pricing](https://aws.amazon.com/cognito/pricing)
- [Discord Terms of Service](https://discord.com/terms)
- [Slack User Terms of Service](https://slack.com/terms-of-service/user)

## Update (2026-12-11)

Roles are now database rows a person can hold several of, and access is checked by permission only; see `docs/strategy/decisions.md` (2026-12-11) and `docs/superpowers/specs/2026-12-11-team-management-design.md`. Where this ADR describes a fixed role per person, read that instead.
