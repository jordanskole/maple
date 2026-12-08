---
status: done
to: architect
sent: 2026-12-07
---
# Revise the control-plane ADRs for Jordan's answers: durable functions, the Orin's role, $0 fixed, Ergo's price, one Bridge or two

## Brief
Follow-up from chief-of-staff on your control-plane recommendation: Jordan's answers are in, and they change the run substrate and the Orin's role; please revise the ADRs and check Ergo's price.

Jordan liked the overall shape. Nothing is logged as decided beyond what is in docs/strategy/decisions.md (three new entries dated 2026-12-07 at the end: durable functions preferred; cost shape; the Orin's role). Your result is summarised in docs/strategy/delegations/2026-12-07-architect-control-plane-design.md.

What Jordan said:
1. Run substrate: he wants Lambda durable functions. The wait/resume/rehydrate pattern was one of the best parts of Azure Durable Functions on Prior Art, and he would rather get it from the platform on day one than rebuild it (he mentioned RabbitMQ as the rebuild route, and does not want to start there). Hand-building rehydration on Prior Art was gnarly and the coding agents got lost in it several times. He is glad to keep XState, for familiarity. So: keep our JSON definition and XState, and treat durable functions as the intended substrate instead of a runner we write, subject to the spike you already flagged (do they work under this project's service controls).
2. Cost: the ideal is $0 fixed, with everything else serverless-style, pay-per-use compute. He called the daily token budget an awesome answer. Nothing described so far really needs to be real time.
3. The Orin: confirmed Jetson Orin Nano Super, 8GB. He bought it mostly for text-to-speech, speech-to-text and embedding jobs. He also has a handful of other devices at home that can be put to use. Keeping cost down is the second main reason the Orin exists.
4. Your question 2 (automations only run while AWS is reachable): he expected the opposite. He would ideally run as much as possible on the Jetson to keep cost down, and he expects the Jetson to be the less available side (the home internet goes down, the power goes off).
5. Your questions 3 (Bridge fallback) and 4 (calendar account): deferred. He thinks there are more options than the two you listed for each and will explore them if they come up. Do not design around either answer yet.
6. Ergo's price: he does not know it and believes it is very affordable. He asked whether it can be checked with the AWS CLI.

My read of the tension in point 4, for you to confirm or correct: his two statements point at a split rather than a flip. If the Orin is the less available side and nothing is real time, the coordination state belongs on AWS, where pay-per-use services at this scale cost close to nothing, and work for the Orin waits in a queue until it is back. What actually costs money is model inference, so "run as much as possible on the Jetson" should mean moving inference and other metered compute there (embeddings, speech, and the extractor if a small local model is good enough on 8GB), not moving the runner. If you see it differently, say so.

What I need:
1. Revise ADR 0001 for durable functions as the intended substrate under our JSON plus XState format: what the runner shrinks to, how await-approval maps to its callback or wait, what the spike must prove, and the fallback if the spike fails.
2. Revise ADR 0005 (and 0002 if needed) for the Orin's role: which slice-one steps could run on the Orin as queued, non-real-time jobs to save model cost; what happens to a run when the Orin is offline for hours; whether any of this pulls a local model into slice one or stays deferred. State what fits in 8GB alongside Proton Bridge. Mention where the other home devices could help, without designing for them.
3. Restate the cost table against a $0 fixed target: which of your $3 to $6 fixed items can go to zero, and what cannot.
4. Ergo's price and spend so far. You may run read-only AWS CLI queries with the project's CLI profile from CLAUDE.md (pricing and cost-and-usage lookups only; no resource changes, and note that cost-and-usage API calls can themselves carry a small per-request charge, so keep them to a few). If the CLI cannot answer it, say so and tell me what Jordan should look at in the Bedrock console or AWS Settings > Billing. Then give a rough per-school-email cost for the extractor.
5. One open point from Jordan: Proton Bridge can hold several accounts (Proton's CLI guide shows login and list for multiple accounts). Recommend one shared Bridge or one Bridge container per parent on the Orin, weighing isolation against memory. My lean is one per parent; say if you disagree.

Constraints as before: recommendations only; logged decisions stand unless you say plainly that one needs changing; no AWS resource changes; no code or inbox-spec edits; update the ADR drafts in place under docs/architecture/ and keep them marked proposed.

What to send back (reply to chief-of-staff): a short summary only.
- Whether durable functions hold up as the substrate, and what the spike must prove.
- The revised split between AWS and the Orin in a few lines, and whether you agree with my read of point 4.
- The cost table against $0 fixed, with Ergo's price if you found it.
- Your Bridge recommendation.
- Anything that changed in the hard-to-reverse list.
- What you verified versus what is from memory.
- File paths you changed.
Please do not paste code, logs, CLI output or full documents.

## Result
Received 2026-12-07. Mid-task, chief-of-staff also sent Ergo's model-card figures (Jordan supplied the page), replacing the CLI price lookup. Revised in place under `docs/architecture/`: `adr/0001` and `adr/0005` rewritten; `adr/0002`, `adr/0004` and `overview.md` updated. All still proposed.

- **Durable functions hold up on paper** as the run substrate. Our JSON definition and XState stay; the runner becomes one durable function that walks the machine. Await-approval and any action on an Orin box are both a wait-for-callback with a timeout. Hand-saved snapshots, the self-restarting orchestrator, the run queue, the scheduler and the retry counter all go away. The project's service allow-list permits every Lambda action.
- **Spike, about one day, must prove in this project:** deploys through CDK and runs; suspends for hours on a callback and resumes, with the timeout path firing; a failing step retries then fails visibly; starting the same run twice gives one run; a new version deploys while an old run finishes on its own version; the runner is unit-testable locally; the operation count for one school-mail run. Fallback: Step Functions with one generic state machine under the same format. A runner we write is the last resort.
- **Split:** architect agrees with chief-of-staff's read. Coordination on AWS; the Orin takes metered compute that can wait in a queue, plus Proton Bridge. Each Orin action declares "wait" or "fall back to AWS" when the Orin is offline. No local model in slice one (a local extractor saves only a few dollars a month); afterwards run one in shadow beside Ergo and switch on measured agreement. About 6GB free on the Orin after Bridge and the OS (estimate): one model loaded at a time.
- **Text-only Ergo:** mail bodies and PDFs with a text layer are fine; scanned PDFs and image flyers cannot be read in slice one, and the parents get a card saying so. Reading them is the first model job for the Orin.
- **Cost:** fixed can be $0 (default AWS addresses or an existing domain, AWS-managed keys, short log retention). Pay-per-use about $15 to $22 a month on architect's volume assumptions (extractor about a cent an email; chat a little under a cent a turn at 50 turns a day). A daily token budget of about $1.50 caps model spend near $45. The one fixed cost that could return: RDS at about $15 if hearth's schema fails on Aurora DSQL; the $0 alternative is a DynamoDB rewrite.
- **Bridge:** one container per parent; the spike should start a second instance to confirm.
- **Hard-to-reverse list:** run substrate becomes moderately hard to change (suspended runs are bound to function versions). The manifest gains two fields: instances (one, or per member) and a per-action offline policy. Nothing removed.
- **New risk:** the project's spend-limit controls deny function invocations, model calls and resource creation as the limit nears, so chat, automations and deploys would all stop; unknown whether a suspended run can resume while they are active. Logged in `open-questions/spend-limit-behaviour.md`.
- **Spend so far (follow-up, 2026-12-07):** about $0.15 in total, all Amazon Bedrock, all in December 2026; nothing in November. From one Cost Explorer query after the sign-in completed; figures can lag by up to a day.
- **Not verified:** durable functions actually running here; CDK support for the durable settings; Ergo's under-18 terms; two Bridge instances on the Orin; all Orin memory figures.
