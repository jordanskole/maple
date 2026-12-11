# Identity and permissions

## Permission grammar

`verb:resource@scope`, for example `create:automation@household`. The scope is optional; an unscoped permission matches only itself.

Scopes, lowest to highest: `self` < `owner` < `kids` < `household`. A grant at a higher scope satisfies the same base permission at any lower scope (`read:automation@household` satisfies `read:automation@self`). `owner` is an agent's reach into its direct owners' things; it is only granted to agents, and checks on a member's own things ask for `@self` (`hasPermission` ranks `owner` above `self`). Check permissions only with `hasPermission`; it returns `false` for malformed strings and never throws.

## Adding a permission

Add it to `PERMISSIONS` in `permissions.ts` with a one-line entry in `PERMISSION_DESCRIPTIONS`, then grant it to roles in `roles.ts`. This catalog is the source; an identity provider is configured from it.

## Members

- Member ids are database-generated UUID v7 strings, opaque to everything.
- **Never key anything on an identity provider's user id.** Providers map their user id to a member id (the `IdentityLink` table); everything else uses the member id.
- `fixtures.ts` holds the placeholder household (Parent A, Parent B, Kid 1–3) shared by the dev sign-in and the database seed. Never put real family names or birthdates in the repo.
