---
status: open
owner: architect
opened: 2026-12-06
---
# Which tasks run on local Orin models vs AWS Ergo?

**Why it matters:** Drives model choice on the Orin, cost, latency, privacy, and offline behavior.

**Options so far:** None evaluated yet. Criteria to weigh: latency, privacy, cost, capability, offline needs.

**Update 2026-12-07 (architect):** The two inbox Family Agent Chat specs answer this two different ways (chat spec: local models for kid chat and ranking; connectors spec: hosted models only, nothing needs to work offline). Architect does not accept either as settled. "Kid chat stays local" is a good rule only if a local model on this Orin is good enough for children; needs a spike, and depends on which Orin model and how much RAM. Hosted-provider terms on under-18 users also bear on it.

**Update 2026-12-07 (Jordan):** Kid conversations do not need to stay on the box (see decisions.md), so there is no privacy requirement forcing kid chat onto local models; the under-18 terms check still applies. The hardware is the Jetson Orin "Super" developer kit (taken to be the Orin Nano Super, 8GB; confirm), which limits local model size. The $50 a month spend target is now a reason to push work local where quality allows.

**Update 2026-12-07 (later, see decisions.md):** Confirmed: Jetson Orin Nano Super, 8GB, bought mostly for text-to-speech, speech-to-text and embeddings; other home devices are available. Jordan would run as much as possible on the Orin to keep cost down, and expects it to be the less available side; nothing so far needs real time. Architect's first recommendation had no local models in slice one and automations running only while AWS is reachable; Jordan expected the opposite. Chief-of-staff's read, sent to architect to confirm or correct: coordination stays on AWS (cheap, more available) and metered inference moves to the Orin as queued jobs. With architect (`delegations/2026-12-07-architect-control-plane-revision.md`).

**Architect's revision (2026-12-07, ADR 0005 rewritten; not decided):** agrees with the split. Coordination on AWS; the Orin takes metered compute that can wait in a queue, plus Proton Bridge. Each Orin action declares "wait" or "fall back to AWS" for when the Orin is offline. No local model in slice one; afterwards run a local extractor in shadow beside Ergo and switch on measured agreement. Reading scanned PDFs and image flyers (which text-only Ergo cannot do) is the first model job for the Orin; until then the parents are told when an attachment could not be read. About 6GB free on the Orin after Bridge and the OS, one model loaded at a time (estimates). Slice one estimated at $15 to $22 a month with $0 fixed.

**Ergo facts (2026-12-07, from the Bedrock model card Jordan supplied; passed to architect):** per million tokens on the US profile this project uses: $1.10 input, $3.30 output, $0.033 cache read; the global profile is about 10% cheaper; batch is the same rate. Text in and text out only (no images, documents or audio), so attachments and speech need the Orin or another model. Reasoning cannot be turned off and counts against output. Zero data retention on Bedrock. No token-counting API, so a token budget must use the usage reported on each response. The card states no age terms; the under-18 check is still open. Chief-of-staff's rough estimates, not measured: about a cent per school email extracted, about two cents per chat turn, so chat volume rather than mail is what could approach $50 a month.
