---
status: open
owner: architect
opened: 2026-12-06
---
# Which infrastructure-as-code tool?

**Why it matters:** Everything must be deployable from this open-source repo; the IaC tool shapes the repo layout, contributor experience, and how the Orin side is provisioned.

**Options so far:** AWS CDK (TypeScript — matches the existing Strands TS code; natural default), CloudFormation/SAM, Terraform/OpenTofu. Also: how Orin setup is made declarative (e.g. IoT Greengrass v2, SSM hybrid nodes, plain scripts/Ansible).

**Update 2026-12-07 (architect):** IoT Greengrass is not available in this project (new AWS experience), so it drops out as an option for the Orin side. Systems Manager is available. The two inbox Family Agent Chat specs do not mention IaC at all; this question still gates build work.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0002-box-contract-and-deployment.md`; not decided):** AWS CDK in TypeScript, generating each box's queue, role and policy from its manifest. The Orin side is Docker Compose under systemd, enrolled with Systems Manager for rotating credentials and remote commands. CDK bootstrap under this project's service controls is not yet verified.

**Partly decided 2026-12-08 (see decisions.md):** the AWS side is CDK in TypeScript (Jordan, in the durable-functions spec). Stays open for the Orin side (Docker Compose under systemd with Systems Manager is still only a proposal) and until CDK bootstrap is shown to work in this project.
