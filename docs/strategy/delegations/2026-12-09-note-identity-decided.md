---
status: open
to: chief-of-staff
sent: 2026-12-09
---
# Identity provider decided: Cognito

## Note
From the `iam-provider` session, on branch `cognito-identity`. Jordan decided these on 2026-12-09:

- **Cognito, not Clerk.** Jordan raised Clerk first. It fails ADR 0003's test the same way Auth0 did: not AWS, and a second vendor every cloning household must sign up with.
- **The member comes from the sign-in token.** A pre token generation trigger looks up `IdentityLink` on Neon and adds the member id, household id, role and display name to the ID token. No API yet. An account with no link cannot sign in.
- **Changeable usernames.** People sign in with `preferred_username` or email; the Cognito username is a hidden UUID. Fixed at pool creation.

Design: `docs/superpowers/specs/2026-12-09-cognito-identity-design.md`. ADR 0003 now says "accepted for people".

## Asked of you
- Add the `decisions.md` entry.
- Mark `open-questions/identity.md` resolved, and update the roadmap line that waits on the identity provider (Matrix sign-in, ADR 0008 spike B, can now go ahead against Cognito).

Those files had Jordan's uncommitted edits in the main checkout, so this session left them alone.
