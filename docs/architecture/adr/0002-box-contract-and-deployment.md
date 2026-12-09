# ADR 0002: Box contract, deployment tool, and how the Orin is run

- **Status:** proposed (2026-12-07; revised the same day after Jordan's answers)
- **Answers:** `open-questions/iac-tool.md`, `open-questions/orchestration-platform.md`; the "how much shared platform first" part of `platform-framing.md`
- **Related:** ADR 0001, ADR 0003, ADR 0005

**What changed in this revision:** the manifest gains `instances` and a per-action offline policy; the runner is a durable function, so action calls to the Orin are suspended waits (ADR 0001); the cost note on image storage; the Orin's role is stated in ADR 0005.

## Context

Logged decision: the project is a set of services ("boxes"), each deployable to AWS or to the Orin when it has to bridge to on-prem. Everything is infrastructure-as-code in one open-source repo.

Constraints found earlier: IoT Greengrass, AWS Client VPN and Site-to-Site VPN are not available in this project. Systems Manager, IoT Core, Lambda, ECS and CloudFormation are. Spend target is about $50 a month.

Lesson from jarvis-net: solid infrastructure, hand setup over SSH, and the user-facing agent tier never built. So the contract below is the minimum that makes slice one work in two locations.

## The box contract

A box is a folder in the repo with a **manifest** and code. The manifest is data in the shared schemas package, so deployment, the action registry, permissions and the model's context all derive from one place, as on Prior Art.

A manifest declares:

| Field | Meaning |
| --- | --- |
| `name` | Unique. Becomes the box's identity. |
| `publishes` | Event types this box may emit, from the event registry. |
| `actions` | Actions it offers: name, input and output schema, the permission a caller needs, and whether the action "leaves the house" (needs an approval step before it). |
| `consumes` | Event types it wants delivered. |
| `needs` | What it must reach: vault paths, database records, Parquet datasets, outbound hosts, and model access by **rung** (`local`, `small`, `mid`, `top`) and capability, never by model name (ADR 0006). |
| `runtime` | `function` (handles one request and exits) or `daemon` (long-running, may hold local state). |
| `placement` | `aws` or `orin`. Chosen per deployment in household config, with a default in the manifest. A box that can run in both places may be deployed in both, which is what lets an action fall back to AWS when the Orin is offline. |
| `instances` | `one`, or `per-member` for a box that runs once for each named family member with only that member's vault path. The mail collector is the first: one Proton Bridge and collector per parent (ADR 0005). |

A box talks to the control plane the same way in both places:

- It **publishes** events to the event intake queue.
- It **receives** action calls and events from its own queue.
- It **replies** to an action call by publishing a completion event.

Queues, not direct calls. That gives one mechanism for AWS and the Orin, and a box that is offline finds its work waiting.

Each action that can run on the Orin also declares what a run does if the Orin stays offline past the action's timeout: **wait** or **fall back to AWS**. The runner holds the run as a suspended wait in the meantime, at no cost (ADR 0001, ADR 0005).

Other devices at home fit this contract without change: any machine that can be enrolled and run a box image can pull from a queue. Not designed further here.

## Options considered

### IaC tool

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| **AWS CDK (TypeScript)** | **Recommend** | Same language as the boxes and the schemas package, so a manifest can generate its own queue, role and least-privilege policy. AWS-only, which matches "built on AWS". Produces CloudFormation, which is available here. |
| Terraform or OpenTofu | No | Better if we had non-AWS infrastructure to manage. We do not, and it adds a second language and a state file to look after. |
| SAM or raw CloudFormation | No | Works, but no way to generate resources from manifests without a templating layer. |

### One deployment definition, two targets

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| **A. One ARM64 container image per box.** On AWS a `function` box runs as a Lambda from that image and a `daemon` box runs on ECS (ADR 0008 proposes a small EC2 host running Docker Compose instead, the same way as the Orin). On the Orin both run under Docker. | **Recommend** | The Orin and AWS Graviton are both ARM64, so one image runs in both places. Lambda keeps AWS-side cost at zero when idle. Two thin entry points per box (Lambda handler, queue poller). |
| B. ECS everywhere, with ECS Anywhere on the Orin | Not now; worth a spike later | One CDK construct for both targets and a separate IAM role per box on the Orin. Costs about $7 a month for the external instance, and I have not verified the ECS agent on the Jetson's kernel. Everything on AWS would be always-on containers, which costs more than Lambda. |
| C. k3s on the Orin, EKS or k3s on AWS | No | A cluster to run for a handful of processes. EKS alone exceeds the spend target. |
| D. Lambda on AWS, hand-run processes on the Orin | No | This is hearth plus launchd again. No shared definition. |

### Running and updating the Orin

| Option | Verdict | Tradeoff |
| --- | --- | --- |
| **Docker Compose under systemd, managed through Systems Manager** | **Recommend** | Boring and recoverable. The Compose file is generated from the manifests whose placement is `orin`. Systemd restarts on boot and on failure. Systems Manager gives remote commands and patch visibility with no inbound port. |
| ECS Anywhere | Spike later | See B above. |
| Ansible pushed from a laptop | No | Depends on someone at a keyboard on the home network. |
| k3s | No | See C. |

### Link between the Orin and AWS

Outbound HTTPS only, from the Orin to AWS APIs. No inbound port at home, no VPN, no tunnel. (The first-pass Matrix homeserver in ADR 0008 listens on the home network only; nothing is opened to the internet.)

| Option for the Orin's credentials | Verdict | Tradeoff |
| --- | --- | --- |
| **Systems Manager hybrid activation** | **Recommend for slice one** | Registers the Orin as a managed node with an IAM role and rotating credentials. One role for the whole Orin. Standard tier has no charge. |
| IoT Core credential provider | Next step, when a second Orin box exists | A certificate and role per box: short-lived identity and an allowlist per role, which is jarvis-net's broker pattern on AWS. More setup. |
| A long-lived access key on the Orin | No | A static secret on a box in the house. |

## Recommendation

1. **CDK in TypeScript.**
2. **A box is a manifest plus one ARM64 image.** Lambda or ECS on AWS, Docker on the Orin. (ADR 0008, still proposed, would replace ECS here with a small host running Docker Compose. This line changes only if that ADR is accepted.)
3. **The Orin runs Docker Compose under systemd**, enrolled with Systems Manager. No Kubernetes.
4. **Boxes talk through queues.** The Orin only makes outbound calls.
5. **`deploy` is one command** that reads household config (account, Region, domain, family members, which boxes are on and where) and does both sides: CDK for AWS, then a Systems Manager command that makes the Orin pull images and apply the generated Compose file.

What the Orin's role may do in slice one, and nothing else: send to the event intake queue, read its own box queue, write raw mail objects to one storage prefix, read its own vault paths, pull its images.

## What I would defer

- Moving a running box between AWS and the Orin with one switch. Slice one places each box once.
- A separate identity per box on the Orin (IoT Core or ECS Anywhere).
- A host for `function` boxes on the Orin. Slice one has one Orin box and it is a daemon.
- Local models on the Orin. Slice one uses none; the first follow-ups are reading scanned attachments and a shadow extractor (ADR 0005).
- Using the other home devices.
- Firecracker, or any runtime other than Docker on the Orin (ADR 0007).
- An event bus with archive and replay. An intake queue, an event log table and a router are enough.
- The Siri SSH bridge. When it comes, it is a box with placement `orin`.

## Consequences

- One mechanism for both locations, at the price of queue latency (a second or two) on every action call. Fine for mail and calendar; chat replies do not go through it.
- Clone-and-deploy is a config file, AWS credentials and an Orin enrolment code.
- No fixed cost, except a few cents a month to store the Orin's images in the AWS registry. (ADR 0008, still proposed, would add about $11 a month for a chat server.) Building the images on the Orin from the repo would make that zero; I would pay the cents.
- The Orin can be rebuilt from the repo: flash, install the agent, enrol, deploy. Proton Bridge's sign-in is the one step that stays by hand (ADR 0005).
- Losing the internet at home stops Orin boxes from publishing; they keep a local outbox and catch up. Queues hold work for the Orin for up to 14 days (from memory).

## Reversibility

- **CDK: moderate.** The manifests are ours; the generator could target another tool.
- **Queues as the box interface: moderate.** It is a contract every box implements.
- **Manifest fields: hard-ish.** Every box depends on them. Keep the list short.
- **Compose versus ECS Anywhere on the Orin: easy.** Same images.

## Verified and not verified

- **Verified:** service availability in this project (Greengrass, Client VPN and Site-to-Site VPN unsupported; Lambda, ECS, IoT Core, Systems Manager, CloudFormation supported); the project's service allow-list permits all Lambda, queue, Systems Manager and CloudFormation actions, and its role protections apply only to AWS-managed roles; as a spend limit nears, the controls deny creating functions, queues and schedules as well as invoking functions, so deploys would fail then too; Systems Manager standard tier has no charge for up to 1,000 hybrid nodes.
- **Conflicting:** one AWS blog says the advanced tier was removed and hybrid nodes are now pay-per-use. Check pricing before relying on "no charge".
- **From memory:** hybrid-activated nodes expose their role's credentials to other processes on the box; ECS Anywhere pricing and per-task roles; Lambda running ARM64 container images; queue retention of 14 days.
- **Not verified:** that `cdk bootstrap` works under this project's service controls (it creates resources, so I did not run it); Docker and the Systems Manager agent on the Jetson's OS image.

## Sources

- [AWS: supported services for the new sign-up experience](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)
- [AWS: Systems Manager instance tiers](https://docs.aws.amazon.com/systems-manager/latest/userguide/fleet-manager-configure-instance-tiers.html)
- [AWS blog: Systems Manager multicloud pricing change](https://aws.amazon.com/blogs/multicloud/centralize-your-multicloud-management-in-aws-systems-manager-with-automated-onboarding-and-simplified-pricing/)
