# Chat

- One conversation. **No rooms yet**; when rooms or conversations arrive, they add a field to `Message` rather than reshaping it.
- `createMessage` trims the body and returns `null` for a blank one; the UI sends nothing in that case.
- There is no message table on purpose: chat messages count as empirical data, and where they are stored is still open (ADR 0004). The web app keeps them in memory for now.
