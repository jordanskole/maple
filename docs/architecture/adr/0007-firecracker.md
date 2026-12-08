# ADR 0007: Firecracker

- **Status:** proposed (2026-12-07)
- **Answers:** `open-questions/firecracker.md`
- **Related:** ADR 0002 (how boxes run)

## Context

Jordan flagged Firecracker with enthusiasm and no detail, so the use is open. Firecracker is the open-source microVM monitor AWS built for Lambda and Fargate: each workload gets a tiny virtual machine with its own kernel, which is a stronger wall than a container.

Chief-of-staff proposed three candidate uses. This ADR gives a verdict on each.

## What I checked

| Question | Finding | Confidence |
| --- | --- | --- |
| What does it need? | KVM on the host. Licence is Apache 2.0. | Verified, from the project README |
| Does it support ARM64? | Yes. The tested ARM hosts are AWS Graviton bare-metal instances. | Verified |
| **Does the Orin Nano's stock kernel have KVM?** | **Not confirmed, and the signs point to no.** NVIDIA staff say JetPack 6 follows the upstream kernel and does not turn on extra options; the usual advice is to rebuild the kernel. One user reports running KVM virtual machines on the larger AGX Orin on JetPack 6.1. I found nothing for the Orin Nano itself. | Unverified. One command on the Orin settles it: check whether `/dev/kvm` exists. |
| Can a microVM use the Orin's GPU? | No, in practice. Firecracker gives a guest network, disk and a few other simple devices. Device passthrough is a preview and is for PCI devices; the Orin's GPU is not one. | Verified for the device list; the Orin conclusion is my inference |
| Memory cost | Each microVM reserves its own memory (128 MB by default) and runs its own kernel. The monitor itself is small. | Default verified; "small" from memory |
| On AWS | Running Firecracker yourself needs a bare-metal instance, which is far outside the budget. But **Lambda and Fargate already run on it.** Every AWS-side box in ADR 0002 is already inside a Firecracker microVM. | From memory |
| Strands' own sandboxing | The SDK has a sandbox interface with Docker and SSH backends. Strands Shell is a sandboxed shell. Strands Box is a local sandbox that forces everything an agent does through a policy layer; it is in developer preview and its own write-up recommends pairing it with a per-session microVM in multi-tenant cloud use. | Verified from the Strands docs; I did not confirm which platforms Box supports |

## Verdict per candidate use

### 1. A wall around code that agents write or run

**Later, and not by running Firecracker ourselves.**

- In this design agents author **data**, not code. An automation is a validated definition; a delegated worker calls registered tools (ADR 0001, ADR 0006). Nothing in slice one runs code an agent wrote.
- If that changes (an agent with a shell, or one that writes scripts), the wall matters. The order I would reach for:
  1. On AWS, run it in its own function. That is already a Firecracker microVM, at no extra work.
  2. Strands' sandbox interface, or Strands Box once it is past preview, for policy on what the agent may touch.
  3. Bedrock AgentCore, which is available in this project and gives each session its own microVM.
- Raw Firecracker comes after all three.

### 2. Stronger isolation than containers for boxes on the Orin or other home devices

**No for the Orin. Open for another home device, later.**

- It likely needs a rebuilt kernel on a headless box. That works against "recoverable without someone at a keyboard" and against NVIDIA's own updates.
- No GPU inside a microVM, and the GPU is why the Orin exists.
- Every microVM takes a fixed slice of 8 GB.
- It replaces Docker images with kernel and disk images we would have to build and update.
- The threat does not call for it. Boxes on the Orin are our own code. The line that matters at home is between the two parents' mailboxes, and separate containers with separate volumes draw it (ADR 0005).
- An Intel or AMD machine at home has KVM out of the box and no GPU concern. If untrusted code ever needs to run at home, that is the place, not the Orin.

### 3. A portable box runtime that matches what Lambda uses underneath

**No.**

- What makes a box portable is its container image and its queue contract (ADR 0002), not the virtual machine under it. Lambda's interface is its own runtime API; Firecracker is an implementation detail we cannot see or target.
- Matching it at home would mean running a second, harder runtime to copy something that gives no benefit to our code.

## Recommendation

- **Slice one: do not adopt.** Nothing changes in ADR 0002. Docker Compose under systemd stays.
- **Note what we already have:** on AWS, every function box is already isolated by Firecracker.
- **Revisit when** an agent is first given the ability to run code it wrote, or when untrusted code needs to run at home.
- **Ask Jordan what he had in mind.** If it is one of the three above, this is the answer. If it is something else, such as fast disposable environments for delegated coding agents, that is a different question and worth its own look.

## Consequences

- No new runtime, no kernel work on the Orin, no cost.
- The door stays open: a sandbox for agent-run code can be added later behind Strands' sandbox interface without changing the box contract.

## Reversibility

Easy. Nothing is adopted. Adding a sandbox later is contained to the box that runs agent code.

## Not verified

- KVM on the Orin Nano Super's stock kernel. Jordan can check in a minute on the device.
- Platform support for Strands Box, including ARM64 Linux.
- Memory overhead of the Firecracker monitor itself.

## Sources

- [Firecracker README](https://github.com/firecracker-microvm/firecracker/blob/main/README.md)
- [Firecracker issue: works on Jetson Nano with a rebuilt kernel](https://github.com/firecracker-microvm/firecracker/issues/2664)
- [NVIDIA forum: K3s on AGX Orin with JetPack 6, on kernel options](https://forums.developer.nvidia.com/t/k3s-installation-on-jetson-agx-orin-with-jetpack-6/283213/20)
- [NVIDIA forum: GPU passthrough with KVM on AGX Orin](https://forums.developer.nvidia.com/t/gpu-passthrough-virtualisation-on-agx-orin-with-kvm/322467/11)
- [Strands Box: the big picture](https://strandsagents.com/blog/strands-box-the-big-picture/index.md)
- [Strands: sandbox concepts](https://strandsagents.com/docs/user-guide/concepts/sandbox/index.md)
