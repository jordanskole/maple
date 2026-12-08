---
status: open
owner: architect
opened: 2026-12-07
---
# Does Firecracker have a place in this system, and where?

**Why it matters:** Jordan flagged Firecracker (the microVM technology) for architect with enthusiasm and no detail. It could change the box runtime or how agent-run code is isolated, both of which are hard to change later.

**Candidate uses (chief-of-staff's guesses, not Jordan's words):**
- An isolation boundary for code and tools that agents write or run, including smaller delegated agents.
- Running boxes on the Orin or other home devices with stronger isolation than containers.
- A portable box runtime that matches what Lambda uses underneath.

**To check:** whether it runs on the Jetson Orin Nano at all (it needs KVM on the ARM64 Jetson kernel); memory overhead on 8GB; what it would replace in ADR 0002 (Docker Compose under systemd); how it relates to Strands' own sandbox options.

**Needs from Jordan:** what he has in mind for it.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0007-firecracker.md`; not decided):** not adopted for slice one. Isolation for agent-run code: later, and through a separate AWS function (already a microVM) or Strands' sandbox rather than running Firecracker ourselves; agents here author data, not code. Boxes on the Orin: no (likely needs a rebuilt kernel, no GPU inside a microVM, fixed memory per VM); an Intel or AMD home machine would be the place if untrusted code ever runs at home. Portable runtime: no; portability comes from the container image and the queue contract. KVM on the Orin Nano's stock kernel is unconfirmed; checking whether /dev/kvm exists on the device settles it.

**Status:** awaiting Jordan, who has not yet said what he had in mind.
