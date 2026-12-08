---
status: open
owner: architect
opened: 2026-12-07
---
# What are the rungs of the model ladder, and how does an agent pick one when it delegates?

**Why it matters:** Agents should match a delegated agent to the task (decisions.md, 2026-12-07): Qwen on the Jetson overnight at the low end, Ergo at the high end, with the house and personal agents probably on Ergo and delegating down. It is the main lever on model cost, and it decides what the Orin runs.

**Known so far:**
- Top rung: Ergo, $1.10 input and $3.30 output per million tokens on the US profile, text only.
- Bottom rung: a small local model on the Orin (8GB, about 6GB free, one model loaded at a time; estimates), run as queued, non-real-time jobs.
- Candidate middle rungs on Bedrock, from the pricing page read 2026-12-07 (US Regions, per million tokens, input/output; page was truncated, and availability in this project and from us-east-2 is not checked): Gemma 3 4B $0.04/$0.08; Nemotron Nano 2 $0.06/$0.23; GLM 4.7 Flash $0.07/$0.40; Ministral 3B to 14B $0.10 to $0.20 flat; Qwen3 Next 80B $0.15/$1.20; Nemotron 3 Super 120B $0.15/$0.65; Qwen3 VL 235B $0.53/$2.66; DeepSeek v3.2 $0.62/$1.85. Flex tier is 50% off Standard, and Batch 50% off where listed.

**To settle:** three or four rungs and what each is for; whether the rung is declared on the task or action (chief-of-staff's lean) or chosen by the delegating model; how the swappable model boundary appears in an agent or box definition; how the daily token budget counts across rungs; whether a cheap vision-capable rung should read scanned PDFs and image flyers in slice one.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0006-model-ladder-and-delegation.md`; not decided):** four rungs named by role, mapped to models in one household config table so a model swaps in one line: local (small Qwen on the Orin, not chosen yet), small (Amazon Nova Lite, $0.06/$0.24, also reads images), mid (Qwen3 Next 80B or Nemotron 3 Super 120B, to be compared), top (Ergo). Agents pick a registered task type, which carries its rung, tools, output form, token cap and offline policy; they never pick a model. One step up on failed validation, then stop. Budget in dollars across rungs. Slice one uses top and small, with small reading scanned PDFs and image flyers. Models verified as listed and authorized in us-east-2; none invoked yet; third-party terms for under-18 use unchecked.

**Status:** awaiting Jordan.
