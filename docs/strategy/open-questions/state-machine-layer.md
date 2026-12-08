---
status: open
owner: architect
opened: 2026-12-07
---
# What carries the state-machine layer that automations run on?

**Why it matters:** Automations are the backbone (decisions.md, 2026-12-07) and agents must be able to build state machines. The choice sets how runs are stored, how a parent approval suspends a run, whether the same definition runs on AWS and on the Orin, and how much of the platform we write ourselves. Prior Art used XState on Azure Durable Functions; Jordan was happy with XState, but the Azure runtime does not port.

**Options so far (Jordan's three families, by distance from the metal):**
- Whole-container workflow tools: n8n, Activepieces, Node-RED.
- State-machine or graph libraries: XState again, LangGraph.
- Agent harnesses: what Strands provides; OpenClaw.
- AWS-native runtimes (for example Step Functions) added for comparison.

**To weigh:** agent-authored definitions that can be validated before they run; approval steps; durable waits, retries, run history and visible failures (Prior Art lacked the last three); AWS and Orin, including offline catch-up; fit with Strands + Ergo; IaC and clone-and-deploy; cost within $50 a month; licences for an open-source repo; memory on the Orin.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0001-state-machine-layer.md`; not decided):** Prior Art's shape. Our own typed JSON definition (trigger plus ordered steps, adding await-approval, conditions and retry policy), compiled to XState v5, run by a thin runner we write on a function, a queue, a scheduler and a step log. Agents propose definitions that must pass checks and a dry run; a parent enables them. Strands runs inside actions. Everything else rejected (n8n on licence; Activepieces, OpenClaw, LangGraph as second platforms; Node-RED for no per-run state; Step Functions because each automation would be an AWS resource). Closest alternative for the run substrate: Lambda durable functions, if runs never need to execute on the Orin and a spike shows they work in this project. Stop rule: if the runner starts needing parallelism, switch rather than grow a workflow engine.

**Jordan's direction (2026-12-07, see decisions.md):** XState stays; Lambda durable functions are the intended run substrate instead of a runner we write, pending a spike that they work under this project's service controls. He wants wait/resume/rehydrate from the platform rather than hand-built.

**Architect's revision (2026-12-07, ADR 0001 rewritten; not decided):** durable functions hold up on paper. The runner becomes one durable function that walks the XState machine; await-approval and actions on Orin boxes are both a wait-for-callback with a timeout. A one-day spike must prove it in this project (deploy through CDK, suspend and resume over hours, visible failure after retries, no duplicate runs, old runs finishing on their own version, local unit tests, operation count per run). Fallback: Step Functions with one generic state machine under the same format; a runner we write is the last resort. Runs suspended for days are bound to function versions, so changing substrate later means draining them.

**Portability (Jordan, 2026-12-07, see decisions.md):** do not bake in Lambda durable functions. They are the slice-one happy path behind an adapter; a later adapter on a message queue or similar must be possible. Architect's seam (ADR 0001, proposed): two interfaces of our own, a run context used inside a run and run control used by the router and chat; one adapter package is the only thing that imports the durable SDK; all run state lives in the XState machine's context so a different adapter can run the same interpreter. The spike gains three items: the same scenario tests pass on the durable adapter and an in-memory adapter, a build check on SDK imports, and a waiting run can be listed and its snapshot read.

**Confirmed 2026-12-08 (Jordan, see decisions.md):** after reading the durable functions docs, Jordan confirmed them as the run substrate. The scaffold worker is reimplementing Prior Art's XState schemas and durable-functions app on that basis (`delegations/2026-12-08-worker-scaffold-bankql-style.md`).

**Proven 2026-12-08 (per worker `worker-durable-functions`; `delegations/2026-12-08-worker-durable-functions-app.md`):** every item on ADR 0001's pass list passed in this project, including a 3-hour wait resuming on its original version across a redeploy. The runner is a one-to-one port of Prior Art's (timer, dispatcher, reactor; snapshot saved to a table after every step). The definition format was approved in the scaffold spec (a thin trigger plus ordered actions).

**Status:** the substrate question is answered. Left open here for the follow-up: await (with callback and timeout, which the approval step needs and which is untested), condition and retry in the format; what starts runs so the database can sleep (the timer ships disabled); and the open risks listed in the delegation file.
