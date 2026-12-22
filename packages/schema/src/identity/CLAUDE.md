# Identity and permissions

## Permission grammar

`verb:resource@scope`, for example `create:automation@household`. The scope is optional; an unscoped permission matches only itself.

Scopes, lowest to highest: `self` < `owner` < `kids` < `household`. A grant at a higher scope satisfies the same base permission at any lower scope (`read:automation@household` satisfies `read:automation@self`). `owner` is an agent's reach into its direct owners' things; it is only granted to agents, and checks on a member's own things ask for `@self` (`hasPermission` ranks `owner` above `self`). Check permissions only with `hasPermission`; it returns `false` for malformed strings and never throws.

## Adding a permission

Add it to `PERMISSIONS` in `permissions.ts` with a one-line entry in `PERMISSION_DESCRIPTIONS`, then decide who holds it. Roles are database rows, so giving an existing role the new permission is a migration plus the same change to `STARTER_ROLES` in `roles.ts` (the template for new households and the seed). `@owner` permissions never go in a starter role: they are only for agents. This catalog is the source; an identity provider is configured from it.

## App scopes

An app's scopes are permissions from `APP_SCOPES` (`apps.ts`), currently reading and updating the calendar. `appPermissions` gives an app what its scopes, `APP_SCOPES` and the person's current permissions all allow. Adding a scope means checking every route that permission opens: an app that holds it reaches them all, as the person who allowed it. Never add a permission that manages people, roles, apps or the household, and never a mail permission: connected apps never read anyone's mail, so `APP_SCOPES` holds none (`apps.test.ts` checks it).

## Roles and managing people

- **Never check a role.** Check a permission with `hasPermission`. `STARTER_ROLES` (`parent`, `kid`) is only a template; nothing reads it at request time, and `effectivePermissions` unions the permissions of the roles a person holds.
- `managing.ts` holds the pure rules the API applies when one person manages another (`checkManage`, `canAssign`): not on yourself for remove, roles and password reset; not on someone who holds more than you; not adding a role you do not fully hold. `MANAGE_PERMISSIONS` lists the permissions each action needs; the API and the Team screen both use it.

## Members

- Member ids are database-generated UUID v7 strings, opaque to everything.
- **Never key anything on an identity provider's user id.** Providers map their user id to a member id (the `IdentityLink` table); everything else uses the member id.
- `fixtures.ts` holds the placeholder household (Parent A, Parent B, Kid 1–3) shared by the dev sign-in and the database seed (`starterRole` names the starter role each one is seeded with). Never put real family names or birthdates in the repo.
