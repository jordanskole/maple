---
status: open
owner: architect
opened: 2026-12-07
---
# Where does Proton Bridge run, and how does the rest of the system reach it?

**Why it matters:** Keeping Proton is decided (decisions.md, 2026-12-07), and reading Proton mail needs Bridge. School mail is in the first slice, so this gates it. Whatever hosts Bridge can read both parents' full mailboxes, so the link between it and the agent loop is the biggest security risk architect found in the inbox specs.

**Options so far:**
- On the Orin. Architect found no official Proton Bridge build for ARM64 Linux; needs a spike.
- On the Mac (the connectors spec's choice). It sleeps, and it is not the home hardware we decided on.
- On an AWS instance. Puts mailbox access in the cloud and costs against the $50 a month target.

**Update 2026-12-07 (chief-of-staff, quick web check, not tested):**
- One Bridge can hold several Proton accounts: Proton's CLI guide shows `login` to add an account and `list` to show each one, with Bridge-generated IMAP/SMTP credentials per account. So one Bridge per parent is a choice, not a requirement. Whether each account also gets its own port is unconfirmed.
- One Bridge per parent (two containers) gives a cleaner per-person boundary to match `member-vaults.md`, at the cost of two processes' memory on the Orin and two logins to keep alive. One shared Bridge is lighter, and each parent's Bridge password can still live in that parent's vault, but the Bridge process itself can read both mailboxes.
- ARM64: Proton's official Linux download is x86-64 only. An Arch Linux ARM package exists and Bridge can be built from source (it is open source) and run headless with `--cli`, storing its login in `pass` or a keyring. So the Orin is plausible but needs the spike.

**Architect's recommendation (2026-12-07, `docs/architecture/adr/0005-first-slice-placement-and-cost.md`; not decided):** a mail collector box on the Orin (Proton Bridge plus hearth's collector). It offers no actions, so the cloud side cannot ask it to read or search a mailbox; it pushes only mail matching a sender list, and changing that list needs a parent's approval. The Orin makes outbound calls only. Fallbacks if Bridge will not build on the Orin: an AWS instance holding both mailboxes' sessions (about $8 to $10 a month), or a Proton forwarding rule with no Bridge. One Bridge or one per parent was not addressed.

**Architect's revision (2026-12-07; not decided):** one Bridge container per parent (agrees with chief-of-staff): each parent's session, keychain and mail cache isolated, each collector reaching only its own Bridge, at a cost of a few hundred megabytes. The Bridge spike should start a second instance to confirm. The Bridge fallback is left open at Jordan's request; another home device with an Intel or AMD processor could host the official build.

**Also to settle:** how the link is authenticated and limited, and whether the agent loop runs next to Bridge at home rather than calling in from AWS.

**Update 2026-12-21 (deferred):** not needed for the first slice. School mail comes from a Gmail account through the Gmail API, so nothing waits on a Bridge host. This question stays open for when Proton mail is wanted again. See decisions.md, 2026-12-21.
