---
status: open
owner: product
opened: 2026-12-06
---
# What is the primary chat interface?

**Why it matters:** It's how the family talks to the system day to day; it shapes notifications, multi-user identity, and how agents post.

**Options so far:** Hosted Zulip; Stoat; another Matrix-style hosted service; self-hosted/custom (only if necessary).

**Update 2026-12-07:** The inbox spec `docs/superpowers/inbox/Family Agent Chat Design Spec.md` proposes self-hosted Matrix (continuwuity, federation off) with Element X on phones, which is the "only if necessary" option rather than the hosted lean in `vision.md`. The connectors spec adds Duet (from hearth) as a second interface and reopens where the Matrix server runs. Reviewed by product and architect 2026-12-07; not decided. Product: don't accept self-hosted by default, no reason is given for why hosted fails, and with no bridges everyone must move to Element X plus a VPN off Wi-Fi. Architect: agrees with self-hosted only with a backup plan and a spike on the Orin; the server name is permanent (baked into user IDs) and switching homeserver software later loses accounts and history. AWS Client VPN is not available in this project.

**Update 2026-12-07 (Jordan's answers, see decisions.md):** Constraints are now fixed; the platform is not. The family uses iMessage today. Wanted: a Slack/Discord-style family chat with agents as participants, and it should be fun for the kids. Self-hosting is not required (it was suggested for extensibility and portability). No VPN: either expose the home network or deploy chat to AWS. The first slice includes a chat interface modelled on bankql's.

**Still to settle:**
- Which platform. The kids are 10, 8 and 5; Slack and Discord both set minimum ages above that in their terms, which may rule them out for kid accounts and push toward self-hosted or a custom chat. Needs checking.
- If self-hosted: at home (exposed) or on AWS, within the $50 a month target.
- ~~Whether the first-slice chat is the same thing as the family chat or a simpler interface that comes before it.~~ Answered 2026-12-07: the family-style chat is the core, so the first slice's chat is multi-person from the start (see decisions.md). Reference point for look and feel: bankql's web chat (own browser app, streamed replies, model-rendered tiles), which is single-user with no logins, so it is a style reference, not a base to reuse as is.
- Build our own (bankql-style, made multi-person) or adopt a platform and put agents in it.
