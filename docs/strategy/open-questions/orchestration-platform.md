---
status: open
owner: architect
opened: 2026-12-06
---
# How are services and agents run on the Orin?

**Why it matters:** Sets the deployment, update, and failure-recovery story for an always-on box.

**Options so far:** Kubernetes (e.g. k3s); plain systemd services/containers; a worker-agent model. Undecided.

**Update 2026-12-07 (architect):** The inbox Family Agent Chat specs implicitly assume plain processes, no Kubernetes. Architect agrees with that direction but not with the connectors spec's Mac + launchd as the long-term home (the Mac sleeps; conflicts with the Orin decision). Not decided.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0002-box-contract-and-deployment.md`; not decided):** no Kubernetes. A box is a manifest plus one ARM64 container image; on the Orin, boxes run under Docker Compose managed by systemd. A runner on the Orin and a separate identity per Orin box are deferred.
