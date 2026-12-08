# @maple/identity

The identity-provider seam and a local stand-in.

- `IdentityProvider` is the only interface the app uses to learn who is signed in. It returns a `Session` (member id, household id, role, permissions) from `@maple/schema`.
- `DevIdentityProvider` is for local development only: pick a placeholder member, stored under `maple.dev.memberId`. No passwords, tokens or network calls. A stale stored id is treated as signed out.
- The real provider is undecided. When one is chosen, it implements `IdentityProvider` and maps its user id to a member id through the `IdentityLink` table. **Never key anything on a provider's user id.**
- Permissions come from the member's role (`permissionsForRole`), never from the provider.
